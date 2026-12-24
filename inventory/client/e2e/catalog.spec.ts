import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/**
 * M1 catalog smoke (FR-A1-01…05): categories and units, add and edit a product, Excel export →
 * import dry run, and what Showroom staff see. Needs E2E_LOGIN / E2E_PASSWORD (a seeded Admin).
 */
test.beforeAll(requireAdmin);

test('FR-A1-05 Admin adds a category and sees the seeded units', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('tab', { name: 'Units' }).click();
  await expect(page).toHaveURL(/\/products\/units$/);
  await expect(page.getByRole('cell', { name: 'Metre', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Products', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('tab', { name: 'Categories' }).click();
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Cable ${RUN}`);
  await page.getByRole('button', { name: 'Add category' }).last().click();
  await expect(page.getByText('Category added')).toBeVisible();
  await expect(page.getByRole('cell', { name: `Cable ${RUN}`, exact: true })).toBeVisible();
});

test('FR-A1-01/02/03 Admin adds, finds and edits a product', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/products/categories');
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Wire ${RUN}`);
  await page.getByRole('button', { name: 'Add category' }).last().click();
  await expect(page.getByText('Category added')).toBeVisible();

  await page.goto('/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  await page.getByLabel('Code', { exact: true }).fill(`w-${RUN}`);
  await page.getByLabel('Name', { exact: true }).fill(`House wire ${RUN}`);
  await choose(page, 'Category', `Wire ${RUN}`);
  await choose(page, 'Unit', 'Piece (pcs)');
  await page.getByLabel('Buy price', { exact: true }).fill('20');
  await page.getByLabel('Shop price', { exact: true }).fill('28.50');
  await page.getByLabel('Wholesale price', { exact: true }).fill('25');
  await page.getByLabel('Min stock', { exact: true }).fill('1.5');
  await page.getByRole('button', { name: 'Add product' }).last().click();
  await expect(page.getByText('pcs is counted in whole numbers')).toBeVisible(); // FR-A1-02

  await choose(page, 'Unit', 'Metre (m)');
  await page.getByRole('button', { name: 'Add product' }).last().click();
  await expect(page.getByText('Product added')).toBeVisible();

  await page.getByRole('searchbox').fill(`w-${RUN}`);
  await expect(page).toHaveURL(new RegExp(`q=w-${RUN}`));
  const row = page.getByRole('row').filter({ hasText: `W-${RUN}` });
  await expect(row).toContainText('৳ 28.50');
  await expect(row).toContainText('Low'); // no stock yet, min stock 1.5

  await row.getByRole('button', { name: `Actions for W-${RUN}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Shop price', { exact: true }).fill('30');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText('Product saved')).toBeVisible();
  await expect(row).toContainText('৳ 30.00');
});

test('FR-A1-04 export downloads a file that re-imports as updates only', async ({ page, playwright, baseURL }) => {
  // At least one product to export, made through the API.
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Export ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: {
      code: `EX-${RUN}`,
      name: `Export check ${RUN}`,
      categoryId: ((await category.json()) as { data: { id: string } }).data.id,
      unitId: units.data.find((u) => u.shortName === 'pcs')?.id,
      buyPrice: '1',
      shopPrice: '2',
      wholesalePrice: '1.5',
      minStock: '0',
    },
  });
  expect(product.status()).toBe(201);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/products');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('products.xlsx');
  const bytes = await readFile(await file.path());

  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByLabel('Excel file (.xlsx)').setInputFiles({
    name: 'products.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: bytes,
  });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText(/0 new/)).toBeVisible();
  await expect(page.getByText('No problems found', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Import \d+ products$/ })).toBeVisible();
});

test('Showroom staff see products without cost or edit controls', async ({ page, playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL });
  expect((await admin.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const staff = await showroomUser(admin);
  await admin.dispose();

  await login(page, staff.phone, staff.password);
  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Shop price' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Buy price' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import' })).toHaveCount(0);
});
