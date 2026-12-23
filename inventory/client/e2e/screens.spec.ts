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
  { path: '/sales/exchanges/new', permission: 'exchanges.create' },
  { path: '/sales/refunds/new', permission: 'refunds.request' },
  { path: '/customers/receipts', permission: 'payments.in' },
  { path: '/customers/receipts/new', permission: 'payments.in' },
  { path: '/purchases/new', permission: 'purchases.write' },
  { path: '/purchases/pending', permission: 'purchases.write' },
  { path: '/purchases/payments', permission: 'payments.out' },
  { path: '/purchases/payments/new', permission: 'payments.out' },
  { path: '/stock/adjust/new', permission: 'stock.adjust' },
  { path: '/stock/supplier-returns/new', permission: 'damage.manage' },
];

/** The business date (Asia/Dhaka), as the server counts "today". */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

async function create(api: APIRequestContext, path: string, data: object): Promise<string> {
  const res = await api.post(path, { headers: { ...CSRF, 'Idempotency-Key': randomUUID() }, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

/** One record of each kind with long names, so its page and the lists have something to overflow with. */
async function recordPages(api: APIRequestContext, tag: string): Promise<Screen[]> {
  const long = `Bismillah Electric and Engineering Traders, Nawabpur ${tag}`;
  const units = (await (await api.get('/api/units')).json()) as { data: { id: string; allowDecimals: boolean }[] };
  const categoryId = await create(api, '/api/categories', { name: `Screens ${tag}` });
  const productId = await create(api, '/api/products', {
    code: `SCREEN-${tag}`,
    name: `Energy saving LED panel light, square, 48 watt ${tag}`,
    categoryId,
    unitId: units.data.find((u) => !u.allowDecimals)?.id,
    buyPrice: '60000',
    shopPrice: '100000',
    wholesalePrice: '90000',
    minStock: '0',
  });
  const supplierId = await create(api, '/api/suppliers', { name: long });
  const customerId = await create(api, '/api/customers', { name: long, type: 'RETAIL' });
  const purchaseId = await create(api, '/api/purchases', {
    supplierId,
    date: TODAY,
    items: [{ productId, qty: '50', unitCost: '60000' }],
    receiveNow: true,
  });
  const saleId = await create(api, '/api/sales', {
    date: TODAY,
    customerId,
    items: [{ productId, qty: '10', unitPrice: '100000' }],
    vatRate: '0',
    payments: [{ method: 'CASH', amount: '250000' }],
  });
  return [
    { path: `/products/${productId}`, permission: 'products.write' },
    { path: `/suppliers/${supplierId}`, permission: 'purchases.write' },
    { path: `/customers/${customerId}`, permission: 'sales.read' },
    { path: `/purchases/${purchaseId}`, permission: 'purchases.read' },
    { path: `/sales/${saleId}`, permission: 'sales.read' },
  ];
}

async function account(api: APIRequestContext, role: Role): Promise<{ phone: string; password: string }> {
  if (role === 'ADMIN') return { phone: ADMIN_LOGIN, password: ADMIN_PASSWORD };
  const phone = `016${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const made = await api.post('/api/users', { headers: CSRF, data: { name: `Screens ${role}`, phone, role } });
  const temp = ((await made.json()) as { data: { temporaryPassword: string } }).data.temporaryPassword;
  return { phone, password: temp };
}

/** The elements that stick out past the right edge, for the failure message. */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    return [...document.querySelectorAll('main *')]
      .filter((el) => el.getBoundingClientRect().right > width + 1)
      .slice(0, 5)
      .map((el) => `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> ${el.textContent.slice(0, 40)}`);
  });
}

for (const role of ['ADMIN', 'MANAGER', 'SHOWROOM_STAFF'] as const) {
  test(`NFR-10 ${role}: every page opens or refuses, and fits 1366 px and 360 px`, async ({ page, playwright, baseURL }) => {
    test.setTimeout(240_000);
    const api = await playwright.request.newContext({ baseURL });
    const signedIn = await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } });
    expect(signedIn.ok()).toBe(true);
    const screens: Screen[] = [...Object.values(AREAS), ...SUB_PAGES, ...(await recordPages(api, `${role.slice(0, 1)}${RUN}`))];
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

    for (const { name, width, height } of WIDTHS) {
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
    }
  });
}
