import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M5 payroll (FR-B6-01..04, app-flow.md §6.5): Admin sets a salary, opens a month, adjusts a line,
 * approves, marks it paid (a Salary expense) and downloads the pay sheet. An Employee has no
 * payroll anywhere.
 */
test.beforeAll(requireAdmin);
// A staff login with a password change plus two UI logins: bcrypt queues under parallel workers.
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

/** A past month no earlier run of this spec used: the dev database keeps runs between runs. */
const MONTH = (() => {
  const n = Number(RUN) % 120;
  return `${String(2015 + Math.floor(n / 12))}-${String((n % 12) + 1).padStart(2, '0')}`;
})();
const MONTH_TEXT = new Date(`${MONTH}-01T00:00:00`).toLocaleString('en-US', {
  month: 'short',
  year: 'numeric',
});

test('FR-B6-01 FR-B6-02 FR-B6-03 FR-B6-04 salary, open month, adjust, approve, mark paid, pay sheet', async ({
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
  const name = `Payee ${RUN}`;
  const id = await employee(api, name, { joinDate: '2015-01-01' });
  const staffLogin = await staff(api, base, 'EMPLOYEE', id, name);
  await api.dispose();

  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.goto('/payroll');
  await page.getByRole('tab', { name: 'Salaries' }).click();
  await page.getByRole('button', { name: `Set salary for ${name}` }).click();
  await page.getByLabel('Basic (monthly)').fill('30000');
  await page.getByRole('button', { name: 'Allowance' }).click();
  await page.getByLabel('Line 1 name').fill('House rent');
  await page.getByLabel('Line 1 amount').fill('5000');
  await page.getByRole('button', { name: 'Save salary' }).click();
  await expect(page.getByText(`Salary saved for ${name}`)).toBeVisible();
  await expect(
    page
      .getByRole('row', { name: new RegExp(name) })
      .getByText('৳ 35,000.00')
      .first(),
  ).toBeVisible();

  // Open the month → the run page
  await page.getByRole('tab', { name: 'Months' }).click();
  await page.getByRole('button', { name: 'Open month' }).click();
  await page.getByRole('dialog').getByLabel('Month').fill(MONTH);
  await page.getByRole('dialog').getByRole('button', { name: 'Open month' }).click();
  await expect(page.getByRole('heading', { name: `Payroll · ${MONTH_TEXT}` })).toBeVisible();
  const row = page.getByRole('row', { name: new RegExp(name) });
  await expect(row.getByText('৳ 35,000.00').first()).toBeVisible();

  // Adjust, approve, mark paid
  await row.getByRole('button', { name: `Adjust ${name}` }).click();
  await page.getByLabel('Adjustment').fill('500');
  await page.getByLabel('Note').fill('Overtime');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('৳ 35,500.00')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(`${MONTH_TEXT} approved`)).toBeVisible();
  await expect(row.getByRole('button', { name: `Adjust ${name}` })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark paid' }).click();
  await expect(page.getByText(/marked paid \(EEX-/)).toBeVisible();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();

  // Messages show over the page's top-right buttons, and stay while the mouse is on them.
  await page.mouse.move(0, 0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pay sheet' }).click();
  expect((await download).suggestedFilename()).toBe(`pay-sheet-${MONTH}.pdf`);

  // The employee: no Payroll in the menu, and the page is closed to them
  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staffLogin.phone, staffLogin.password);
  await expect(
    staffPage.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Payroll', exact: true }),
  ).toHaveCount(0);
  await staffPage.goto('/payroll');
  await expect(staffPage.getByText("You don't have access to this page")).toBeVisible();
});
