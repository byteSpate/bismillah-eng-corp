import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M4 Engineering invoice (FR-B1-05, FR-B1-07, app-flow.md §5.1 step 4): bill a delivered challan and
 * the order's service with a discount and 15% VAT. The order becomes Invoiced and the customer's
 * ledger shows the debt; voiding the invoice takes it back.
 */
test.beforeAll(requireAdmin);

test('FR-B1-05 Admin invoices a challan and a service with VAT, sees it on the ledger, then voids it', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const json = async (r: Awaited<ReturnType<typeof api.post>>) => ((await r.json()) as { data: { id: string; lines: { id: string }[] } }).data;
  const category = await json(await api.post('/api/categories', { headers: CSRF, data: { name: `Invoice ${RUN}` } }));
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const name = `Fan ${RUN}`;
  const product = await json(
    await api.post('/api/products', { headers: CSRF, data: { code: `INV-P-${RUN}`, name, categoryId: category.id, unitId: units.data.find((u) => u.shortName === 'pcs')?.id, minStock: '0' } }),
  );
  await api.post('/api/stock-receipts', { headers: { ...CSRF, 'Idempotency-Key': `e2e-inv-rcv-${RUN}` }, data: { date: '2026-12-01', lines: [{ productId: product.id, qty: '10', unitCost: '350' }] } });
  const customerName = `Invoice customer ${RUN}`;
  const customer = await json(await api.post('/api/customers', { headers: CSRF, data: { name: customerName, type: 'CORPORATE' } }));
  const order = await json(
    await api.post('/api/customer-orders', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-inv-job-${RUN}` },
      data: {
        kind: 'DIRECT',
        customerId: customer.id,
        title: `Fans for office ${RUN}`,
        lines: [
          { lineType: 'GOODS', productId: product.id, qty: '10', rate: '500' },
          { lineType: 'SERVICE', description: 'Fan fitting', unitLabel: 'job', qty: '1', rate: '3000' },
        ],
      },
    }),
  );
  const goodsLine = order.lines[0]?.id ?? '';
  expect(
    (await api.post('/api/challans', { headers: { ...CSRF, 'Idempotency-Key': `e2e-inv-ch-${RUN}` }, data: { orderId: order.id, date: '2026-12-10', lines: [{ orderLineId: goodsLine, qty: '10' }] } })).ok(),
  ).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto(`/jobs/orders/${order.id}`);
  await expect(page.getByText('Delivered', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Make invoice' }).click();
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();

  await expect(page.getByRole('checkbox', { name: /^Bill CH-/ })).toBeChecked();
  await expect(page.getByLabel('Service 1: description')).toHaveValue('Fan fitting');
  await expect(page.getByLabel('Service 1: quantity')).toHaveValue('1.000');
  await page.getByLabel('Discount').fill('100');
  // The shell spec changes the default rate, so pick 15% here.
  await page.getByRole('combobox', { name: 'VAT rate' }).click();
  await page.getByRole('option', { name: '15%', exact: true }).click();
  // 10 × 500 + 3,000 = 8,000; − 100 = 7,900; VAT 15% = 1,185; total 9,085
  await expect(page.getByText('৳ 9,085.00')).toBeVisible();
  await page.getByRole('button', { name: 'Save invoice' }).click();

  const heading = page.getByRole('heading', { name: /^INV-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  const invoiceNo = (await heading.textContent()) ?? '';
  await expect(page.getByText('VAT 15%')).toBeVisible();
  await expect(page.getByText('৳ 1,185.00')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print' }).click();
  expect((await download).suggestedFilename()).toBe(`${invoiceNo}.pdf`);

  // The order is Invoiced, and the customer owes the total.
  await page.getByRole('link', { name: new RegExp(`Fans for office ${RUN}`) }).click();
  await expect(page.getByText('Invoiced', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: invoiceNo })).toBeVisible();
  await page.getByRole('link', { name: customerName }).click();
  await expect(page.getByRole('row', { name: new RegExp(invoiceNo) })).toContainText('9,085.00');

  // Void: off the ledger, and the order is back to Delivered.
  await page.goBack();
  await page.getByRole('link', { name: invoiceNo }).click();
  await page.getByRole('button', { name: 'Void' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Reason').fill('Wrong discount');
  await dialog.getByRole('button', { name: 'Void' }).click();
  await expect(page.getByText(`${invoiceNo} voided`)).toBeVisible();
  await page.goto(`/jobs/orders/${order.id}`);
  await expect(page.getByText('Delivered', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make invoice' })).toBeVisible();
});
