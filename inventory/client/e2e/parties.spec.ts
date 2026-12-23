import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/**
 * M1 customers and suppliers smoke (FR-A4-01, FR-A3-01, FR-A2-02): Admin adds a distributor with an
 * opening due and finds them; Admin adds a supplier; Showroom staff quick-add a customer and only
 * read suppliers.
 */
test.beforeAll(requireAdmin);

const phone = (prefix: string) => `${prefix}${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

test('FR-A4-01 Admin adds a distributor with an opening due and finds them', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Distributor ${RUN}`);
  await choose(page, 'Type', 'Distributor');
  const mobile = phone('015');
  await dialog.getByLabel('Mobile number (optional)').fill(mobile);
  await dialog.getByLabel('Credit limit (optional)').fill('50000');
  await dialog.getByLabel('Opening due').fill('1250.50');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Customer added')).toBeVisible();

  await page.getByPlaceholder('Search name, phone or code').fill(mobile);
  const row = page.getByRole('row', { name: new RegExp(`Distributor ${RUN}`) });
  await expect(row).toBeVisible();
  await expect(row.getByText('Distributor', { exact: true })).toBeVisible();
  await expect(row.getByText(/CUS-\d{6}/)).toBeVisible();
});

test('FR-A3-01 Admin adds a supplier with an opening payable', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Suppliers', exact: true }).click();
  await page.getByRole('button', { name: 'Add supplier' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Supplier ${RUN}`);
  await dialog.getByLabel('Opening payable').fill('20000');
  await dialog.getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByText('Supplier added')).toBeVisible();
  await page.getByPlaceholder('Search name, phone or code').fill(`Supplier ${RUN}`);
  await expect(page.getByText(`Supplier ${RUN}`, { exact: true })).toBeVisible();
});

test('Showroom staff quick-add a customer and only read suppliers', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Credit limit (optional)')).toHaveCount(0);
  await expect(dialog.getByLabel('Opening due')).toHaveCount(0);
  await dialog.getByLabel('Name', { exact: true }).fill(`Walk-in ${RUN}`);
  await dialog.getByLabel('Mobile number', { exact: true }).fill(phone('016'));
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Customer added')).toBeVisible();
  await expect(page.getByRole('button', { name: `Actions for Walk-in ${RUN}` })).toHaveCount(0);

  // Not in the staff nav (app-flow §3), but the list is readable (trd: S read list).
  await expect(page.getByRole('link', { name: 'Suppliers' })).toHaveCount(0);
  await page.goto('/suppliers');
  await expect(page.getByRole('heading', { name: 'Suppliers' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add supplier' })).toHaveCount(0);
});
