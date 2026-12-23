import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin, showroomUser } from './helpers';

/** The top bar's bell (app-flow.md §3): Admin hears of a refund request, the staff who asked hears the answer. */
test.beforeAll(requireAdmin);

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

async function post<T>(api: APIRequestContext, path: string, data: object): Promise<T> {
  const res = await api.post(path, { headers: { ...CSRF, 'Idempotency-Key': randomUUID() }, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: T }).data;
}

interface Asked {
  exchangeNo: string;
  refund: { id: string };
}

/** Two of a product sold for cash to a named customer. Returns how to take one back as a refund request. */
async function soldTwo(admin: APIRequestContext): Promise<(staff: APIRequestContext) => Promise<Asked>> {
  const units = (await (await admin.get('/api/units')).json()) as { data: { id: string; allowDecimals: boolean }[] };
  const { id: categoryId } = await post<{ id: string }>(admin, '/api/categories', { name: `Bell ${RUN}` });
  const { id: productId } = await post<{ id: string }>(admin, '/api/products', {
    code: `BELL-${RUN}`,
    name: `Bell lamp ${RUN}`,
    categoryId,
    unitId: units.data.find((u) => !u.allowDecimals)?.id,
    buyPrice: '60',
    shopPrice: '100',
    wholesalePrice: '100',
    minStock: '0',
  });
  const { id: supplierId } = await post<{ id: string }>(admin, '/api/suppliers', { name: `Bell supplier ${RUN}` });
  await post(admin, '/api/purchases', { supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true });
  const { id: customerId } = await post<{ id: string }>(admin, '/api/customers', { name: `Bell customer ${RUN}`, type: 'RETAIL' });
  const sale = await post<{ id: string; saleNo: string }>(admin, '/api/sales', {
    date: TODAY,
    customerId,
    items: [{ productId, qty: '2', unitPrice: '100' }],
    vatRate: '0',
    payments: [{ method: 'CASH', amount: '200' }],
  });
  return async (staff) => {
    const found = (await (await staff.get(`/api/exchanges/returnable?q=${sale.saleNo}`)).json()) as {
      data: { lines: { saleItemId: string }[] }[];
    };
    return post<Asked>(staff, '/api/exchanges', {
      saleId: sale.id,
      date: TODAY,
      returnLines: [{ saleItemId: found.data[0]?.lines[0]?.saleItemId, qty: '1', condition: 'GOOD' }],
      settlement: 'REFUND_REQUESTED',
      reason: 'Wrong colour',
    });
  };
}

test('FR-A5-04 The bell tells Admin about a refund request and the staff member about each decision', async ({ page, browser, playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL });
  await post(admin, '/api/auth/login', { login: ADMIN_LOGIN, password: ADMIN_PASSWORD });
  const takeOneBack = await soldTwo(admin);
  const maker = await playwright.request.newContext({ baseURL });
  await post(maker, '/api/auth/login', { login: ADMIN_LOGIN, password: ADMIN_PASSWORD });
  const staff = await showroomUser(maker); // `maker` is now signed in as the new staff member
  const first = await takeOneBack(maker);

  // Admin: other specs may notify the same Admin, so look for this request, not for a count.
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Notifications, \d+ unread$/ }).click();
  const request = page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: new RegExp(`${first.exchangeNo}\\b`) });
  await expect(request).toContainText(`Unread: Refund requested: ৳ 100.00, ${first.exchangeNo}`);
  await expect(request).toContainText('Wrong colour');
  await request.click();
  await expect(page).toHaveURL(new RegExp(`/sales/refunds/${first.refund.id}$`));
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(request).toBeVisible();
  await expect(request).not.toContainText('Unread');

  // Staff, on a phone, with the refund already open. The clock is ours, so a minute passes at once.
  const phone = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } });
  const staffPage = await phone.newPage();
  await staffPage.clock.install();
  await login(staffPage, staff.phone, staff.password);
  await staffPage.goto(`/sales/refunds/${first.refund.id}`);
  await expect(staffPage.getByText('Requested', { exact: true })).toBeVisible();
  const bell = staffPage.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications');

  await post(admin, `/api/refunds/${first.refund.id}/reject`, { note: 'Keep it as credit.' });
  await staffPage.clock.fastForward(60_000);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await bell.click();
  const list = staffPage.getByRole('dialog', { name: 'Notifications' });
  const box = await list.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  await list.getByRole('link', { name: /Refund rejected/ }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  // The page was already open on this refund: following the link still brings its new status.
  await expect(staffPage.getByText('Rejected', { exact: true })).toBeVisible();

  const second = await takeOneBack(maker);
  await post(admin, `/api/refunds/${second.refund.id}/approve`, { method: 'CASH' });
  await staffPage.clock.fastForward(60_000);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await bell.click();
  await expect(list.getByRole('link')).toHaveText([/^Unread: Refund approved/, /^Refund rejected/]);
  await list.getByRole('button', { name: 'Mark all read' }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  await expect(list.getByText('Unread:')).toHaveCount(0);

  await Promise.all([phone.close(), admin.dispose(), maker.dispose()]);
});
