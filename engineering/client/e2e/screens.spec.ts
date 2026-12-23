import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { Role } from '@shared/enums';
import { can, type Permission } from '@shared/permissions';
import { AREAS } from '../src/app/areas';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M7 sweep: every page, for every role, at the two widths we support (NFR-10). A page the role may
 * open renders without an error and without scrolling sideways; any other page says "no access".
 */
test.beforeAll(requireAdmin);
test.describe.configure({ mode: 'parallel' });

const WIDTHS = [
  { name: '1366 px', width: 1366, height: 768 },
  { name: '360 px', width: 360, height: 740 },
] as const;

interface Screen {
  path: string;
  permission: Permission;
}

/** Pages under an area (router.tsx DETAILS) that need no record. */
const SUB_PAGES: readonly Screen[] = [
  { path: '/payments/receive', permission: 'payments.in' },
  { path: '/payments/pay', permission: 'payments.out' },
  { path: '/purchasing/orders/new', permission: 'eng.manage' },
  { path: '/purchasing/bills/new', permission: 'eng.manage' },
  { path: '/jobs/invoices/new', permission: 'eng.manage' },
  { path: '/jobs/challans/new', permission: 'eng.manage' },
  { path: '/jobs/orders/new', permission: 'eng.manage' },
  { path: '/stock/receipts/new', permission: 'stock.manage' },
  { path: '/stock/adjust/new', permission: 'stock.manage' },
];

/** The business date (Asia/Dhaka), as the server counts "today". */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

