import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * The top bar's bell (app-flow.md §3, §6.4): the Manager hears of a leave request and the employee
 * hears the answer. With no manager above them, the request reaches Admin.
 */
test.beforeAll(requireAdmin);
// Staff logins with password changes plus three UI logins: bcrypt queues under parallel workers.
test.slow();

const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

async function post<T>(api: APIRequestContext, path: string, data: object): Promise<T> {
  const res = await api.post(path, { headers: CSRF, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: T }).data;
}
interface Staff {
  api: APIRequestContext;
  employeeId: string;
  phone: string;
  password: string;
}
/** An employee with their own login, signed in through the API with the password already changed. */
async function staff(admin: APIRequestContext, baseURL: string | undefined, role: 'MANAGER' | 'EMPLOYEE', name: string, managerId?: string): Promise<Staff> {
  const { id: employeeId } = await post<{ id: string }>(admin, '/api/employees', {
    name,
    phone: `016${digits()}`,
    designation: 'Technician',
    workUnit: 'ENGINEERING',
    employmentType: 'PERMANENT',
    gender: 'MALE',
    joinDate: '2026-01-01',
    ...(managerId ? { managerId } : {}),
  });
  const phone = `015${digits()}`;
  const { temporaryPassword } = await post<{ temporaryPassword: string }>(admin, '/api/users', { name, phone, role, employeeId });
  const api = await request.newContext({ baseURL });
  await post(api, '/api/auth/login', { login: phone, password: temporaryPassword });
  const password = `Staff-${RUN}-pw`;
  await post(api, '/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: password });
  return { api, employeeId, phone, password };
}

/** Next year: always in the future and inside one year. */
const Y = String(new Date().getFullYear() + 1);
async function askCasual(who: Staff, day: string): Promise<{ id: string }> {
  const types = (await (await who.api.get('/api/leave-types')).json()) as { data: { id: string; code: string }[] };
  return post<{ id: string }>(who.api, '/api/leave-requests', {
    leaveTypeId: types.data.find((t) => t.code === 'CASUAL')?.id,
    startDate: day,
    endDate: day,
    reason: 'Family wedding',
  });
}

test('FR-B5-02 FR-B5-03 The bell tells the Manager about a request, the employee about each decision, and Admin when there is no manager', async ({ page, browser, baseURL }) => {
  const admin = await request.newContext({ baseURL });
  await post(admin, '/api/auth/login', { login: ADMIN_LOGIN, password: ADMIN_PASSWORD });
  const bossName = `Bell Boss ${RUN}`;
  const techName = `Bell Tech ${RUN}`;
  const boss = await staff(admin, baseURL, 'MANAGER', bossName);
  const tech = await staff(admin, baseURL, 'EMPLOYEE', techName, boss.employeeId);
  const first = await askCasual(tech, `${Y}-04-06`);

  // Manager: one unread, and it leads to the team's requests.
  const bossPage = await (await browser.newContext({ baseURL })).newPage();
  await login(bossPage, boss.phone, boss.password);
  const bossBell = bossPage.getByRole('button', { name: /^Notifications/ });
  await expect(bossBell).toHaveAccessibleName('Notifications, 1 unread');
  await bossBell.click();
  const asked = bossPage.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: new RegExp(techName) });
  await expect(asked).toContainText(`Unread: ${techName} asks for Casual leave`);
  await asked.click();
  await expect(bossPage).toHaveURL(/\/team\/leave$/);
  await expect(bossPage.getByRole('row', { name: new RegExp(techName) })).toBeVisible();
  await expect(bossBell).toHaveAccessibleName('Notifications');

  // Employee, on a phone, with My leave already open. The clock is ours, so a minute passes at once.
  const phone = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } });
  const techPage = await phone.newPage();
  await techPage.clock.install();
  await login(techPage, tech.phone, tech.password);
  await techPage.goto('/me/leave');
  await expect(techPage.getByText('Pending', { exact: true })).toBeVisible();
  const bell = techPage.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications');

  await post(boss.api, `/api/leave-requests/${first.id}/reject`, { note: 'Site handover that day.' });
  await techPage.clock.fastForward(60_000);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await bell.click();
  const list = techPage.getByRole('dialog', { name: 'Notifications' });
  const box = await list.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  await expect(list.getByRole('link', { name: /was rejected/ })).toContainText('Site handover that day.');
  await list.getByRole('link', { name: /was rejected/ }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  // The page was already open: following the link still brings the new status.
  await expect(techPage.getByText('Rejected', { exact: true })).toBeVisible();

  const second = await askCasual(tech, `${Y}-04-07`);
  await post(boss.api, `/api/leave-requests/${second.id}/approve`, {});
  await techPage.clock.fastForward(60_000);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await bell.click();
  await expect(list.getByRole('link')).toHaveText([/^Unread: Your Casual leave was approved/, /was rejected/]);
  await list.getByRole('button', { name: 'Mark all read' }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  await expect(list.getByText('Unread:')).toHaveCount(0);

  // The Manager has nobody above them: Admin is told, and lands on HR → Leave. Other specs may notify
  // the same Admin, so look for this request, not for a count.
  await askCasual(boss, `${Y}-04-08`);
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Notifications, \d+ unread$/ }).click();
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: new RegExp(bossName) }).click();
  await expect(page).toHaveURL(/\/hr\/leave$/);
  await expect(page.getByRole('row', { name: new RegExp(bossName) })).toBeVisible();

  await Promise.all([phone.close(), bossPage.context().close(), admin.dispose(), boss.api.dispose(), tech.api.dispose()]);
});
