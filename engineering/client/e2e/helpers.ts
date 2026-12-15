import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** Shared by the smoke specs. E2E_LOGIN / E2E_PASSWORD are a seeded Admin whose password is already changed. */
export const ADMIN_LOGIN = process.env.E2E_LOGIN ?? '';
export const ADMIN_PASSWORD = process.env.E2E_PASSWORD ?? '';
export const CSRF = { 'X-Requested-With': 'bec' };
export const RUN = String(Date.now()).slice(-6);

export async function login(page: Page, phone: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Phone or email').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

export async function choose(page: Page, label: string, option: string): Promise<void> {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** A Manager account whose password is already changed, made through the API. Stock is Admin only. */
export async function managerUser(api: APIRequestContext): Promise<{ phone: string; password: string }> {
  const phone = `018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const created = await api.post('/api/users', { headers: CSRF, data: { name: `E2E manager ${RUN}`, phone, role: 'MANAGER' } });
  const temp = ((await created.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword;
  const manager = await api.post('/api/auth/login', { headers: CSRF, data: { login: phone, password: temp } });
  expect(manager.ok()).toBe(true);
  const password = `Manager-${RUN}-pw`;
  const changed = await api.post('/api/auth/change-password', { headers: CSRF, data: { currentPassword: temp, newPassword: password } });
  expect(changed.ok()).toBe(true);
  return { phone, password };
}

export function requireAdmin(): void {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD) throw new Error('Set E2E_LOGIN and E2E_PASSWORD (a seeded Admin).');
}
