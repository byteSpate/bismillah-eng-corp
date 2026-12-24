import { expect, test, type Locator } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, choose, login, requireAdmin, showroomUser } from './helpers';

/**
 * M1 customers and suppliers smoke (FR-A4-01, FR-A3-01, FR-A2-02): Admin adds a distributor with an
 * opening due and finds them; Admin adds a supplier; Showroom staff quick-add a customer and only
 * read suppliers.
 */
test.beforeAll(requireAdmin);

const phone = (prefix: string) => `${prefix}${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

test('FR-A4-01 Admin adds a distributor with an opening due and finds them', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Distributor ${RUN}`);
  await choose(page, 'Type', 'Distributor');
  const mobile = phone('015');
  await dialog.getByLabel('Mobile number (optional)').fill(mobile);
  await dialog.getByLabel('Credit limit (optional)').fill('50000');
  await dialog.getByLabel('Opening due').fill('1250.50');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Customer added')).toBeVisible();

  await page.getByPlaceholder('Search name, phone or code').fill(mobile);
  const row = page.getByRole('row', { name: new RegExp(`Distributor ${RUN}`) });
  await expect(row).toBeVisible();
  await expect(row.getByText('Distributor', { exact: true })).toBeVisible();
  await expect(row.getByText(/CUS-\d{6}/)).toBeVisible();
});

test('FR-A3-01 Admin adds a supplier with an opening payable', async ({ page }) => {
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);
  await page.getByRole('link', { name: 'Suppliers', exact: true }).click();
  await page.getByRole('button', { name: 'Add supplier' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(`Supplier ${RUN}`);
  await dialog.getByLabel('Opening payable').fill('20000');
  await dialog.getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByText('Supplier added')).toBeVisible();
  await page.getByPlaceholder('Search name, phone or code').fill(`Supplier ${RUN}`);
  await expect(page.getByText(`Supplier ${RUN}`, { exact: true })).toBeVisible();
});

test('Showroom staff quick-add a customer and only read suppliers', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const staff = await showroomUser(api);
  await api.dispose();

  await login(page, staff.phone, staff.password);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Credit limit (optional)')).toHaveCount(0);
  await expect(dialog.getByLabel('Opening due')).toHaveCount(0);
  await dialog.getByLabel('Name', { exact: true }).fill(`Walk-in ${RUN}`);
  await dialog.getByLabel('Mobile number', { exact: true }).fill(phone('016'));
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Customer added')).toBeVisible();
  await expect(page.getByRole('button', { name: `Actions for Walk-in ${RUN}` })).toHaveCount(0);

  // Not in the staff nav (app-flow §3), but the list is readable (trd: S read list).
  await expect(page.getByRole('link', { name: 'Suppliers' })).toHaveCount(0);
  await page.goto('/suppliers');
  await expect(page.getByRole('heading', { name: 'Suppliers' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add supplier' })).toHaveCount(0);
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
