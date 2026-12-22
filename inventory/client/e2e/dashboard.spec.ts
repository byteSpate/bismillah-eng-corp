import { expect, request, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/**
 * M6 Inventory dashboard (FR-A8-02, app-flow.md §1.1): Admin lands on it and sees today's trading,
 * dues, low stock and this month's best seller, each card opening its list. Showroom staff have no
 * dashboard (owner, 2026-12-22: their daily view is the Daily report).
 */
test.beforeAll(requireAdmin);
test.slow();

test('FR-A8-02 the dashboard shows the day, dues, low stock and top products; staff have none', async ({
  page,
  browser,
  baseURL,
}) => {
  // A product sold today for far more than the other specs sell, so it is among this month's top
  const api = await request.newContext({ baseURL: baseURL ?? '' });
  await api.post('/api/auth/login', {
    headers: CSRF,
    data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD },
  });
  const data = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> =>
    ((await (await res).json()) as { data: T }).data;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const category = await data<{ id: string }>(
    api.post('/api/categories', { headers: CSRF, data: { name: `Dash ${RUN}` } }),
  );
  const units = await data<{ id: string; shortName: string }[]>(api.get('/api/units'));
  const code = `DSH-${RUN}`;
  const product = await data<{ id: string }>(
    api.post('/api/products', {
      headers: CSRF,
      data: {
        code,
        name: `Chandelier ${RUN}`,
        categoryId: category.id,
        unitId: units.find((u) => u.shortName === 'pcs')?.id,
        buyPrice: '100',
        shopPrice: '900000',
        wholesalePrice: '900000',
        minStock: '0',
      },
    }),
  );
  const supplier = await data<{ id: string }>(
    api.post('/api/suppliers', { headers: CSRF, data: { name: `Dash supplier ${RUN}` } }),
  );
  const key = (n: string) => ({ ...CSRF, 'Idempotency-Key': `dash-${RUN}-${n}` });
  const bought = await api.post('/api/purchases', {
    headers: key('p'),
    data: {
      supplierId: supplier.id,
      date: today,
      items: [{ productId: product.id, qty: '2', unitCost: '100' }],
      receiveNow: true,
    },
  });
  expect(bought.ok()).toBe(true);
  const sold = await api.post('/api/sales', {
    headers: key('s'),
    data: {
      date: today,
      customerId: null,
      items: [{ productId: product.id, qty: '1', unitPrice: '900000' }],
      vatRate: '0',
      payments: [{ method: 'CASH', amount: '900000' }],
    },
  });
  expect(sold.ok()).toBe(true);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  for (const card of ["Today's sales", "Today's purchases", 'Customer dues', 'Supplier dues', 'Low stock']) {
    await expect(page.getByRole('region', { name: card, exact: true })).toBeVisible();
  }
  const top = page.getByRole('region', { name: 'Top products this month' });
  const best = top.getByRole('link', { name: new RegExp(code) });
  await expect(best).toBeVisible();

  await page
    .getByRole('region', { name: 'Low stock', exact: true })
    .getByRole('link', { name: 'See low stock' })
    .click();
  await expect(page).toHaveURL(/\/stock\/low$/);
  await page.goBack();
  await best.click();
  await expect(page.getByRole('heading', { name: `Chandelier ${RUN}` })).toBeVisible();

  // Showroom staff land on POS; no Dashboard link, and the page is closed to them
  const other = await (await browser.newContext()).newPage();
  await login(other, staff.phone, staff.password);
  await expect(other).toHaveURL(/\/pos$/);
  await expect(
    other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }),
  ).toHaveCount(0);
  await other.goto('/dashboard');
  await expect(other.getByText("You don't have access to this page")).toBeVisible();
});
