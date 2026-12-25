import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * M3 gate (plan.md, same as M0): every Engineering role logs in, changes the temporary password,
 * and sees its own shell (app-flow.md §3). Needs a seeded Admin whose password is changed:
 * E2E_LOGIN / E2E_PASSWORD.
 */
const ADMIN_LOGIN = process.env.E2E_LOGIN ?? '';
const ADMIN_PASSWORD = process.env.E2E_PASSWORD ?? '';
const CSRF = { 'X-Requested-With': 'bec' };

const NAV = {
  ADMIN: [
    'Dashboard',
    'PO received',
    'Challans',
    'Invoices',
    'PO issued',
    'Bills',
    'Products',
    'Opening',
    'Receipts',
    'Adjust',
    'Customers',
    'Suppliers',
    'Payments',
    'Expenses',
    'Reports',
    'Assets',
    'Employees',
    'Attendance',
    'Leave',
    'Holidays',
    'Payroll',
    'Company',
    'Users',
    'VAT',
    'Attendance rules',
    'Leave types',
    'Audit log',
  ],
  MANAGER: ['Attendance', 'Leave', 'Attendance', 'Leave approvals'],
  EMPLOYEE: ['Attendance', 'Leave'],
} as const;

/** Retries until the sidebar shows exactly these links, in this order. */
async function expectNav(page: Page, labels: readonly string[]): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main' }).first();
  await expect(nav.getByRole('link')).toHaveText([...labels]);
}

async function login(page: Page, phone: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Phone or email').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

async function createUser(api: APIRequestContext, role: 'MANAGER' | 'EMPLOYEE') {
  const phone = `019${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const res = await api.post('/api/users', { headers: CSRF, data: { name: `E2E ${role}`, phone, role } });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { data: { temporaryPassword: string } };
  return { phone, temporaryPassword: body.data.temporaryPassword };
}

/** A plain 40 × 20 PNG. */
const LOGO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAIklEQVR4nGMIHSDAMGrxqMWjFo9aPGrxqMWjFo9aPHIsBgBg7R0OpWqWlgAAAABJRU5ErkJggg==',
  'base64',
);

test.beforeAll(() => {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD) throw new Error('Set E2E_LOGIN and E2E_PASSWORD (a seeded Admin).');
});

test('Admin sees the full Engineering shell and can open Users', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expectNav(page, NAV.ADMIN);
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
});

for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
  test(`${role} changes the temporary password and sees only its shell`, async ({ page, playwright, baseURL }) => {
    const admin = await playwright.request.newContext({ baseURL });
    const res = await admin.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } });
    expect(res.ok()).toBe(true);
    const user = await createUser(admin, role);
    await admin.dispose();

    await login(page, user.phone, user.temporaryPassword);
    await expect(page).toHaveURL(/\/change-password$/);
    const newPassword = `E2e-${Date.now()}`;
    await page.getByLabel('Temporary password').fill(user.temporaryPassword);
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByLabel('Repeat new password').fill(newPassword);
    await page.getByRole('button', { name: 'Save password' }).click();

    await expect(page).toHaveURL(/\/me$/);
    await expectNav(page, NAV[role]);

    // Hidden means absent: no Admin page, and never payroll (app-flow.md §2).
    for (const path of ['/settings/users', '/payroll']) {
      await page.goto(path);
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
    }
  });
}

test('Admin saves company and VAT settings', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/settings/company');
  const address = `House 12, Road ${Date.now() % 1000}, Dhaka`;
  await page.getByLabel('Address').fill(address);
  await page.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Address')).toHaveValue(address);

  await page.goto('/settings/vat');
  const defaultRate = page.getByRole('combobox', { name: 'Default rate' });
  await expect(defaultRate).not.toHaveText('');
  // Pick a default that differs from the stored one, so the form is dirty on every run.
  const next = (await defaultRate.innerText()).includes('7.5') ? '5%' : '7.5%';
  await page.getByLabel('Allowed rates (%)').fill('0, 5, 7.5, 15');
  await defaultRate.click();
  await page.getByRole('option', { name: next, exact: true }).click();
  await page.getByRole('button', { name: 'Save VAT' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Allowed rates (%)')).toHaveValue('0, 5, 7.5, 15');
  await expect(defaultRate).toHaveText(next);

  await page.getByLabel('Allowed rates (%)').fill('0, abc');
  await page.getByRole('button', { name: 'Save VAT' }).click();
  await expect(page.getByText('"abc" is not a rate between 0 and 100')).toBeVisible();
});

// In this file with the test above: both save the company setting, and one file's tests run in turn.
test('SC-5 the company logo is uploaded, shown and kept; a file that is not an image is refused', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/settings/company');
  const address = `Dhaka ${String(Date.now()).slice(-6)}`;
  await page.getByLabel('Address').fill(address);

  const file = page.getByLabel('Logo file');
  await file.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.getByText(/not a real \.png image/)).toBeVisible();

  await file.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO });
  await expect(page.getByText('Logo saved')).toBeVisible();
  const logo = page.getByRole('img', { name: 'Company logo' });
  await expect(logo).toHaveJSProperty('naturalWidth', 40);

  // What was typed before the upload is still there, and saving it keeps the logo.
  await expect(page.getByLabel('Address')).toHaveValue(address);
  await page.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Address')).toHaveValue(address);
  await expect(logo).toHaveJSProperty('naturalWidth', 40);
});

test('Users list filters live in the URL', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/settings/users');
  await page.getByRole('combobox', { name: 'Filter by role' }).click();
  await page.getByRole('option', { name: 'Manager' }).click();
  await expect(page).toHaveURL(/role=MANAGER/);
  await page.getByRole('searchbox').fill('E2E');
  await expect(page).toHaveURL(/q=E2E/);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Filter by role' })).toHaveText(/Manager/);
  await expect(page.getByRole('row')).not.toHaveCount(1);
});

test('a tab from before an upgrade reloads once when a page script is gone', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  // The next script the app asks for is missing, as after an upgrade.
  let missing = 0;
  await page.route('**/static/*.js', (route) => { missing += 1; return route.fulfill({ status: 404 }); }, { times: 1 });
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
  expect(missing).toBe(1);
  expect(await page.evaluate(() => sessionStorage.getItem('bec:reloaded-at'))).not.toBeNull();
});

test('the theme starts light, switches in the user menu and is remembered', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: /Admin/ }).click();
  await page.getByRole('menuitem', { name: 'Dark theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: /Admin/ }).click();
  await page.getByRole('menuitem', { name: 'Light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});
