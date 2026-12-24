import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/**
 * M1 stock history and party ledgers (FR-A7-02, FR-A4-08, FR-A3-05). Nothing posts movements or
 * ledger entries from the UI yet (opening balance and purchases do), so this checks the pages, the
 * filters, the statement download and who may open what.
 */
test.beforeAll(requireAdmin);

test('Admin opens a product’s stock history and a customer’s ledger and statement', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `History ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string }[] };
  const productName = `History product ${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: {
      code: `HIS-${RUN}`,
      name: productName,
      categoryId: ((await category.json()) as { data: { id: string } }).data.id,
      unitId: units.data[0]?.id,
      buyPrice: '10',
      shopPrice: '12',
      wholesalePrice: '11',
      minStock: '0',
    },
  });
  expect(product.ok()).toBe(true);
  const customerName = `Statement ${RUN}`;
  expect((await api.post('/api/customers', { headers: CSRF, data: { name: customerName, type: 'RETAIL' } })).ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByPlaceholder('Search code or name').fill(`HIS-${RUN}`);
  await page.getByRole('link', { name: productName }).click();
  await expect(page.getByRole('heading', { name: productName })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stock history' })).toBeVisible();
  await expect(page.getByText('No movements')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Products', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByPlaceholder('Search name, phone or code').fill(customerName);
  await page.getByRole('link', { name: customerName }).click();
  await expect(page.getByRole('heading', { name: 'Ledger', exact: true })).toBeVisible();
  await expect(page.getByText('No entries')).toBeVisible();

  await page.getByLabel('From').fill('2026-12-09');
  await page.getByLabel('To').fill('2026-12-01');
  await expect(page.getByText('The end date is before the start date')).toBeVisible();
  await page.getByRole('button', { name: 'Clear dates' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download statement' }).click();
  expect((await download).suggestedFilename()).toMatch(/^statement-CUS-\d{6}\.pdf$/);
});

test('Showroom staff read a customer ledger but not stock history or supplier ledgers', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const customer = await api.post('/api/customers', { headers: CSRF, data: { name: `Staff view ${RUN}`, type: 'RETAIL' } });
  const customerId = ((await customer.json()) as { data: { id: string } }).data.id;
  const supplier = await api.post('/api/suppliers', { headers: CSRF, data: { name: `Staff supplier ${RUN}` } });
  const supplierId = ((await supplier.json()) as { data: { id: string } }).data.id;
  const staff = await showroomUser(api); // logs this context in as the staff member
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await page.goto(`/customers/${customerId}`);
  await expect(page.getByRole('heading', { name: 'Ledger', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download statement' })).toHaveCount(0);

  await page.goto(`/suppliers/${supplierId}`);
  await expect(page.getByRole('heading', { name: 'Ledger', exact: true })).toHaveCount(0);
  await page.goto('/suppliers');
  await expect(page.getByRole('link', { name: `Staff supplier ${RUN}` })).toHaveCount(0);
});
