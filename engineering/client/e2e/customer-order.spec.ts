import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, managerUser, requireAdmin } from './helpers';

/**
 * M4 PO received (FR-B1-01…03, FR-B1-08, app-flow.md §5.1 steps 1–2): Admin records a customer PO
 * with a goods and a service line, attaches the PO file, edits the order, and prints the summary.
 * Manager has no access.
 */
test.beforeAll(requireAdmin);

test('FR-B1-01 Admin records a customer PO with goods and a service, attaches the PO file and edits it', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Order ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const code = `JOB-P-${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code, name: `Breaker ${RUN}`, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data.find((u) => u.shortName === 'pcs')?.id, minStock: '0' },
  });
  expect(product.ok()).toBe(true);
  const customerName = `Order customer ${RUN}`;
  expect((await api.post('/api/customers', { headers: CSRF, data: { name: customerName, type: 'CORPORATE' } })).ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'PO received', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'PO received' })).toBeVisible();
  await page.getByRole('link', { name: 'New order' }).first().click();
  await expect(page.getByRole('heading', { name: 'New order' })).toBeVisible();

  // A PO without its number and date is refused.
  await page.getByLabel('Title', { exact: true }).fill(`Panel wiring ${RUN}`);
  await page.getByRole('button', { name: 'Save order' }).click();
  await expect(page.getByText("Enter the customer's PO number")).toBeVisible();

  await page.getByLabel('Customer PO number').fill(`PO-${RUN}`);
  await page.getByLabel('PO date').fill('2026-12-10');
  await page.getByLabel('Customer', { exact: true }).fill(customerName);
  await page.getByRole('button', { name: new RegExp(customerName) }).click();
  await expect(page.getByRole('button', { name: 'Change' })).toBeVisible();

  await page.getByRole('button', { name: 'Add goods' }).click();
  await page.getByLabel('Add a product').fill(code);
  await page.getByRole('button', { name: new RegExp(`Breaker ${RUN}`) }).click();
  await page.getByLabel('Quantity: line 1').fill('4');
  await page.getByLabel('Rate: line 1').fill('1250');
  await page.getByRole('button', { name: 'Add service' }).click();
  await page.getByLabel('Description: line 2').fill('Panel installation');
  await page.getByLabel('Unit: line 2').fill('job');
  await page.getByLabel('Quantity: line 2').fill('1');
  await page.getByLabel('Rate: line 2').fill('8000');
  await expect(page.getByText('৳ 13,000.00')).toBeVisible();
  await page.getByRole('button', { name: 'Save order' }).click();

  const heading = page.getByRole('heading', { name: /^JOB-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText('Received', { exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Panel installation/ })).toContainText('1.000 job');
  await expect(page.getByRole('row', { name: new RegExp(`Breaker ${RUN}`) })).toContainText('4.000');

  // The customer's PO file.
  await page.getByLabel('PO file').setInputFiles({ name: `PO-${RUN}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await expect(page.getByText(`PO-${RUN}.pdf attached`)).toBeVisible();
  await expect(page.getByRole('button', { name: `PO-${RUN}.pdf` })).toBeVisible();

  // Nothing delivered yet, so the whole order can change.
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: /^Edit JOB-/ })).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill(`Panel wiring, block B ${RUN}`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`Panel wiring, block B ${RUN}`)).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print summary' }).click();
  expect((await download).suggestedFilename()).toMatch(/^JOB-\d{4}-\d{6}\.pdf$/);

  await page.getByRole('link', { name: 'PO received', exact: true }).click();
  await choose(page, 'Filter by kind', 'Customer PO');
  await page.getByPlaceholder('Search order or PO number, or title').fill(`PO-${RUN}`);
  await expect(page.getByRole('row', { name: new RegExp(`Panel wiring, block B ${RUN}`) })).toBeVisible();
});

test('PO received is Admin only: Manager sees no link and no page', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const manager = await managerUser(api);
  await api.dispose();

  await login(page, manager.phone, manager.password);
  await expect(page.getByRole('link', { name: 'PO received', exact: true })).toHaveCount(0);
  await page.goto('/jobs/orders');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});
