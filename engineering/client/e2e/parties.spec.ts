import { expect, test, type Locator } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, managerUser, requireAdmin } from './helpers';

/**
 * M4 Engineering customers and suppliers smoke (FR-B7-01, FR-B8-02 dues): Admin adds a corporate
 * customer with an opening due and opens their ledger; Admin adds a subcontractor and filters by kind;
 * Manager has no access. The opening due field shows only while the opening balance is a draft.
 */
test.beforeAll(requireAdmin);

const phone = (prefix: string) => `${prefix}${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

test('FR-B7-01 Admin adds a corporate customer with an opening due and opens their ledger', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Company ${RUN}`);
  await choose(page, 'Type', 'Individual');
  await choose(page, 'Type', 'Corporate');
  const mobile = phone('015');
  await dialog.getByLabel('Mobile number (optional)').fill(mobile);
  await expect(dialog.getByLabel('Credit limit (optional)')).toHaveCount(0);
  const due = dialog.getByLabel('Opening due');
  if ((await due.count()) > 0) await due.fill('1250.50');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Customer added')).toBeVisible();

  await page.getByPlaceholder('Search name, phone or code').fill(mobile);
  const row = page.getByRole('row', { name: new RegExp(`Company ${RUN}`) });
  await expect(row.getByText('Corporate', { exact: true })).toBeVisible();
  await expect(row.getByText(/ECUS-\d{6}/)).toBeVisible();

  await row.getByRole('link', { name: `Company ${RUN}` }).click();
  await expect(page).toHaveURL(/\/customers\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { name: `Company ${RUN}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ledger' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download statement' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Customers', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('FR-B7-01 Admin adds a subcontractor and filters suppliers by kind', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Suppliers', exact: true }).click();
  await page.getByRole('button', { name: 'Add supplier' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Works ${RUN}`);
  await dialog.getByRole('checkbox', { name: /Subcontractor/ }).click();
  const payable = dialog.getByLabel('Opening payable');
  if ((await payable.count()) > 0) await payable.fill('20000');
  await dialog.getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByText('Supplier added')).toBeVisible();

  await page.getByPlaceholder('Search name, phone or code').fill(`Works ${RUN}`);
  const row = page.getByRole('row', { name: new RegExp(`Works ${RUN}`) });
  await expect(row.getByText('Subcontractor', { exact: true })).toBeVisible();
  await expect(row.getByText(/ESUP-\d{6}/)).toBeVisible();
  await choose(page, 'Filter by kind', 'Suppliers');
  await expect(page.getByText(`Works ${RUN}`, { exact: true })).toHaveCount(0);
  await choose(page, 'Filter by kind', 'Subcontractors');
  await expect(page.getByText(`Works ${RUN}`, { exact: true })).toBeVisible();
});

test('parties are Admin only: Manager sees no link and no page', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const manager = await managerUser(api);
  await api.dispose();

  await login(page, manager.phone, manager.password);
  await expect(page.getByRole('link', { name: 'Customers', exact: true })).toHaveCount(0);
  await page.goto('/suppliers');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});

test('Opening a customer right after typing in the search does not carry the search along', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  const name = `Quick ${RUN}`;
  const made = await page.request.post('/api/customers', { headers: CSRF, data: { name, type: 'CORPORATE' } });
  expect(made.ok()).toBe(true);
  await page.goto('/customers');
  const link = page.getByRole('link', { name });
  await expect(link).toBeVisible();
  // A slow connection: the list stays up while the next page's code downloads.
  await page.route('**/assets/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  // Both in one go, inside the search box's 300 ms pause.
  await page.getByPlaceholder('Search name, phone or code').fill(name);
  await link.click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

for (const { name, width, height } of [
  { name: 'desktop', width: 1366, height: 768 },
  { name: 'phone', width: 375, height: 812 },
]) {
  test(`Messages block no button on a ${name}: Add supplier works right after saving two`, async ({ page }) => {
    await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
    await page.setViewportSize({ width, height });
    await page.goto('/suppliers');
    // Hidden from roles while a dialog is open, but still measured then.
    const add = page.locator('main').getByRole('button', { name: 'Add supplier', includeHidden: true });
    const dialog = page.getByRole('dialog');
    const save = dialog.getByRole('button', { name: 'Add supplier' });
    const messages = page.locator('[data-sonner-toast]').filter({ hasText: 'Supplier added' });
    for (const nth of [1, 2]) {
      await add.click();
      await dialog.getByLabel('Name', { exact: true }).fill(`Message ${name} ${nth} ${RUN}`);
      await save.click();
      await expect(messages).toHaveCount(nth);
    }

    // The pointer resting on the messages spreads them out and keeps them open. Phones have no pointer.
    if (name === 'desktop') {
      await messages.first().hover();
      await expect(messages.first()).toHaveAttribute('data-expanded', 'true');
    }
    // The timeouts are shorter than a message stays up: waiting for it to go is a failure.
    await add.click({ timeout: 2_000 });
    await expect(save).toBeVisible();
    await expect(messages).toHaveCount(2);
    const boxes = await settledBoxes(messages);
    const [saveBox, addBox] = [...(await settledBoxes(save)), ...(await settledBoxes(add))];
    expect(boxes.filter((b) => overlap(b, saveBox) || overlap(b, addBox))).toEqual([]);
    // An error in a dialog has to be read: messages lie above the dialog and its overlay.
    if (name === 'desktop') await messages.first().hover({ timeout: 2_000 });

    // On a phone the messages lie over the menu button, so a tap goes through them.
    if (name === 'phone') {
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
      await page.getByRole('button', { name: 'Open menu' }).click({ timeout: 2_000 });
      await expect(dialog.getByRole('link', { name: 'Customers', exact: true })).toBeVisible();
      await expect(messages.first()).toBeVisible();
    }
  });
}

type Box = { left: number; right: number; top: number; bottom: number };

/** Where the elements are once their slide or fade has ended. Read together: a message is gone after 4 s. */
function settledBoxes(els: Locator): Promise<Box[]> {
  return els.evaluateAll(async (nodes) => {
    await Promise.allSettled(nodes.flatMap((node) => node.getAnimations().map((a) => a.finished)));
    return nodes.map((node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return { left, right, top, bottom };
    });
  });
}

function overlap(a: Box, b?: Box): boolean {
  if (!b) throw new Error('The button is not on the page');
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
