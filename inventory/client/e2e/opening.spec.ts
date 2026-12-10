import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/**
 * M1 opening balance (FR-A2-01, FR-A2-03). The opening is one record per database and Lock can't be
 * undone, so this runs the draft: add a line, edit it, read the Lock warning (then cancel), remove it.
 * Lock and changes after lock are covered by server/test/opening.e2e.test.ts.
 */
test.beforeAll(requireAdmin);

test('FR-A2-01 Admin adds, edits and removes an opening stock line', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const opening = (await (await api.get('/api/opening')).json()) as { data: { status: string } };
  test.skip(opening.data.status === 'LOCKED', 'This database’s opening balance is already locked');
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Opening ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string }[] };
  const code = `OPN-${RUN}`;
  const name = `Opening product ${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code, name, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data[0]?.id, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' },
  });
  expect(product.ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Opening' }).click();
  await expect(page.getByRole('heading', { name: 'Opening balance' })).toBeVisible();
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();

  // Add
  await page.getByRole('button', { name: 'Add line' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add line' }).click();
  await expect(dialog.getByText('Pick a product')).toBeVisible();
  await dialog.getByLabel('Product').fill(code);
  await dialog.getByRole('button', { name: new RegExp(name) }).click();
  await dialog.getByLabel(/^Quantity/).fill('3');
  await dialog.getByLabel('Unit cost').fill('150.50');
  await dialog.getByRole('button', { name: 'Add line' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByPlaceholder('Search code or name').fill(code);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toContainText('451.50');

  // Edit
  await row.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await dialog.getByLabel(/^Quantity/).fill('4');
  await dialog.getByRole('button', { name: 'Save line' }).click();
  await expect(row).toContainText('602.00');

  // The Lock warning, then cancel: Lock can't be undone on this database.
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByText('After locking, changes need a reason and are logged.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();

  // Remove
  await row.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No lines match')).toBeVisible();
});

test('Showroom staff cannot open the opening balance', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await expect(page.getByRole('link', { name: 'Opening' })).toHaveCount(0);
  await page.goto('/stock/opening');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});
