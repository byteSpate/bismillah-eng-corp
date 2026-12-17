import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, RUN, login, requireAdmin } from './helpers';

/**
 * M4 assets (FR-B3-01, FR-B3-02, FR-B3-04): add an employee, add an asset, give it to them, take it
 * back into repair, and read the holder history.
 */
test.beforeAll(requireAdmin);

test('FR-B3-01 FR-B3-02 FR-B3-04 Admin adds an asset, gives it to an employee and takes it back', async ({ page }) => {
  const person = `Rafiq ${RUN}`;
  const tag = `E2E-${RUN}`.slice(0, 30).toUpperCase();
  const phone = `017${RUN.replace(/\D/g, '').padStart(8, '0').slice(-8)}`;
  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);

  await page.goto('/hr/employees');
  await page.getByRole('button', { name: 'Add employee' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(person);
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByLabel('Designation').fill('Technician');
  await page.getByRole('button', { name: 'Add employee' }).last().click();
  await expect(page.getByText('Employee added')).toBeVisible();

  await page.goto('/assets');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await page.getByLabel('Tag number').fill(tag);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Hammer drill');
  await page.getByRole('button', { name: 'Add asset' }).last().click();
  await expect(page.getByText('Asset added')).toBeVisible();

  await page.getByPlaceholder('Search tag, name or serial').fill(tag);
  await page.getByRole('link', { name: tag }).click();
  await expect(page.getByRole('heading', { name: 'Hammer drill' })).toBeVisible();
  await expect(page.getByText('Nobody yet')).toBeVisible();

  await page.getByRole('button', { name: 'Give to someone' }).click();
  await page.getByRole('textbox', { name: 'Employee', exact: true }).fill(person);
  await page.getByRole('button', { name: new RegExp(person) }).click();
  await page.getByRole('button', { name: 'Give asset' }).click();
  await expect(page.getByRole('cell', { name: 'Now' })).toBeVisible();

  await page.getByRole('button', { name: 'Take back' }).click();
  await page.getByLabel('Goes to').click();
  await page.getByRole('option', { name: 'In repair' }).click();
  await page.getByRole('button', { name: 'Take back' }).last().click();
  await expect(page.getByText(`${tag} returned`)).toBeVisible();
  await expect(page.getByRole('cell', { name: new RegExp(person) })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Now' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Give to someone' })).toHaveCount(0);
});
