import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/** M1 purchases (FR-A3-02…04, app-flow.md §4.2): record pending and part-paid, receive part, void. */
test.beforeAll(requireAdmin);

test('FR-A3-02 / FR-A3-03 / FR-A3-04 Admin records a pending purchase, receives part of it and voids it', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Purchase ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string }[] };
  const code = `PUR-T-${RUN}`;
  const name = `Purchased product ${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code, name, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data[0]?.id, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' },
  });
  expect(product.ok()).toBe(true);
  const productId = ((await product.json()) as { data: { id: string } }).data.id;
  const supplierName = `Buy supplier ${RUN}`; // parties.spec.ts makes `Supplier ${RUN}` in the same run
  expect((await api.post('/api/suppliers', { headers: CSRF, data: { name: supplierName } })).ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Purchases', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Purchases' })).toBeVisible();
  await page.getByRole('link', { name: 'Record purchase' }).first().click();

  // Save with nothing picked: both pickers say what's missing.
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await expect(page.getByText('Pick a supplier')).toBeVisible();
  await expect(page.getByText('Add at least one item')).toBeVisible();

  await page.getByLabel('Supplier', { exact: true }).fill(supplierName);
  await page.getByRole('button', { name: new RegExp(supplierName) }).click();
  await page.getByLabel('Add a product').fill(code);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByLabel(/^Quantity, line 1/).fill('10');
  await page.getByLabel('Unit cost, line 1').fill('100');
  await page.getByLabel('Other charges').fill('50');
  await page.getByRole('checkbox', { name: 'Received now' }).click();
  await expect(page.getByText('Pending: receive the goods later from Pending products.')).toBeVisible();
  await page.getByLabel('Paid now').fill('300');
  await expect(page.getByLabel('Totals')).toContainText('1,050.00');
  await page.getByRole('button', { name: 'Save purchase' }).click();

  const heading = page.getByRole('heading', { name: /^PUR-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
  await expect(page.getByText(/^PV-\d{4}-\d{6}$/)).toBeVisible();
  const purchaseNo = (await heading.textContent()) ?? '';

  // Receive 4 of 10; more than is left is refused before it reaches the server.
  await page.getByRole('button', { name: 'Receive goods' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(`Received now: ${name}`).fill('11');
  await dialog.getByRole('button', { name: 'Receive goods' }).click();
  await expect(dialog.getByText('Only 10.000 still to come')).toBeVisible();
  await dialog.getByLabel(`Received now: ${name}`).fill('4');
  await dialog.getByRole('button', { name: 'Receive goods' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^GRN-\d{4}-\d{6}$/)).toBeVisible();
  const stock = (await (await page.request.get(`/api/products/${productId}`)).json()) as { data: { stockQty: string } };
  expect(stock.data.stockQty).toBe('4.000');

  // Pending products lists what is still to come.
  await page.goto('/purchases/pending');
  await page.getByPlaceholder('Search purchase number').fill(purchaseNo);
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('6.000');
  await page.getByRole('link', { name: purchaseNo }).click();

  // Void with a reason.
  await page.getByRole('button', { name: 'Void' }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('textbox').fill('Entered by mistake');
  await confirm.getByRole('button', { name: 'Void purchase' }).click();
  await expect(page.getByText('Voided', { exact: true }).first()).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Entered by mistake' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Receive goods' })).toHaveCount(0);
});

test('Showroom staff can view purchases but not record them', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await expect(page.getByRole('link', { name: 'Purchases' })).toHaveCount(0);
  await page.goto('/purchases');
  await expect(page.getByRole('heading', { name: 'Purchases' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Record purchase' })).toHaveCount(0);
  await page.goto('/purchases/new');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});
