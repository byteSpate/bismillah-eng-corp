import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin } from './helpers';

/** M4 Engineering stock adjustment (FR-B8-04): count a category, give a reason, see it in stock history. */
test.beforeAll(requireAdmin);

test('FR-B8-04 Admin counts a category, must give a reason, and the difference shows in stock history', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const categoryName = `Count ${RUN}`;
  const category = await api.post('/api/categories', { headers: CSRF, data: { name: categoryName } });
  const categoryId = ((await category.json()) as { data: { id: string } }).data.id;
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string }[] };
  const addProduct = async (code: string) => {
    const res = await api.post('/api/products', {
      headers: CSRF,
      data: { code, name: `Counted ${code}`, categoryId, unitId: units.data[0]?.id, minStock: '0' },
    });
    return ((await res.json()) as { data: { id: string } }).data.id;
  };
  const shortId = await addProduct(`CNT-A-${RUN}`);
  const rightId = await addProduct(`CNT-B-${RUN}`);
  const received = await api.post('/api/stock-receipts', {
    headers: { ...CSRF, 'Idempotency-Key': `e2e-count-${RUN}` },
    data: { date: '2026-12-01', lines: [{ productId: shortId, qty: '5', unitCost: '100' }, { productId: rightId, qty: '3', unitCost: '40' }] },
  });
  expect(received.ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Adjust', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Stock adjustments' })).toBeVisible();
  await page.getByRole('link', { name: 'New count' }).first().click();

  await choose(page, 'Category to count', `${categoryName} (2)`);
  await page.getByRole('button', { name: 'Add all' }).click();
  const short = page.getByLabel(new RegExp(`^Counted: CNT-A-${RUN}`));
  const right = page.getByLabel(new RegExp(`^Counted: CNT-B-${RUN}`));
  await short.fill('7');
  await right.fill('3');
  await expect(page.getByText('+2.000')).toBeVisible();

  await page.getByRole('button', { name: 'Save count' }).click();
  await expect(page.getByText('Say why, in a few words')).toBeVisible();
  await page.getByLabel('Reason').fill(`Shelf count ${RUN}`);
  await page.getByRole('button', { name: 'Save count' }).click();

  await expect(page.getByRole('heading', { name: /^EADJ-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText('2 counted, 1 changed')).toBeVisible();

  await page.getByRole('link', { name: `Counted CNT-A-${RUN}` }).click();
  const history = page.getByRole('row', { name: new RegExp(`Shelf count ${RUN}`) });
  await expect(history).toContainText('Adjustment');
  await expect(history).toContainText('+2');
  await expect(history).toContainText(/by /);

  await page.goto('/stock/adjust');
  await page.getByPlaceholder('Search adjustment number').fill('EADJ-');
  await expect(page.getByRole('row', { name: new RegExp(`Shelf count ${RUN}`) })).toBeVisible();
});
