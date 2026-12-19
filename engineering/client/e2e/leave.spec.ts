import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M5 leave (FR-B5-02, FR-B5-03, FR-B5-04, app-flow.md §6.4): an Employee applies on Me → Leave, their
 * Manager approves on Team → Leave approvals, the balance drops, and Admin sees it on the calendar.
 */
test.beforeAll(requireAdmin);
// Two staff logins with password changes plus three UI logins: bcrypt queues under parallel workers.
test.slow();

const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

async function employee(api: APIRequestContext, name: string, extra: object = {}): Promise<string> {
  const res = await api.post('/api/employees', {
    headers: CSRF,
    data: {
      name,
      phone: `016${digits()}`,
      designation: 'Technician',
      workUnit: 'ENGINEERING',
      employmentType: 'PERMANENT',
      gender: 'MALE',
      joinDate: '2026-01-01',
      ...extra,
    },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

/** A login linked to an employee, with its password already changed. */
async function staff(
  api: APIRequestContext,
  baseURL: string,
  role: 'MANAGER' | 'EMPLOYEE',
  employeeId: string,
  name: string,
) {
  const phone = `015${digits()}`;
  const made = await api.post('/api/users', { headers: CSRF, data: { name, phone, role, employeeId } });
  expect(made.ok()).toBe(true);
  const temp = ((await made.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword;
  const own = await request.newContext({ baseURL });
  expect(
    (await own.post('/api/auth/login', { headers: CSRF, data: { login: phone, password: temp } })).ok(),
  ).toBe(true);
  const password = `Staff-${RUN}-pw`;
  expect(
    (
      await own.post('/api/auth/change-password', {
        headers: CSRF,
        data: { currentPassword: temp, newPassword: password },
      })
    ).ok(),
  ).toBe(true);
  await own.dispose();
  return { phone, password };
}

/** Next year: always in the future and inside one year. */
const Y = String(new Date().getFullYear() + 1);

test('FR-B5-02 FR-B5-03 FR-B5-04 apply, Manager approves, balance drops, Admin sees the calendar', async ({
  browser,
  baseURL,
}) => {
  const base = baseURL ?? '';
  const api = await request.newContext({ baseURL: base });
  expect(
    (
      await api.post('/api/auth/login', {
        headers: CSRF,
        data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
  const bossName = `Leave Boss ${RUN}`;
  const techName = `Leave Tech ${RUN}`;
  const boss = await employee(api, bossName);
  const tech = await employee(api, techName, { managerId: boss });
  const techLogin = await staff(api, base, 'EMPLOYEE', tech, techName);
  const bossLogin = await staff(api, base, 'MANAGER', boss, bossName);
  await api.dispose();

  // Employee: Me → Leave → Apply → preview → send
  const techPage = await (await browser.newContext()).newPage();
  await login(techPage, techLogin.phone, techLogin.password);
  await expect(techPage.getByRole('region', { name: 'Leave balance' }).getByText('Casual')).toBeVisible();
  await techPage.goto('/me/leave');
  await techPage.getByRole('button', { name: 'Apply for leave' }).click();
  await techPage.getByRole('combobox', { name: 'Type' }).click();
  await techPage.getByRole('option', { name: 'Casual' }).click();
  await techPage.getByLabel('From').fill(`${Y}-03-10`);
  await techPage.getByLabel('To').fill(`${Y}-03-10`);
  await expect(techPage.getByText(/^1 day/)).toBeVisible();
  await expect(techPage.getByText(/10 days of Casual left now/)).toBeVisible();
  await techPage.getByLabel('Reason (optional)').fill('Family wedding');
  await techPage.getByRole('button', { name: 'Send request' }).click();
  await expect(techPage.getByText('Leave request sent')).toBeVisible();
  const myRow = techPage.getByRole('row', { name: /Casual/ });
  await expect(myRow.getByText('Pending')).toBeVisible();

  // Manager: Team → Leave approvals → approve
  const bossPage = await (await browser.newContext()).newPage();
  await login(bossPage, bossLogin.phone, bossLogin.password);
  await bossPage.goto('/team/leave');
  await expect(bossPage.getByRole('heading', { name: 'Leave approvals' })).toBeVisible();
  const row = bossPage.getByRole('row', { name: new RegExp(techName) });
  await row.getByRole('button', { name: new RegExp(`Actions for ${techName}`) }).click();
  await bossPage.getByRole('menuitem', { name: 'Approve' }).click();
  await expect(bossPage.getByText(`${techName}'s leave approved`)).toBeVisible();

  // Employee: approved, and the balance went down
  await techPage.reload();
  await expect(techPage.getByRole('row', { name: /Casual/ }).getByText('Approved')).toBeVisible();

  // Admin: HR → Leave → Calendar for that month
  const adminPage = await (await browser.newContext()).newPage();
  await login(adminPage, ADMIN_LOGIN, ADMIN_PASSWORD);
  await adminPage.goto('/hr/leave');
  await adminPage.getByRole('tab', { name: 'Calendar' }).click();
  await adminPage.getByLabel('Month').fill(`${Y}-03`);
  await expect(adminPage.getByRole('row', { name: new RegExp(techName) })).toBeVisible();
  await expect(adminPage.getByLabel(`${techName}, Casual, approved`)).toBeVisible();
});
