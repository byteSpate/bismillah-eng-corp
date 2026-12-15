import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin } from './helpers';

/** M2 supplier returns (FR-A6-02/03, app-flow.md §4.7): send held damage back, receive or credit, print, void. */
test.beforeAll(requireAdmin);

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const json = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await res).json()) as T;
const idOf = async (res: Promise<{ json: () => Promise<unknown> }>): Promise<string> => (await json<{ data: { id: string } }>(res)).data.id;

async function adminApi(playwright: { request: { newContext: (o: { baseURL?: string }) => Promise<APIRequestContext> } }, baseURL?: string) {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  return api;
}

/** A product bought from a new supplier (5 at ৳60), with 3 reported damaged. */
async function heldDamage(api: APIRequestContext, code: string) {
  const categoryId = await idOf(api.post('/api/categories', { headers: CSRF, data: { name: `Return ${code}` } }));
  const units = await json<{ data: { id: string; allowDecimals: boolean }[] }>(api.get('/api/units'));
  const unitId = units.data.find((u) => !u.allowDecimals)?.id ?? units.data[0]?.id;
  const productId = await idOf(
    api.post('/api/products', { headers: CSRF, data: { code, name: `Return lamp ${code}`, categoryId, unitId, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' } }),
  );
  const supplierName = `Return supplier ${code}`;
  const supplierId = await idOf(api.post('/api/suppliers', { headers: CSRF, data: { name: supplierName } }));
  const bought = await api.post('/api/purchases', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-srn-buy-${code}` },
    data: { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true },
  });
  expect(bought.ok()).toBe(true);
  const damage = await json<{ data: { id: string; damageNo: string } }>(
    api.post('/api/damages', { headers: { ...CSRF, 'Idempotency-Key': `e2e-srn-dmg-${code}` }, data: { date: TODAY, productId, qty: '3', type: 'DEFECTIVE', reason: 'Flickers' } }),
  );
  return { productId, supplierId, supplierName, damageNo: damage.data.damageNo };
}
const stockOf = async (api: APIRequestContext, id: string) => (await json<{ data: { stockQty: string } }>(api.get(`/api/products/${id}`))).data.stockQty;
const balanceOf = async (api: APIRequestContext, id: string) => (await json<{ data: { balance: string } }>(api.get(`/api/suppliers/${id}`))).data.balance;

async function startReturn(page: Page, supplierName: string, damageNo: string, qty: string) {
  await page.goto('/stock/supplier-returns');
  await page.getByRole('link', { name: 'New return' }).click();
  await expect(page.getByRole('heading', { name: 'New supplier return' })).toBeVisible();
  await page.getByLabel('Supplier', { exact: true }).fill(supplierName);
  await page.getByRole('button', { name: new RegExp(supplierName) }).click();
  await page.getByLabel(new RegExp(`^Sending back, ${damageNo}`)).fill(qty);
}

test('FR-A6-02 / FR-A6-03 Admin sends damage back for replacement, receives part, credits the rest and prints the slip', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const { productId, supplierId, supplierName, damageNo } = await heldDamage(api, `SRA-${RUN}`);

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await startReturn(page, supplierName, damageNo, '4');
  await page.getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByText(/Only 3\.000 of DMG-\d{4}-\d{6} held/)).toBeVisible();

  await page.getByLabel(new RegExp(`^Sending back, ${damageNo}`)).fill('3');
  await page.getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByRole('heading', { name: /^SRN-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText('Sent', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Receive replacement' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: new RegExp(damageNo) }).fill('1');
  await dialog.getByRole('button', { name: 'Receive' }).click();
  await expect(page.getByText('Partly settled', { exact: true })).toBeVisible();
  expect(await stockOf(api, productId)).toBe('3.000');

  await page.getByRole('button', { name: 'Switch to credit' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: new RegExp(damageNo) }).fill('2');
  await dialog.getByRole('button', { name: 'Record credit' }).click();
  await expect(page.getByText('Settled', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Receive replacement' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Void' })).toHaveCount(0);
  expect(await balanceOf(api, supplierId)).toBe('180.00');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print slip' }).click();
  expect((await download).suggestedFilename()).toMatch(/^SRN-\d{4}-\d{6}\.pdf$/);
});

test('FR-A6-02 a credit return lowers the payable at once, and Admin can void it back to held damage', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const { supplierId, supplierName, damageNo } = await heldDamage(api, `SRC-${RUN}`);

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await startReturn(page, supplierName, damageNo, '3');
  await choose(page, `We ask for, ${damageNo}`, 'Credit');
  await page.getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByText('Settled', { exact: true })).toBeVisible();
  expect(await balanceOf(api, supplierId)).toBe('120.00');

  await page.getByRole('button', { name: 'Void' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('textbox').fill('Supplier refused the goods');
  await dialog.getByRole('button', { name: 'Void' }).click();
  await expect(page.getByText('Voided', { exact: true })).toBeVisible();
  expect(await balanceOf(api, supplierId)).toBe('300.00');

  await page.getByRole('link', { name: damageNo }).click();
  await expect(page.getByText('Held', { exact: true })).toBeVisible();
});
