import { expect, request, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, RUN, choose, login, managerUser, requireAdmin } from './helpers';

/**
 * M6 Engineering expenses (FR-B7-03, app-flow.md §5.2a): Admin adds a category, records an expense,
 * finds it and voids it. A Manager has no Expenses.
 */
test.beforeAll(requireAdmin);
test.slow();

test('FR-B7-03 add a category, record an expense, find it, void it; a Manager has no expenses', async ({
  page,
  browser,
  baseURL,
}) => {
  const name = `Fuel ${RUN}`;
  const note = `Generator diesel ${RUN}`;
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/expenses');
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Categories' }).click();
  await page.getByRole('button', { name: 'New category' }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name} added`)).toBeVisible();
  await expect(page.getByRole('row', { name: /Salary/ }).getByText('Posted by payroll')).toBeVisible();

  await page.getByRole('tab', { name: 'Expenses', exact: true }).click();
  await page.getByRole('button', { name: 'New expense' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Amount').fill('1500.50');
  await dialog.getByRole('button', { name: 'Save expense' }).click();
  await expect(dialog.getByText('Pick a category')).toHaveCount(2);
  await choose(page, 'Category', name);
  await dialog.getByLabel('Note').fill(note);
  await dialog.getByRole('button', { name: 'Save expense' }).click();
  await expect(page.getByText(/^EEX-\d{4}-\d{6} saved$/)).toBeVisible();

  await page.getByPlaceholder('Search number or note').fill(note);
  const row = page.getByRole('row', { name: new RegExp(note) });
  await expect(row.getByText('৳ 1,500.50')).toBeVisible();
  await row.getByRole('button', { name: /^Void EEX-/ }).click();
  await page.getByRole('alertdialog').getByRole('textbox').fill('Entered twice');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Void expense' }).click();
  await expect(row.getByText('Voided')).toBeVisible();
  await expect(row.getByRole('button', { name: /^Void EEX-/ })).toHaveCount(0);

  // A Manager: no Expenses in the menu, and the page is closed to them
  const api = await request.newContext({ baseURL: baseURL ?? '' });
  await api.post('/api/auth/login', {
    headers: { 'X-Requested-With': 'bec' },
    data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD },
  });
  const manager = await managerUser(api);
  await api.dispose();
  const other = await (await browser.newContext()).newPage();
  await login(other, manager.phone, manager.password);
  await expect(
    other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Expenses', exact: true }),
  ).toHaveCount(0);
  await other.goto('/expenses');
  await expect(other.getByText("You don't have access to this page")).toBeVisible();
});
