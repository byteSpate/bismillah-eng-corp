import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/** M2 exchange and refunds (FR-A5-01…05, app-flow.md §4.5–4.6). */
test.beforeAll(requireAdmin);

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const json = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await res).json()) as T;
const idOf = async (res: Promise<{ json: () => Promise<unknown> }>): Promise<string> => (await json<{ data: { id: string } }>(res)).data.id;

async function adminApi(playwright: { request: { newContext: (o: { baseURL?: string }) => Promise<APIRequestContext> } }, baseURL?: string) {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  return api;
}
const stockOf = async (api: APIRequestContext, id: string) => (await json<{ data: { stockQty: string } }>(api.get(`/api/products/${id}`))).data.stockQty;

/** A product with 5 in stock, bought through a received purchase. */
async function stockedProduct(api: APIRequestContext, code: string, name: string, shopPrice: string): Promise<string> {
  const categoryId = await idOf(api.post('/api/categories', { headers: CSRF, data: { name: `Exchange ${code}` } }));
  const units = await json<{ data: { id: string; allowDecimals: boolean }[] }>(api.get('/api/units'));
  const unitId = units.data.find((u) => !u.allowDecimals)?.id ?? units.data[0]?.id;
  const productId = await idOf(
    api.post('/api/products', { headers: CSRF, data: { code, name, categoryId, unitId, buyPrice: '60', shopPrice, wholesalePrice: shopPrice, minStock: '0' } }),
  );
  const supplierId = await idOf(api.post('/api/suppliers', { headers: CSRF, data: { name: `Exchange supplier ${code}` } }));
  const bought = await api.post('/api/purchases', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-exc-buy-${code}` },
    data: { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true },
  });
  expect(bought.ok()).toBe(true);
  return productId;
}

/** A paid sale of 2 at ৳100 to a new named customer. */
async function soldTwo(api: APIRequestContext, productId: string, tag: string): Promise<{ id: string; saleNo: string }> {
  const customerId = await idOf(api.post('/api/customers', { headers: CSRF, data: { name: `Exchange customer ${tag}`, type: 'RETAIL' } }));
  const sale = await json<{ data: { id: string; saleNo: string } }>(
    api.post('/api/sales', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-exc-sale-${tag}` },
      data: { date: TODAY, customerId, items: [{ productId, qty: '2', unitPrice: '100' }], vatRate: '0', payments: [{ method: 'CASH', amount: '200' }] },
    }),
  );
  return sale.data;
}

test('FR-A5-01 FR-A5-02 FR-A5-03 Showroom staff exchange a lamp for a dearer one from their menu; the customer pays the difference', async ({
  page,
  playwright,
  baseURL,
}) => {
  const api = await adminApi(playwright, baseURL);
  const lampCode = `EXL-${RUN}`;
  const lampId = await stockedProduct(api, lampCode, `Exchange lamp ${RUN}`, '100');
  const panelCode = `EXP-${RUN}`;
  const panelName = `Exchange panel ${RUN}`;
  const panelId = await stockedProduct(api, panelCode, panelName, '150');
  const sale = await soldTwo(api, lampId, `s-${RUN}`);
  const staff = await showroomUser(api);

  await login(page, staff.phone, staff.password);
  await page.getByRole('link', { name: 'Exchange', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Exchanges' })).toBeVisible();
  await page.getByRole('link', { name: 'New exchange' }).click();
  await expect(page.getByRole('heading', { name: 'Return / exchange' })).toBeVisible();
  await page.getByLabel('Sale number or customer phone').fill(sale.saleNo);
  await page.getByRole('button', { name: new RegExp(sale.saleNo) }).click();

  // More than was sold is refused before anything is sent.
  await page.getByLabel(new RegExp(`^Coming back, ${lampCode}`)).fill('3');
  await page.getByRole('button', { name: 'Save exchange' }).click();
  await expect(page.getByText(`Only 2.000 of ${lampCode} can come back`)).toBeVisible();

  await page.getByLabel(new RegExp(`^Coming back, ${lampCode}`)).fill('1');
  await page.getByLabel('Add a product').fill(panelCode);
  await page.getByRole('button', { name: new RegExp(panelName) }).click();
  const totals = page.getByLabel('Totals', { exact: true });
  await expect(totals).toContainText('Customer pays');
  await expect(totals).toContainText('50.00');
  await page.getByRole('button', { name: 'Paid in full' }).click();
  await page.getByRole('button', { name: 'Save exchange' }).click();

  await expect(page.getByRole('heading', { name: /^EXC-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText('Customer pays', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Void' })).toHaveCount(0); // Admin only
  expect(await stockOf(api, lampId)).toBe('4.000'); // 5 − 2 sold + 1 back
  expect(await stockOf(api, panelId)).toBe('4.000');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exchange slip' }).click();
  expect((await download).suggestedFilename()).toMatch(/^EXC-\d{4}-\d{6}\.pdf$/);
});

test('FR-A5-04 FR-A5-05 Admin takes a faulty lamp back from the sale page, asks for a cash refund, then approves it', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const code = `EXR-${RUN}`;
  const lampId = await stockedProduct(api, code, `Refund lamp ${RUN}`, '100');
  const sale = await soldTwo(api, lampId, `r-${RUN}`);

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto(`/sales/${sale.id}`);
  await page.getByRole('link', { name: 'Return / Exchange' }).click();
  await expect(page.getByRole('heading', { name: 'Return / exchange' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(sale.saleNo) }).click();

  await page.getByLabel(new RegExp(`^Coming back, ${code}`)).fill('1');
  await choose(page, `Condition, ${code}`, 'Faulty');
  await expect(page.getByLabel('Totals', { exact: true })).toContainText('Owed to customer');
  await choose(page, 'What they get', 'Ask for a cash refund');
  await page.getByLabel('Reason').fill('Flickers');
  await page.getByRole('button', { name: 'Save exchange' }).click();

  await expect(page.getByRole('heading', { name: /^EXC-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText(/^DMG-\d{4}-\d{6}$/)).toBeVisible(); // faulty → a held damage record
  expect(await stockOf(api, lampId)).toBe('3.000'); // a faulty return doesn't go back on sale

  await page.getByRole('link', { name: /^RFD-\d{4}-\d{6}$/ }).click();
  await expect(page.getByRole('heading', { name: /^RFD-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText('Requested', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and pay' }).click();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.getByText(/^PV-\d{4}-\d{6}, /)).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Refund voucher' }).click();
  expect((await download).suggestedFilename()).toMatch(/^PV-\d{4}-\d{6}\.pdf$/);
});
