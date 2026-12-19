import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M5 attendance (FR-B4-01, FR-B4-04, FR-B4-05, app-flow.md §6): an Employee checks in on /me, their
 * Manager approves it on Team → Attendance, and Admin corrects it with a reason and sees the month.
 */
test.beforeAll(requireAdmin);
// Two staff logins with password changes plus three UI logins: bcrypt queues under parallel workers.
test.slow();

const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

async function employee(api: APIRequestContext, name: string, extra: object = {}): Promise<string> {
  const res = await api.post('/api/employees', {
    headers: CSRF,
    data: { name, phone: `016${digits()}`, designation: 'Technician', workUnit: 'ENGINEERING', employmentType: 'PERMANENT', gender: 'MALE', joinDate: '2026-01-01', ...extra },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

/** A login linked to an employee, with its password already changed. */
async function staff(api: APIRequestContext, baseURL: string, role: 'MANAGER' | 'EMPLOYEE', employeeId: string, name: string) {
  const phone = `015${digits()}`;
  const made = await api.post('/api/users', { headers: CSRF, data: { name, phone, role, employeeId } });
  expect(made.ok()).toBe(true);
  const temp = ((await made.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword;
  const own = await request.newContext({ baseURL });
  expect((await own.post('/api/auth/login', { headers: CSRF, data: { login: phone, password: temp } })).ok()).toBe(true);
  const password = `Staff-${RUN}-pw`;
  expect((await own.post('/api/auth/change-password', { headers: CSRF, data: { currentPassword: temp, newPassword: password } })).ok()).toBe(true);
  await own.dispose();
  return { phone, password };
}

test('FR-B4-01 FR-B4-05 FR-B4-04 check in, Manager approves, Admin corrects with a reason', async ({ browser, baseURL }) => {
  const base = baseURL ?? '';
  const api = await request.newContext({ baseURL: base });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const bossName = `Boss ${RUN}`;
  const techName = `Tech ${RUN}`;
  const boss = await employee(api, bossName);
  const tech = await employee(api, techName, { managerId: boss });
  const techLogin = await staff(api, base, 'EMPLOYEE', tech, techName);
  const bossLogin = await staff(api, base, 'MANAGER', boss, bossName);
  await api.dispose();

  // Employee: /me → Check in → Pending
  const techPage = await (await browser.newContext()).newPage();
  await login(techPage, techLogin.phone, techLogin.password);
  await expect(techPage).toHaveURL(/\/me$/);
  await techPage.getByRole('button', { name: 'Check in' }).click();
  const card = techPage.getByRole('region', { name: /^Today/ });
  await expect(card.getByText('Checked in', { exact: true })).toBeVisible();
  await expect(card.getByText('Pending')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Check out' })).toBeVisible();

  // Manager: Team → Attendance → approve the team member
  const bossPage = await (await browser.newContext()).newPage();
  await login(bossPage, bossLogin.phone, bossLogin.password);
  await bossPage.goto('/team/attendance');
  await expect(bossPage.getByRole('heading', { name: 'Team attendance' })).toBeVisible();
  const row = bossPage.getByRole('row', { name: new RegExp(techName) });
  await row.getByRole('button', { name: `Actions for ${techName}` }).click();
  await bossPage.getByRole('menuitem', { name: 'Approve' }).click();
  await expect(bossPage.getByText(`${techName} approved`)).toBeVisible();
  await expect(row.getByText('Approved')).toBeVisible();

  // Admin: HR → Attendance → correct with a reason; month report lists them
  const adminPage = await (await browser.newContext()).newPage();
  await login(adminPage, ADMIN_LOGIN, ADMIN_PASSWORD);
  await adminPage.goto('/hr/attendance');
  const adminRow = adminPage.getByRole('row', { name: new RegExp(techName) });
  await adminRow.getByRole('button', { name: `Actions for ${techName}` }).click();
  await adminPage.getByRole('menuitem', { name: 'Correct' }).click();
  await adminPage.getByLabel('Check-in').fill('00:05');
  await adminPage.getByLabel('Reason').fill('Gate register shows 12:05');
  await adminPage.getByRole('button', { name: 'Save day' }).click();
  await expect(adminPage.getByText('Day saved')).toBeVisible();
  await expect(adminRow.getByText('12:05 AM')).toBeVisible();
  await expect(adminRow.getByText('Present', { exact: true })).toBeVisible();

  await adminPage.getByRole('tab', { name: 'Month report' }).click();
  await expect(adminPage.getByRole('row', { name: new RegExp(techName) })).toBeVisible();
});
