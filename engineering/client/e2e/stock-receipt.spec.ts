import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M4 Engineering stock receipt (FR-B8-03, FR-B8-04, app-flow.md §5.2 step 4): receive goods with a
 * unit cost, see the stock and average cost move and the receipt in stock history, then void it.
 */
test.beforeAll(requireAdmin);

test('FR-B8-03 Admin receives goods, sees them in stock history, then voids the receipt', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: `Receipt ${RUN}` } });
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; shortName: string }[] };
  const code = `RCV-P-${RUN}`;
  const name = `Received ${RUN}`;
  const product = await api.post('/api/products', {
    headers: CSRF,
    data: { code, name, categoryId: ((await category.json()) as { data: { id: string } }).data.id, unitId: units.data.find((u) => u.shortName === 'pcs')?.id, minStock: '0' },
  });
  expect(product.ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Receipts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Stock receipts' })).toBeVisible();
  await page.getByRole('link', { name: 'New receipt' }).first().click();

  await page.getByLabel('Add a product').fill(code);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByLabel(`Quantity: ${code} (pcs)`).fill('2.5');
  await page.getByLabel(`Unit cost: ${code}`).fill('120');
  await page.getByRole('button', { name: 'Save receipt' }).click();
  await expect(page.getByText('pcs is counted in whole numbers')).toBeVisible();

  await page.getByLabel(`Quantity: ${code} (pcs)`).fill('4');
  await expect(page.getByText('৳ 480.00').first()).toBeVisible();
  await page.getByLabel('Note').fill(`From the showroom ${RUN}`);
  await page.getByRole('button', { name: 'Save receipt' }).click();

  const heading = page.getByRole('heading', { name: /^RCV-\d{4}-\d{6}$/ });
  await expect(heading).toBeVisible();
  const receiptNo = (await heading.textContent()) ?? '';
  await expect(page.getByText(`From the showroom ${RUN}`)).toBeVisible();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();

  // The product shows the stock, the average cost and the receipt in its history.
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name: 'Stock history' })).toBeVisible();
  const history = page.getByRole('row', { name: new RegExp(receiptNo) });
  await expect(history).toContainText('Stock received');
  await expect(history).toContainText('+4 pcs');
  await page.goBack();

  // Void, with a reason: the stock goes back out.
  await page.getByRole('button', { name: 'Void' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Reason').fill('Entered on the wrong day');
  await dialog.getByRole('button', { name: 'Void' }).click();
  await expect(page.getByText(`${receiptNo} voided`)).toBeVisible();
  await expect(page.getByText(/Voided by .*: Entered on the wrong day/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Void' })).toHaveCount(0);

  await page.goto('/stock/receipts');
  await page.getByPlaceholder('Search receipt number').fill(receiptNo);
  await expect(page.getByRole('row', { name: new RegExp(receiptNo) })).toContainText('Voided');
});