async function create(api: APIRequestContext, path: string, data: object): Promise<string> {
  const res = await api.post(path, { headers: { ...CSRF, 'Idempotency-Key': randomUUID() }, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

interface Made {
  id: string;
  lines: { id: string }[];
}
async function createWithLines(api: APIRequestContext, path: string, data: object): Promise<Made> {
  const id = await create(api, path, data);
  return ((await (await api.get(`${path}/${id}`)).json()) as { data: Made }).data;
}

async function employee(api: APIRequestContext, name: string): Promise<string> {
  const phone = `016${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  return create(api, '/api/employees', {
    name,
    phone,
    designation: 'Senior electrical technician',
    workUnit: 'ENGINEERING',
    employmentType: 'PERMANENT',
    gender: 'MALE',
    joinDate: '2026-01-01',
  });
}

/** That month as a draft. A month opens once, so a second run on the same database uses the one there. */
async function payrollRun(api: APIRequestContext, employeeId: string, month: string): Promise<string> {
  const salary = { basic: '125000', effectiveFrom: '2026-01-01', components: [{ kind: 'ALLOWANCE', name: 'House rent', amount: '50000' }] };
  const saved = await api.put(`/api/salary-structures/${employeeId}`, { headers: CSRF, data: salary });
  expect(saved.ok(), await saved.text()).toBe(true);
  const runs = ((await (await api.get('/api/payroll-runs')).json()) as { data: { id: string; month: string }[] }).data;
  return runs.find((r) => r.month === month)?.id ?? create(api, '/api/payroll-runs', { month });
}

/** One record of each kind with long names, so its page and the lists have something to overflow with. */
async function recordPages(api: APIRequestContext, tag: string, month: string): Promise<Screen[]> {
  const long = `Bismillah Steel and Engineering Works, Tejgaon Industrial Area ${tag}`;
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; allowDecimals: boolean }[] };
  const categoryId = await create(api, '/api/categories', { name: `Screens ${tag}` });
  const productId = await create(api, '/api/products', {
    code: `SCREEN-${tag}`,
    name: `Three phase distribution board, wall mounted, 24 way ${tag}`,
    categoryId,
    unitId: units.data.find((u) => !u.allowDecimals)?.id,
    minStock: '0',
  });
  const supplierId = await create(api, '/api/suppliers', { name: long, isSubcontractor: true });
  const customerId = await create(api, '/api/customers', { name: long, type: 'CORPORATE' });
  const goods = { lineType: 'GOODS', productId, qty: '10' };
  const service = { lineType: 'SERVICE', description: 'Installation, wiring and load testing at site', unitLabel: 'job', qty: '1' };
  const receiptId = await create(api, '/api/stock-receipts', { date: TODAY, supplierId, lines: [{ productId, qty: '50', unitCost: '60000' }] });
  const adjustmentId = await create(api, '/api/stock-adjustments', { date: TODAY, reason: `Shelf count ${tag}`, lines: [{ productId, countedQty: '48' }] });
  const order = await createWithLines(api, '/api/customer-orders', {
    kind: 'DIRECT',
    customerId,
    title: `Substation room wiring and board replacement ${tag}`,
    lines: [
      { ...goods, rate: '100000' },
      { ...service, rate: '250000' },
    ],
  });
  const challanId = await create(api, '/api/challans', { orderId: order.id, date: TODAY, lines: [{ orderLineId: order.lines[0]?.id, qty: '4' }] });
  const invoiceId = await create(api, '/api/eng-invoices', { orderId: order.id, date: TODAY, challanIds: [challanId], serviceLines: [], discount: '0', vatRate: '15' });
  const poId = await create(api, '/api/vendor-orders', { supplierId, orderId: order.id, date: TODAY, lines: [{ ...goods, rate: '60000' }], vatAmount: '0' });
  const billId = await create(api, '/api/bills', { supplierId, date: TODAY, lines: [{ description: 'Crane hire for two days', qty: '1', rate: '80000' }], vatAmount: '0' });
  const paymentId = await create(api, '/api/payments', { direction: 'IN', customerId, date: TODAY, method: 'CASH', amount: '150000', allocations: [] });
  const assetId = await create(api, '/api/assets', { tagNo: `SCREEN-${tag}`, name: `Portable welding machine, 400 A ${tag}`, type: 'OTHER' });
  const runId = await payrollRun(api, await employee(api, `Mohammad Rafiqul Islam Chowdhury ${tag}`), month);
  return [
    { path: `/stock/products/${productId}`, permission: 'stock.manage' },
    { path: `/stock/receipts/${receiptId}`, permission: 'stock.manage' },
    { path: `/stock/adjust/${adjustmentId}`, permission: 'stock.manage' },
    { path: `/suppliers/${supplierId}`, permission: 'parties.manage' },
    { path: `/customers/${customerId}`, permission: 'parties.manage' },
    { path: `/jobs/orders/${order.id}`, permission: 'eng.manage' },
    { path: `/jobs/orders/${order.id}/edit`, permission: 'eng.manage' },
    // The forms for this order: 6 pieces and the service are still open.
    { path: `/jobs/challans/new?orderId=${order.id}`, permission: 'eng.manage' },
    { path: `/jobs/invoices/new?orderId=${order.id}`, permission: 'eng.manage' },
    { path: `/jobs/challans/${challanId}`, permission: 'eng.manage' },
    { path: `/jobs/invoices/${invoiceId}`, permission: 'eng.manage' },
    { path: `/purchasing/orders/${poId}`, permission: 'eng.manage' },
    { path: `/purchasing/orders/${poId}/edit`, permission: 'eng.manage' },
    { path: `/purchasing/bills/${billId}`, permission: 'eng.manage' },
    { path: `/payments/${paymentId}`, permission: 'payments.in' },
    { path: `/assets/${assetId}`, permission: 'assets.manage' },
    { path: `/payroll/${runId}`, permission: 'payroll.manage' },
  ];
}

/** Manager and Employee logins are linked to an employee, so the Me and Team pages have someone to show. */
async function account(api: APIRequestContext, role: Role): Promise<{ phone: string; password: string }> {
  if (role === 'ADMIN') return { phone: ADMIN_LOGIN, password: ADMIN_PASSWORD };
  const name = `Screens ${role} ${RUN}`;
  const phone = `019${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const made = await api.post('/api/users', { headers: CSRF, data: { name, phone, role, employeeId: await employee(api, name) } });
  expect(made.ok(), await made.text()).toBe(true);
  return { phone, password: ((await made.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword };
}

/**
 * Empty when the page fits. Otherwise how wide it is, then what sticks out past the right edge;
 * parts inside a table's own scroll box are left out, as the box is what must fit.
 */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    if (scrollWidth <= clientWidth) return [];
    const wide = [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > clientWidth + 1 && !el.parentElement?.closest('.overflow-x-auto'))
      .slice(0, 5)
      .map((el) => `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> ${el.textContent.slice(0, 40)}`);
    return [`${String(scrollWidth)} px wide in ${String(clientWidth)} px`, ...wide];
  });
}

const RUNS = (['ADMIN', 'MANAGER', 'EMPLOYEE'] as const).flatMap((role) => WIDTHS.map((size) => ({ role, ...size })))
  // Runs go at the same time, and payroll opens a month only once.
  .map((run, i) => ({ ...run, month: `2026-0${String(i + 1)}` }));
for (const { role, name, width, height, month } of RUNS) {
  test(`NFR-10 ${role} at ${name}: every page opens or refuses, and fits`, async ({ page, playwright, baseURL }) => {
    test.setTimeout(240_000);
    const api = await playwright.request.newContext({ baseURL });
    const signedIn = await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } });
    expect(signedIn.ok()).toBe(true);
    const screens: Screen[] = [...Object.values(AREAS), ...SUB_PAGES, ...(await recordPages(api, `${role.slice(0, 1)}${String(width)}-${RUN}`, month))];
    const user = await account(api, role);
    await api.dispose();

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/api/')) errors.push(`${r.status()} ${r.url()}`);
    });

    await login(page, user.phone, user.password);
    if (role !== 'ADMIN') {
      const password = `Screens-${RUN}-pw`;
      await page.getByLabel('Temporary password').fill(user.password);
      await page.getByLabel('New password', { exact: true }).fill(password);
      await page.getByLabel('Repeat new password').fill(password);
      await page.getByRole('button', { name: 'Save password' }).click();
      await expect(page).not.toHaveURL(/change-password/);
    }

    await page.setViewportSize({ width, height });
    for (const screen of screens) {
      const where = `${role} ${screen.path} at ${name}`;
      errors.length = 0;
      await page.goto(screen.path);
      const refused = page.getByText("You don't have access to this page");
      if (!can(role, screen.permission)) {
        await expect.soft(refused, where).toBeVisible();
        continue;
      }
      await expect.soft(page.getByRole('main').getByRole('heading').first(), where).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect.soft(page.locator('main [aria-busy="true"]'), `${where}: still loading`).toHaveCount(0);
      await expect.soft(refused, where).toHaveCount(0);
      expect.soft(errors, `${where}: errors`).toEqual([]);
      expect.soft(await overflow(page), `${where}: wider than the screen`).toEqual([]);
    }
  });
}
