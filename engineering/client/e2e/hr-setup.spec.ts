import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M5 HR setup (FR-B4-03, app-flow.md §5.0): Admin links a new login to an employee, adds a holiday
 * and saves the attendance rules.
 */
test.beforeAll(requireAdmin);

test('FR-B4-03 Admin links a login to an employee, adds a holiday and sets attendance rules', async ({ page, playwright, baseURL }) => {
  const digits = RUN.replace(/\D/g, '').padStart(8, '0').slice(-8);
  const person = `Selim ${RUN}`;
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const made = await api.post('/api/employees', {
    headers: CSRF,
    data: { name: person, phone: `016${digits}`, designation: 'Sales', workUnit: 'SHOWROOM', employmentType: 'PERMANENT', gender: 'MALE', joinDate: '2026-01-01' },
  });
  expect(made.ok()).toBe(true);
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);

  // Users: a new Employee login linked to the employee
  await page.goto('/settings/users');
  await page.getByRole('button', { name: 'Add user' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(person);
  await page.getByLabel('Mobile number').fill(`015${digits}`);
  await page.getByRole('textbox', { name: 'Employee (optional)' }).fill(person);
  await page.getByRole('button', { name: new RegExp(person) }).click();
  await page.getByRole('button', { name: 'Add user' }).last().click();
  await expect(page.getByRole('heading', { name: `Temporary password for ${person}` })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByPlaceholder(/Search/).fill(person);
  await expect(page.getByRole('row', { name: new RegExp(person) }).getByText(/EMP-\d{6}/)).toBeVisible();

  // Holidays: a day next year that depends on the run, so reruns rarely clash
  const nextYear = String(new Date().getFullYear() + 1);
  const day = `${nextYear}-0${String((Number(digits.slice(-1)) % 9) + 1)}-${String((Number(digits.slice(-3, -1)) % 28) + 1).padStart(2, '0')}`;
  await page.goto('/hr/holidays');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await page.getByLabel('Date').fill(day);
  await page.getByLabel('Name').fill(`Holiday ${RUN}`);
  await page.getByRole('button', { name: 'Add holiday' }).last().click();
  await expect(page.getByText('Holiday added').or(page.getByText('That day is already a holiday.')).first()).toBeVisible();
  // On a rerun the day may be taken already; close the dialog either way
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Year' }).click();
  await page.getByRole('option', { name: nextYear }).click();
  await expect(page.getByRole('row').nth(1)).toBeVisible();

  // Attendance rules: change the grace so the form is dirty on every run
  await page.goto('/settings/attendance');
  const grace = page.getByLabel('Grace (minutes)');
  await expect(grace).not.toHaveValue('');
  const next = (await grace.inputValue()) === '15' ? '10' : '15';
  await grace.fill(next);
  await page.getByRole('button', { name: 'Save rules' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Grace (minutes)')).toHaveValue(next);
});
