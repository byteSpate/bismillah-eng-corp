import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/** M1 low stock (FR-A7-01, app-flow.md §3): active products at or below their minimum, with the shortfall. */
test.beforeAll(requireAdmin);

const categoryName = `Low ${RUN}`;

async function adminApi(playwright: { request: { newContext: (o: { baseURL?: string }) => Promise<APIRequestContext> } }, baseURL?: string) {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  return api;
}

/** A Manager account whose password is already changed, made through the API. */
async function managerUser(api: APIRequestContext): Promise<{ phone: string; password: string }> {
  const phone = `017${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const created = await api.post('/api/users', { headers: CSRF, data: { name: `E2E manager ${RUN}`, phone, role: 'MANAGER' } });
  const temp = ((await created.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword;
  const own = await api.post('/api/auth/login', { headers: CSRF, data: { login: phone, password: temp } });
  expect(own.ok()).toBe(true);
  const password = `Manager-${RUN}-pw`;
  expect((await api.post('/api/auth/change-password', { headers: CSRF, data: { currentPassword: temp, newPassword: password } })).ok()).toBe(true);
  return { phone, password };
}

test('FR-A7-01 Manager opens Low stock from the nav and sees only active products at or below their minimum', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: categoryName } });
  const categoryId = ((await category.json()) as { data: { id: string } }).data.id;
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string; allowDecimals: boolean }[] };
  const unit = units.data.find((u) => !u.allowDecimals) ?? units.data[0];
  const unitId = unit?.id;
  const u = unit?.shortName ?? '';
  const addProduct = async (code: string, minStock: string) => {
    const res = await api.post('/api/products', {
      headers: CSRF,
      data: { code, name: `Low ${code}`, categoryId, unitId, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock },
    });
    expect(res.ok()).toBe(true);
    return ((await res.json()) as { data: { id: string } }).data.id;
  };
  await addProduct(`LS-OUT-${RUN}`, '10');
  const lowId = await addProduct(`LS-LOW-${RUN}`, '10');
  const okId = await addProduct(`LS-OK-${RUN}`, '2');
  const offId = await addProduct(`LS-OFF-${RUN}`, '5');
  expect((await api.patch(`/api/products/${offId}`, { headers: CSRF, data: { isActive: false } })).ok()).toBe(true);
  const supplier = await api.post('/api/suppliers', { headers: CSRF, data: { name: `Low supplier ${RUN}` } });
  const supplierId = ((await supplier.json()) as { data: { id: string } }).data.id;
  const bought = await api.post('/api/purchases', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-low-${RUN}` },
    data: { supplierId, date: '2026-12-01', items: [{ productId: lowId, qty: '4', unitCost: '10' }, { productId: okId, qty: '5', unitCost: '10' }], receiveNow: true },
  });
  expect(bought.ok()).toBe(true);
  const manager = await managerUser(api);
  await api.dispose();

  await login(page, manager.phone, manager.password);
  await page.getByRole('link', { name: 'Low stock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Low stock' })).toBeVisible();
  await choose(page, 'Filter by category', categoryName);

  const out = page.getByRole('row', { name: new RegExp(`LS-OUT-${RUN}`) });
  await expect(out).toContainText('Out of stock');
  await expect(out).toContainText(`0 ${u}10 ${u}10 ${u}`); // in stock, minimum, short by
  const low = page.getByRole('row', { name: new RegExp(`LS-LOW-${RUN}`) });
  await expect(low).toContainText('Low');
  await expect(low).toContainText(`4 ${u}10 ${u}6 ${u}`);
  await expect(page.getByRole('row', { name: new RegExp(`LS-OK-${RUN}`) })).toHaveCount(0);
  await expect(page.getByRole('row', { name: new RegExp(`LS-OFF-${RUN}`) })).toHaveCount(0);

  await page.getByPlaceholder('Search code or name').fill(`LS-LOW-${RUN}`);
  await expect(page.getByRole('row', { name: new RegExp(`LS-OUT-${RUN}`) })).toHaveCount(0);
  await expect(low).toBeVisible();

  await page.getByRole('link', { name: 'Record purchase' }).click();
  await expect(page).toHaveURL(/\/purchases\/new$/);
});

test('Showroom staff can open Low stock by URL but not record a purchase from it', async ({ page, playwright, baseURL }) => {
  const api = await adminApi(playwright, baseURL);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await expect(page.getByRole('link', { name: 'Low stock' })).toHaveCount(0);
  await page.goto('/stock/low');
  await expect(page.getByRole('heading', { name: 'Low stock' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Record purchase' })).toHaveCount(0);
});
