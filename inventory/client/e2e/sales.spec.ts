import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/** M2 POS sale (FR-A4-01…07, app-flow.md §4.3): sell with change, cart kept on refresh, stock race, void. */
test.beforeAll(requireAdmin);

/** The business date (Asia/Dhaka), as the server counts "today". */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const json = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await res).json()) as T;
const idOf = async (res: Promise<{ json: () => Promise<unknown> }>): Promise<string> => (await json<{ data: { id: string } }>(res)).data.id;

/** A product with 5 in stock at ৳60 (shop price ৳100), bought through a received purchase. */
async function stockedProduct(api: APIRequestContext, code: string, name: string): Promise<string> {
  const categoryId = await idOf(api.post('/api/categories', { headers: CSRF, data: { name: `Sale ${code}` } }));
  const units = await json<{ data: { id: string; allowDecimals: boolean }[] }>(api.get('/api/units'));
  const unitId = units.data.find((u) => !u.allowDecimals)?.id ?? units.data[0]?.id;
  const productId = await idOf(
    api.post('/api/products', { headers: CSRF, data: { code, name, categoryId, unitId, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' } }),
  );
  const supplierId = await idOf(api.post('/api/suppliers', { headers: CSRF, data: { name: `Sale supplier ${code}` } }));
  const bought = await api.post('/api/purchases', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-buy-${code}` },
    data: { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true },
  });
  expect(bought.ok()).toBe(true);
  return productId;
}

test('FR-A4-01 / FR-A4-04 / FR-A4-05 Showroom staff sell at the POS: change, cart kept on refresh, walk-in due refused, a lost race keeps the cart', async ({
  page,
  playwright,
  baseURL,
}) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const code = `POS-${RUN}`;
  const name = `POS lamp ${RUN}`;
  const productId = await stockedProduct(api, code, name);
  const staff = await showroomUser(api);

  await login(page, staff.phone, staff.password);
  await expect(page.getByRole('heading', { name: 'POS' })).toBeVisible();

  // Scan (type the code, Enter), then the cart survives a refresh.
  await page.getByLabel('Add a product').fill(code);
  await page.getByLabel('Add a product').press('Enter');
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  await page.getByLabel(/^Quantity, line 1/).fill('2');
  await page.reload();
  await expect(page.getByLabel(/^Quantity, line 1/)).toHaveValue('2');
  // The shell spec changes the default rate, so pick 15% here.
  await page.getByRole('combobox', { name: 'VAT rate' }).click();
  await page.getByRole('option', { name: '15%', exact: true }).click();
  await expect(page.getByLabel('Totals', { exact: true })).toContainText('230.00'); // 200 + 15% VAT

  // A walk-in can't leave a due.
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByText('Walk-in sales must be paid in full. Select or add a customer.')).toBeVisible();

  // ৳300 cash for ৳230: ৳70 change.
  await page.getByLabel('Amount, payment 1').fill('300');
  await expect(page.getByLabel('Payment totals')).toContainText('70.00');
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByRole('heading', { name: 'Sale complete' })).toBeVisible();
  await expect(page.getByLabel('Sale totals')).toContainText('70.00');
  await page.getByRole('link', { name: 'View sale' }).click();
  await expect(page.getByRole('heading', { name: /^SAL-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText(/^MR-\d{4}-\d{6}$/)).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Cash' })).toContainText('230.00');
  await expect(page.getByRole('button', { name: 'Void' })).toHaveCount(0);
  expect((await json<{ data: { stockQty: string } }>(api.get(`/api/products/${productId}`))).data.stockQty).toBe('3.000');

  // Another counter sells one while 3 are in this cart: the line says so and the cart stays.
  await page.goto('/pos');
  await page.getByLabel('Add a product').fill(code);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByLabel(/^Quantity, line 1/).fill('3');
  await page.getByRole('button', { name: 'Paid in full' }).click();
  const other = await api.post('/api/sales', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-race-${RUN}` },
    data: { date: TODAY, customerId: null, items: [{ productId, qty: '1', unitPrice: '100' }], vatRate: '0', payments: [{ method: 'CASH', amount: '100' }] },
  });
  expect(other.ok()).toBe(true);
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByText('Only 2.000 in stock; 3.000 needed.')).toBeVisible();
  await expect(page.getByLabel(/^Quantity, line 1/)).toHaveValue('3');
  await page.getByLabel(/^Quantity, line 1/).fill('2');
  await page.getByRole('button', { name: 'Paid in full' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByRole('heading', { name: 'Sale complete' })).toBeVisible();
  await page.getByRole('button', { name: 'New sale' }).click();
  await expect(page.getByText('The cart is empty.')).toBeVisible();

  // Today's sales shows the takings.
  await page.getByRole('link', { name: "Today's sales" }).click();
  await expect(page.getByRole('heading', { name: "Today's sales" })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Walk-in' }).first()).toBeVisible();
  await api.dispose();
});

test('Admin finds a sale by number and voids it; the stock and the due come back', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const code = `VOID-${RUN}`;
  const productId = await stockedProduct(api, code, `Void lamp ${RUN}`);
  const customerId = await idOf(api.post('/api/customers', { headers: CSRF, data: { name: `Sale customer ${RUN}`, type: 'RETAIL' } }));
  const sale = await json<{ data: { id: string; saleNo: string } }>(
    api.post('/api/sales', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-void-${RUN}` },
      data: { date: TODAY, customerId, items: [{ productId, qty: '2', unitPrice: '100' }], vatRate: '0', payments: [{ method: 'CASH', amount: '50' }] },
    }),
  );

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await page.getByPlaceholder('Search sale number or phone').fill(sale.data.saleNo);
  await expect(page.getByRole('row').filter({ hasText: `Sale customer ${RUN}` })).toContainText('150.00');
  await page.getByRole('link', { name: sale.data.saleNo }).click();
  await page.getByRole('button', { name: 'Void' }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('textbox').fill('Customer changed mind');
  await confirm.getByRole('button', { name: 'Void sale' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Customer changed mind' })).toBeVisible();
  expect((await json<{ data: { stockQty: string } }>(api.get(`/api/products/${productId}`))).data.stockQty).toBe('5.000');
  expect((await json<{ data: { balance: string } }>(api.get(`/api/customers/${customerId}`))).data.balance).toBe('0.00');
  await api.dispose();
});
