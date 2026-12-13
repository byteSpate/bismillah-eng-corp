import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/** M2 customer payments (FR-A4-06, app-flow.md §4.4): receive later payments, oldest due first. */
test.beforeAll(requireAdmin);

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const json = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await res).json()) as T;
const idOf = async (res: Promise<{ json: () => Promise<unknown> }>): Promise<string> => (await json<{ data: { id: string } }>(res)).data.id;

test('FR-A4-06 Showroom staff take a later payment: it pays the oldest sale first, then a sale’s own Receive payment clears the rest', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);

  // A lamp in stock and a customer with two ৳100 sales on credit.
  const code = `MR-${RUN}`;
  const categoryId = await idOf(api.post('/api/categories', { headers: CSRF, data: { name: `Receipt ${code}` } }));
  const units = await json<{ data: { id: string; allowDecimals: boolean }[] }>(api.get('/api/units'));
  const unitId = units.data.find((u) => !u.allowDecimals)?.id ?? units.data[0]?.id;
  const productId = await idOf(
    api.post('/api/products', { headers: CSRF, data: { code, name: `Receipt lamp ${RUN}`, categoryId, unitId, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' } }),
  );
  const supplierId = await idOf(api.post('/api/suppliers', { headers: CSRF, data: { name: `Receipt supplier ${RUN}` } }));
  expect(
    (
      await api.post('/api/purchases', {
        headers: { ...CSRF, 'Idempotency-Key': `e2e-mr-buy-${RUN}` },
        data: { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true },
      })
    ).ok(),
  ).toBe(true);
  const name = `Receipt customer ${RUN}`;
  const customerId = await idOf(api.post('/api/customers', { headers: CSRF, data: { name, type: 'RETAIL' } }));
  const sell = (n: number) =>
    json<{ data: { id: string; saleNo: string } }>(
      api.post('/api/sales', {
        headers: { ...CSRF, 'Idempotency-Key': `e2e-mr-sale-${RUN}-${String(n)}` },
        data: { date: TODAY, customerId, items: [{ productId, qty: '1', unitPrice: '100' }], vatRate: '0', payments: [] },
      }),
    );
  const first = (await sell(1)).data;
  const second = (await sell(2)).data;

  const staff = await showroomUser(api);
  await login(page, staff.phone, staff.password);
  await page.goto(`/customers/${customerId}`);
  await page.getByRole('link', { name: 'Receive payment' }).click();
  await expect(page.getByRole('heading', { name: 'Receive payment' })).toBeVisible();

  // ৳150 places itself oldest first: ৳100 on the first sale, ৳50 on the second.
  await page.getByLabel('Amount', { exact: true }).fill('150');
  await expect(page.getByLabel(`Pay now: ${first.saleNo}`)).toHaveValue('100.00');
  await expect(page.getByLabel(`Pay now: ${second.saleNo}`)).toHaveValue('50.00');
  await choose(page, 'Payment method', 'bKash');
  await page.getByLabel('Reference').fill(`TX-${RUN}`);
  await page.getByRole('button', { name: 'Save receipt' }).click();

  await expect(page.getByRole('heading', { name: /^MR-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Receipt PDF' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Void' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: first.saleNo })).toContainText('100.00');

  // The second sale shows ৳50 due and its own Receive payment fills exactly that.
  await page.getByRole('link', { name: second.saleNo }).click();
  await expect(page.getByRole('heading', { name: second.saleNo })).toBeVisible();
  await page.getByRole('link', { name: 'Receive payment' }).click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('50.00');
  await expect(page.getByLabel(`Pay now: ${second.saleNo}`)).toHaveValue('50.00');
  await page.getByRole('button', { name: 'Save receipt' }).click();
  await expect(page.getByRole('heading', { name: /^MR-\d{4}-\d{6}$/ })).toBeVisible();

  const customer = await json<{ data: { balance: string } }>(api.get(`/api/customers/${customerId}`));
  expect(customer.data.balance).toBe('0.00');
  await page.goto(`/sales/${second.id}`);
  await expect(page.getByRole('link', { name: 'Receive payment' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'bKash' })).toContainText('50.00');
});
