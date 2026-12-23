import { expect, request, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, managerUser, requireAdmin } from './helpers';

/**
 * M6 Engineering reports (FR-B7-03, FR-B8-05, app-flow.md §4.9): Admin picks a report and a date
 * range, sees it on screen and exports it to Excel and PDF. A Manager has no Reports.
 */
test.beforeAll(requireAdmin);
test.slow();

test('FR-B7-03 FR-B8-05 Admin views a report for a range and exports it; a Manager has no reports', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);

  // An expense today shows in today's expenses report
  const category = await page.request.post('/api/expense-categories', {
    headers: CSRF,
    data: { name: `Reports e2e ${RUN}` },
  });
  expect(category.status()).toBe(201);
  const categoryId = ((await category.json()) as { data: { id: string } }).data.id;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const expense = await page.request.post('/api/expenses', {
    headers: { ...CSRF, 'Idempotency-Key': `rep-e2e-${RUN}` },
    data: { categoryId, date: today, amount: '123.45', method: 'CASH', note: `Report check ${RUN}` },
  });
  expect(expense.status()).toBe(201);

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  // Profit and loss for this month is the default
  await expect(page.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('cell', { name: 'Net profit' })).toBeVisible();
  await expect(page.getByRole('cell', { name: `Reports e2e ${RUN}` })).toBeVisible();

  await choose(page, 'Report', 'Expenses');
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(
    new RegExp(`report=expenses.*from=${today}&to=${today}|from=${today}&to=${today}.*report=expenses`),
  );
  const row = page.getByRole('row').filter({ hasText: `Report check ${RUN}` });
  await expect(row).toContainText('123.45');

  const excel = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await excel).suggestedFilename()).toBe(`expenses-${today}-to-${today}.xlsx`);
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).click();
  expect((await pdf).suggestedFilename()).toBe(`expenses-${today}-to-${today}.pdf`);

  // A Manager: no Reports in the menu, and the page is closed to them
  const api = await request.newContext({ baseURL: baseURL ?? '' });
  await api.post('/api/auth/login', {
    headers: CSRF,
    data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD },
  });
  const manager = await managerUser(api);
  await api.dispose();
  const other = await (await browser.newContext()).newPage();
  await login(other, manager.phone, manager.password);
  await expect(
    other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reports', exact: true }),
  ).toHaveCount(0);
  await other.goto('/reports');
  await expect(other.getByText("You don't have access to this page")).toBeVisible();
});
