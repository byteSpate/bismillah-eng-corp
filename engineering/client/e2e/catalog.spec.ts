import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, managerUser, requireAdmin } from './helpers';

/**
 * M4 Engineering catalog smoke (FR-B8-01): categories and units, add and edit a product, Excel
 * export → import dry run, and that a Manager has no access. Needs E2E_LOGIN / E2E_PASSWORD (a seeded Admin).
 */
test.beforeAll(requireAdmin);

test('FR-B8-01 Admin adds a category and sees the seeded units', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('tab', { name: 'Units' }).click();
  await expect(page).toHaveURL(/\/stock\/products\/units$/);
  await expect(page.getByRole('cell', { name: 'Metre', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Products', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('tab', { name: 'Categories' }).click();
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Cable ${RUN}`);
  await page.getByRole('button', { name: 'Add category' }).last().click();
  await expect(page.getByText('Category added')).toBeVisible();
  await expect(page.getByRole('cell', { name: `Cable ${RUN}`, exact: true })).toBeVisible();
});

test('FR-B8-01 Admin adds, finds and edits a product', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/stock/products/categories');
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Wire ${RUN}`);
  await page.getByRole('button', { name: 'Add category' }).last().click();
  await expect(page.getByText('Category added')).toBeVisible();

  await page.goto('/stock/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  await page.getByLabel('Code', { exact: true }).fill(`w-${RUN}`);
  await page.getByLabel('Name', { exact: true }).fill(`House wire ${RUN}`);
  await choose(page, 'Category', `Wire ${RUN}`);
  await choose(page, 'Unit', 'Piece (pcs)');
  await page.getByLabel('Min stock', { exact: true }).fill('1.5');
  await page.getByRole('button', { name: 'Add product' }).last().click();
  await expect(page.getByText('pcs is counted in whole numbers')).toBeVisible();

  await choose(page, 'Unit', 'Metre (m)');
  await page.getByRole('button', { name: 'Add product' }).last().click();
  await expect(page.getByText('Product added')).toBeVisible();

  await page.getByRole('searchbox').fill(`w-${RUN}`);
  await expect(page).toHaveURL(new RegExp(`q=w-${RUN}`));
  const row = page.getByRole('row').filter({ hasText: `W-${RUN}` });
  await expect(row).toContainText('Low'); // no stock yet, min stock 1.5

  await row.getByRole('button', { name: `Actions for W-${RUN}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`House wire 1.5 rm ${RUN}`);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText('Product saved')).toBeVisible();
  await expect(row).toContainText(`House wire 1.5 rm ${RUN}`);
});

test('FR-B8-01 export downloads a file that re-imports as updates only', async ({ page, playwright, baseURL }) => {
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
      minStock: '0',
    },
  });
  expect(product.status()).toBe(201);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/stock/products');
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

test('a Manager has no Products link and no access to the page', async ({ page, playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL });
  expect((await admin.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const manager = await managerUser(admin);
  await admin.dispose();

  await login(page, manager.phone, manager.password);
  await expect(page.getByRole('link', { name: 'Products', exact: true })).toHaveCount(0);
  await page.goto('/stock/products');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});
