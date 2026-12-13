import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/** M2 damage (FR-A6-01/03, app-flow.md §4.7): staff report, Admin writes off, the report prints. */
test.beforeAll(requireAdmin);

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const json = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await res).json()) as T;
const idOf = async (res: Promise<{ json: () => Promise<unknown> }>): Promise<string> => (await json<{ data: { id: string } }>(res)).data.id;

/** A product with 5 in stock at ৳60, bought through a received purchase. */
async function stockedProduct(api: APIRequestContext, code: string, name: string): Promise<string> {
  const categoryId = await idOf(api.post('/api/categories', { headers: CSRF, data: { name: `Damage ${code}` } }));
  const units = await json<{ data: { id: string; allowDecimals: boolean }[] }>(api.get('/api/units'));
  const unitId = units.data.find((u) => !u.allowDecimals)?.id ?? units.data[0]?.id;
  const productId = await idOf(
    api.post('/api/products', { headers: CSRF, data: { code, name, categoryId, unitId, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' } }),
  );
  const supplierId = await idOf(api.post('/api/suppliers', { headers: CSRF, data: { name: `Damage supplier ${code}` } }));
  const bought = await api.post('/api/purchases', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-dmg-buy-${code}` },
    data: { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true },
  });
  expect(bought.ok()).toBe(true);
  return productId;
}
async function adminApi(playwright: { request: { newContext: (o: { baseURL?: string }) => Promise<APIRequestContext> } }, baseURL?: string) {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  return api;
}
const stockOf = async (api: APIRequestContext, id: string) => (await json<{ data: { stockQty: string } }>(api.get(`/api/products/${id}`))).data.stockQty;

test('FR-A6-01 Showroom staff report damage from their menu; too much is refused at the quantity', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const code = `DMS-${RUN}`;
  const name = `Damage lamp ${RUN}`;
  const productId = await stockedProduct(api, code, name);
  const staff = await showroomUser(api);

  await login(page, staff.phone, staff.password);
  await page.getByRole('link', { name: 'Damage report' }).click();
  await expect(page.getByRole('heading', { name: 'Report damage' })).toBeVisible();
  await page.getByLabel('Product').fill(code);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByText(/5\.000 \w+ in stock/)).toBeVisible();

  await page.getByLabel('Quantity').fill('6');
  await page.getByLabel('Reason').fill('Fell off the top shelf');
  await page.getByRole('button', { name: 'Report damage' }).click();
  await expect(page.getByText(/Only 5\.000 in stock/)).toBeVisible();

  await page.getByLabel('Quantity').fill('2');
  await choose(page, 'Damage type', 'Defective');
  await page.getByRole('button', { name: 'Report damage' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Reported DMG-\d{4}-\d{6}: 2\.000 \w+/ })).toBeVisible();
  expect(await stockOf(api, productId)).toBe('3.000');
});

test('FR-A6-03 Admin reports damage, writes it off with a reason, and prints the damage report', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const code = `DMA-${RUN}`;
  const name = `Write-off lamp ${RUN}`;
  const productId = await stockedProduct(api, code, name);

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/stock/damage');
  await page.getByRole('link', { name: 'Report damage' }).click();
  await expect(page.getByRole('heading', { name: 'Report damage' })).toBeVisible();
  await page.getByLabel('Product').fill(code);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByLabel('Quantity').fill('1');
  await page.getByLabel('Reason').fill('Glass cracked in transit');
  await page.getByRole('button', { name: 'Report damage' }).click();

  await expect(page.getByRole('heading', { name: /^DMG-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText('Held', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Write off' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: 'Write off' })).toBeDisabled();
  await dialog.getByRole('textbox').fill('Beyond repair');
  await dialog.getByRole('button', { name: 'Write off' }).click();
  await expect(page.getByText('Written off', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Beyond repair' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore to stock' })).toHaveCount(0);
  expect(await stockOf(api, productId)).toBe('4.000');

  await page.goto(`/stock/damage?q=${code}`);
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('60.00');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print report' }).click();
  expect((await download).suggestedFilename()).toBe('damage-report.pdf');
});
