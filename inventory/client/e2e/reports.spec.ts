import { expect, request, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/**
 * M6 Inventory reports (FR-A8-03, app-flow.md §4.9): Admin picks a report and a date range, sees it
 * on screen and exports it to Excel and PDF. Showroom staff have only the Daily report (owner,
 * 2026-12-22): the counter day, with no costs.
 */
test.beforeAll(requireAdmin);
test.slow();

test('FR-A8-03 Admin views and exports a report for a range; staff see the Daily report only', async ({
  page,
  browser,
  baseURL,
}) => {
  // A walk-in sale today
  const api = await request.newContext({ baseURL: baseURL ?? '' });
  await api.post('/api/auth/login', {
    headers: CSRF,
    data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD },
  });
  const data = async <T>(res: Promise<{ json: () => Promise<unknown> }>): Promise<T> =>
    ((await (await res).json()) as { data: T }).data;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const category = await data<{ id: string }>(
    api.post('/api/categories', { headers: CSRF, data: { name: `Reports ${RUN}` } }),
  );
  const units = await data<{ id: string; shortName: string }[]>(api.get('/api/units'));
  const product = await data<{ id: string }>(
    api.post('/api/products', {
      headers: CSRF,
      data: {
        code: `REP-${RUN}`,
        name: `Wall lamp ${RUN}`,
        categoryId: category.id,
        unitId: units.find((u) => u.shortName === 'pcs')?.id,
        buyPrice: '100',
        shopPrice: '350',
        wholesalePrice: '350',
        minStock: '0',
      },
    }),
  );
  const supplier = await data<{ id: string }>(
    api.post('/api/suppliers', { headers: CSRF, data: { name: `Reports supplier ${RUN}` } }),
  );
  const key = (n: string) => ({ ...CSRF, 'Idempotency-Key': `rep-${RUN}-${n}` });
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
  const sale = await data<{ saleNo: string }>(
    api.post('/api/sales', {
      headers: key('s'),
      data: {
        date: today,
        customerId: null,
        items: [{ productId: product.id, qty: '1', unitPrice: '350' }],
        vatRate: '0',
        payments: [{ method: 'CASH', amount: '350' }],
      },
    }),
  );
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Reports', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  // Profit and loss for this month is the default
  await expect(page.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('cell', { name: 'Net profit' })).toBeVisible();

  await choose(page, 'Report', 'Sales');
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(new RegExp(`from=${today}`));
  await expect(page.getByRole('row').filter({ hasText: sale.saleNo })).toContainText('350.00');

  const excel = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await excel).suggestedFilename()).toBe(`sales-${today}-to-${today}.xlsx`);
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).click();
  expect((await pdf).suggestedFilename()).toBe(`sales-${today}-to-${today}.pdf`);

  // Daily is in the picker; it opens the Daily report's own page
  await choose(page, 'Report', 'Daily');
  await expect(page).toHaveURL(/\/reports\/daily$/);
  await expect(page.getByRole('heading', { name: 'Daily report' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: sale.saleNo })).toContainText('350.00');

  // Showroom staff: the Daily report, with today's sale and the cash taken; no Reports
  const other = await (await browser.newContext()).newPage();
  await login(other, staff.phone, staff.password);
  const nav = other.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Daily report' }).click();
  await expect(other.getByRole('heading', { name: 'Daily report' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
  await expect(other.getByRole('region', { name: 'Money received' })).toBeVisible();
  await expect(other.getByRole('row').filter({ hasText: sale.saleNo })).toContainText('350.00');
  const daily = other.waitForEvent('download');
  await other.getByRole('button', { name: 'Excel' }).click();
  expect((await daily).suggestedFilename()).toBe(`daily-${today}.xlsx`);
  await other.goto('/reports');
  await expect(other.getByText("You don't have access to this page")).toBeVisible();
});
