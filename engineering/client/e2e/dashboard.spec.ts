import { expect, request, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, managerUser, requireAdmin } from './helpers';

/**
 * M6 Engineering dashboard (FR-B7-03, app-flow.md §1.1): Admin lands on it and sees jobs,
 * receivables, payables and today's attendance; its figures match the API and a new job is listed
 * under Received. A Manager has none.
 */
test.beforeAll(requireAdmin);
test.slow();

const openJobs = (n: number) => new RegExp(`^${String(n)}\\s*open jobs$`);

test('FR-B7-03 Admin sees the dashboard, its figures match the API and a new job is listed; a Manager has no dashboard', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  for (const card of ['Jobs', 'Receivables', 'Payables', "Today's attendance"]) {
    await expect(page.getByRole('region', { name: card })).toBeVisible();
  }

  // The figures follow the documents. Other specs add jobs in parallel, so the page is compared with
  // the API read just after it, retried until both agree.
  const jobs = page.getByRole('region', { name: 'Jobs' });
  const pageMatchesApi = async () => {
    await page.reload();
    const res = (await (await page.request.get('/api/dashboard')).json()) as {
      data: { jobs: { open: number } };
    };
    await expect(jobs.getByText(openJobs(res.data.jobs.open))).toBeVisible({ timeout: 3000 });
  };
  await expect(pageMatchesApi).toPass({ timeout: 30_000 });
  const customer = await page.request.post('/api/customers', {
    headers: CSRF,
    data: { name: `Dashboard customer ${RUN}`, type: 'CORPORATE' },
  });
  expect(customer.status()).toBe(201);
  const customerId = ((await customer.json()) as { data: { id: string } }).data.id;
  const job = await page.request.post('/api/customer-orders', {
    headers: { ...CSRF, 'Idempotency-Key': `dash-e2e-${RUN}` },
    data: {
      kind: 'DIRECT',
      customerId,
      title: `Dashboard job ${RUN}`,
      lines: [{ lineType: 'SERVICE', description: 'Wiring', unitLabel: 'job', qty: '1', rate: '5000' }],
    },
  });
  expect(job.status()).toBe(201);
  await expect(pageMatchesApi).toPass({ timeout: 30_000 });

  await jobs.getByRole('link', { name: 'Received', exact: true }).click();
  await expect(page).toHaveURL(/\/jobs\/orders\?state=RECEIVED$/);
  await expect(page.getByText(`Dashboard job ${RUN}`)).toBeVisible();

  // A Manager: no Dashboard in the menu, and the page is closed to them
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
    other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard', exact: true }),
  ).toHaveCount(0);
  await other.goto('/dashboard');
  await expect(other.getByText("You don't have access to this page")).toBeVisible();
});
