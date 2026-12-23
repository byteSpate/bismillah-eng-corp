import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M4 challan (FR-B1-04, FR-B1-07, app-flow.md §5.1 step 3): from an order, deliver part of the goods.
 * Asking for more than is in stock is refused on its line; the saved challan takes the stock out and
 * the order becomes Partly delivered. Voiding it puts everything back.
 */
test.beforeAll(requireAdmin);

test('FR-B1-04 Admin makes a challan from an order, is stopped by short stock, then voids it', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Challan ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const code = `CH-P-${RUN}`;
  const name = `Light ${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code, name, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data.find((u) => u.shortName === 'pcs')?.id, minStock: '0' },
  });
  const productId = ((await product.json()) as { data: { id: string } }).data.id;
  expect(
    (await api.post('/api/stock-receipts', { headers: { ...CSRF, 'Idempotency-Key': `e2e-rcv-${RUN}` }, data: { date: '2026-12-01', lines: [{ productId, qty: '6', unitCost: '300' }] } })).ok(),
  ).toBe(true);
  const customer = await api.post('/api/customers', { headers: CSRF, data: { name: `Challan customer ${RUN}`, type: 'CORPORATE' } });
  const order = await api.post('/api/customer-orders', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-job-${RUN}` },
    data: {
      kind: 'DIRECT',
      customerId: ((await customer.json()) as { data: { id: string } }).data.id,
      title: `Lights for block C ${RUN}`,
      siteAddress: 'Gazipur, block C',
      lines: [{ lineType: 'GOODS', productId, qty: '10', rate: '450' }],
    },
  });
  const orderId = ((await order.json()) as { data: { id: string } }).data.id;
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto(`/jobs/orders/${orderId}`);
  await expect(page.getByText('Nothing delivered yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Make challan' }).click();
  await expect(page.getByRole('heading', { name: 'New challan' })).toBeVisible();

  // All 10 remaining are pre-filled, but only 6 are in stock.
  const qty = page.getByLabel(`Deliver now: ${name}`);
  await expect(qty).toHaveValue('10.000');
  await expect(page.getByLabel('Delivery address (optional)')).toHaveValue('Gazipur, block C');
  await page.getByRole('button', { name: 'Save challan' }).click();
  await expect(page.getByText('Only 6.000 in stock; 10.000 needed.')).toBeVisible();

  await qty.fill('4');
  await page.getByLabel('Received by (optional)').fill('Rahim');
  await page.getByRole('button', { name: 'Save challan' }).click();
  const heading = page.getByRole('heading', { name: /^CH-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  const challanNo = (await heading.textContent()) ?? '';
  await expect(page.getByText('Rahim')).toBeVisible();
  await expect(page.getByText('৳ 1,200.00').first()).toBeVisible(); // 4 × ৳300 cost

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print' }).click();
  expect((await download).suggestedFilename()).toBe(`${challanNo}.pdf`);

  // The order shows the delivery.
  await page.getByRole('link', { name: new RegExp(`Lights for block C ${RUN}`) }).click();
  await expect(page.getByText('Partly delivered', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: challanNo })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText('6.000');

  // Void: the goods go back and the order is Received again.
  await page.getByRole('link', { name: challanNo }).click();
  await page.getByRole('button', { name: 'Void' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Reason').fill('Delivered to the wrong block');
  await dialog.getByRole('button', { name: 'Void' }).click();
  await expect(page.getByText(`${challanNo} voided`)).toBeVisible();
  await expect(page.getByText(/Voided by .*: Delivered to the wrong block/)).toBeVisible();

  await page.getByRole('link', { name: 'Challans', exact: true }).click();
  await page.getByPlaceholder('Search challan number').fill(challanNo);
  await expect(page.getByRole('row', { name: new RegExp(challanNo) })).toContainText('Voided');
  await page.goto(`/jobs/orders/${orderId}`);
  await expect(page.getByText('Received', { exact: true })).toBeVisible();
});
