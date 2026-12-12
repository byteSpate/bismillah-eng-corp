import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin } from './helpers';

/** M1 supplier payments (FR-A3-04, app-flow.md §4.2a): pay later with an advance left, use the advance, void. */
test.beforeAll(requireAdmin);

test('FR-A3-04 Admin pays a purchase later, leaves an advance, uses it on the next purchase and voids that', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Payment ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string }[] };
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code: `PAY-T-${RUN}`, name: `Paid product ${RUN}`, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data[0]?.id, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' },
  });
  const productId = ((await product.json()) as { data: { id: string } }).data.id;
  const supplierName = `Pay supplier ${RUN}`;
  const supplier = await api.post('/api/suppliers', { headers: CSRF, data: { name: supplierName } });
  const supplierId = ((await supplier.json()) as { data: { id: string } }).data.id;
  const buy = async (unitCost: string, n: number) => {
    const res = await api.post('/api/purchases', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-pay-${RUN}-${String(n)}` },
      data: { supplierId, date: '2026-12-01', items: [{ productId, qty: '1', unitCost }], receiveNow: true },
    });
    expect(res.ok()).toBe(true);
    return ((await res.json()) as { data: { id: string; purchaseNo: string } }).data;
  };
  const first = await buy('1000', 1);
  const second = await buy('150', 2);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);

  // From the purchase: its due is filled in; pay 1,200 so 200 stays as an advance.
  await page.goto(`/purchases/${first.id}`);
  await page.getByRole('link', { name: 'Record payment' }).click();
  await expect(page.getByRole('heading', { name: 'Record payment' })).toBeVisible();
  await expect(page.getByLabel(`Pay now: ${first.purchaseNo}`)).toHaveValue('1000.00');
  await expect(page.getByLabel(`Pay now: ${second.purchaseNo}`)).toHaveValue('0');
  await page.getByLabel('Amount').fill('1200');
  await page.getByLabel('Reference').fill(`TX-${RUN}`);
  const summary = page.getByLabel('Payment summary');
  await expect(summary).toContainText('1,200.00');
  await expect(summary).toContainText('200.00');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByRole('heading', { name: /^PV-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: first.purchaseNo })).toBeVisible();

  await page.getByRole('link', { name: first.purchaseNo }).click();
  // The status badge, not the "Paid" amount label next to it.
  await expect(page.locator('span').filter({ hasText: /^Paid$/ })).toBeVisible();

  // From the supplier: use the advance on the second purchase.
  await page.goto(`/suppliers/${supplierId}`);
  await page.getByRole('link', { name: 'Pay supplier' }).click();
  await choose(page, 'Payment method', 'Supplier advance');
  await page.getByLabel('Amount').fill('300');
  await page.getByRole('button', { name: 'Fill oldest first' }).click();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Put all of the advance used against purchases or the opening payable')).toBeVisible();
  await page.getByLabel('Amount').fill('150');
  await page.getByRole('button', { name: 'Fill oldest first' }).click();
  await expect(page.getByLabel(`Pay now: ${second.purchaseNo}`)).toHaveValue('150.00');
  await page.getByRole('button', { name: 'Save payment' }).click();
  const heading = page.getByRole('heading', { name: /^PV-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText('No new money moved')).toBeVisible();

  // Void it: the second purchase is due again.
  await page.getByRole('button', { name: 'Void' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('textbox').fill('Paid in cash instead');
  await dialog.getByRole('button', { name: 'Void payment' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Paid in cash instead' })).toBeVisible();
  await page.goto(`/purchases/${second.id}`);
  await expect(page.getByText('Due', { exact: true }).first()).toBeVisible();

  await page.goto('/purchases/payments');
  await page.getByPlaceholder('Search voucher or reference').fill(`TX-${RUN}`);
  // The search is debounced: until it applies both of this supplier's payments are listed.
  await expect(page.getByRole('cell', { name: supplierName })).toHaveCount(1);
});
