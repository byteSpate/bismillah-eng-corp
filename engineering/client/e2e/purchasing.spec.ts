import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M4 purchasing (FR-B2-01…04, app-flow.md §5.2): from a job, issue a PO to a supplier, receive part
 * of its goods into stock, bill it in full with the supplier's file, and see what we owe on the
 * supplier's ledger.
 */
test.beforeAll(requireAdmin);

test('FR-B2-01 FR-B2-02 Admin issues a PO for a job, receives goods against it, and records the bill', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const json = async (r: Awaited<ReturnType<typeof api.post>>) => ((await r.json()) as { data: { id: string } }).data;
  const category = await json(await api.post('/api/categories', { headers: CSRF, data: { name: `Purchasing ${RUN}` } }));
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const code = `PUR-P-${RUN}`;
  await api.post('/api/products', { headers: CSRF, data: { code, name: `Cement ${RUN}`, categoryId: category.id, unitId: units.data.find((u) => u.shortName === 'pcs')?.id, minStock: '0' } });
  const supplierName = `Cement depot ${RUN}`;
  const supplier = await json(await api.post('/api/suppliers', { headers: CSRF, data: { name: supplierName } }));
  const customer = await json(await api.post('/api/customers', { headers: CSRF, data: { name: `Purchasing customer ${RUN}`, type: 'CORPORATE' } }));
  const job = await json(
    await api.post('/api/customer-orders', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-pur-job-${RUN}` },
      data: { kind: 'DIRECT', customerId: customer.id, title: `Floor slab ${RUN}`, lines: [{ lineType: 'SERVICE', description: 'Slab work', unitLabel: 'job', qty: '1', rate: '50000' }] },
    }),
  );
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto(`/jobs/orders/${job.id}`);
  await page.getByRole('link', { name: 'Issue PO' }).click();
  await expect(page.getByRole('heading', { name: 'New PO' })).toBeVisible();
  await expect(page.getByText(`Floor slab ${RUN}`)).toBeVisible();

  await page.getByLabel('Supplier or subcontractor').fill(supplierName);
  await page.getByRole('button', { name: new RegExp(supplierName) }).click();
  await page.getByRole('button', { name: 'Add product' }).first().click();
  await page.getByLabel('Add a product').fill(code);
  await page.getByRole('button', { name: new RegExp(`Cement ${RUN}`) }).click();
  await page.getByLabel('Quantity: line 1').fill('10');
  await page.getByLabel('Rate: line 1').fill('500');
  await page.getByRole('button', { name: 'Add service' }).first().click();
  await page.getByLabel('Description: line 2').fill('Delivery to site');
  await page.getByLabel('Unit: line 2').fill('trip');
  await page.getByLabel('Quantity: line 2').fill('1');
  await page.getByLabel('Rate: line 2').fill('1000');
  await expect(page.getByText('৳ 6,000.00')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();

  const heading = page.getByRole('heading', { name: /^PO-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  const poNo = (await heading.textContent()) ?? '';
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Issue' }).click();
  await expect(page.getByText(`${poNo} issued`)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print' }).click();
  expect((await download).suggestedFilename()).toBe(`${poNo}.pdf`);

  // Six of the ten bags arrive.
  await page.getByRole('link', { name: 'Receive goods' }).click();
  await expect(page.getByRole('heading', { name: 'New stock receipt' })).toBeVisible();
  const qty = page.getByLabel(`Quantity: ${code} (pcs)`);
  await expect(qty).toHaveValue('10.000');
  await qty.fill('6');
  await page.getByRole('button', { name: 'Save receipt' }).click();
  await expect(page.getByRole('heading', { name: /^RCV-\d{4}-\d{6}$/ })).toBeVisible();
  await page.getByRole('link', { name: poNo }).click();
  await expect(page.getByRole('row', { name: new RegExp(`Cement ${RUN}`) })).toContainText('6.000');

  // The supplier's bill for the whole PO.
  await page.getByRole('link', { name: 'Make bill' }).click();
  await expect(page.getByRole('heading', { name: 'New bill' })).toBeVisible();
  await expect(page.getByLabel('Line 1: quantity')).toHaveValue('10.000');
  await page.getByLabel("Supplier's bill number (optional)").fill(`SCD-${RUN}`);
  await expect(page.getByText('৳ 6,000.00')).toBeVisible();
  await page.getByRole('button', { name: 'Save bill' }).click();
  const billHeading = page.getByRole('heading', { name: /^BILL-\d{4}-\d{6}$/ });
  await expect(billHeading).toBeVisible();
  const billNo = (await billHeading.textContent()) ?? '';
  await page.getByLabel('Bill file').setInputFiles({ name: `SCD-${RUN}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 bill') });
  await expect(page.getByText(`SCD-${RUN}.pdf attached`)).toBeVisible();

  await page.getByRole('link', { name: poNo }).click();
  await expect(page.getByText('Billed', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: billNo })).toBeVisible();

  // What we owe shows on the supplier's ledger.
  await page.goto(`/suppliers/${supplier.id}`);
  await expect(page.getByRole('row', { name: new RegExp(billNo) })).toContainText('6,000.00');
});
