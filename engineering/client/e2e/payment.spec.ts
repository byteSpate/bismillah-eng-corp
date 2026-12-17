import { expect, test } from '@playwright/test';
import { ADMIN_LOGIN, ADMIN_PASSWORD, CSRF, RUN, login, requireAdmin } from './helpers';

/**
 * M4 payments (FR-B1-06, FR-B2-03, FR-B7-02): receive money against an invoice from its page, see the
 * job turn Paid, and pay a supplier's bill in part, leaving the rest due; both print.
 */
test.beforeAll(requireAdmin);

test('FR-B1-06 FR-B2-03 FR-B7-02 Admin receives an invoice payment and pays a supplier bill', async ({ page, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/login', { headers: CSRF, data: { login: ADMIN_LOGIN, password: ADMIN_PASSWORD } })).ok()).toBe(true);
  const json = async (r: Awaited<ReturnType<typeof api.post>>) => ((await r.json()) as { data: { id: string; lines: { id: string }[] } }).data;
  const customer = await json(await api.post('/api/customers', { headers: CSRF, data: { name: `Paying customer ${RUN}`, type: 'CORPORATE' } }));
  const supplier = await json(await api.post('/api/suppliers', { headers: CSRF, data: { name: `Crane hire ${RUN}`, isSubcontractor: true } }));
  const job = await json(
    await api.post('/api/customer-orders', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-pay-job-${RUN}` },
      data: { kind: 'DIRECT', customerId: customer.id, title: `Roof repair ${RUN}`, lines: [{ lineType: 'SERVICE', description: 'Roof work', unitLabel: 'job', qty: '1', rate: '20000' }] },
    }),
  );
  const line = job.lines[0]?.id ?? '';
  const invoice = await json(
    await api.post('/api/eng-invoices', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-pay-inv-${RUN}` },
      data: { orderId: job.id, date: '2026-12-10', challanIds: [], serviceLines: [{ orderLineId: line, description: 'Roof work', unitLabel: 'job', qty: '1', rate: '20000' }], discount: '0', vatRate: '0' },
    }),
  );
  const bill = await json(
    await api.post('/api/bills', {
      headers: { ...CSRF, 'Idempotency-Key': `e2e-pay-bill-${RUN}` },
      data: { supplierId: supplier.id, date: '2026-12-10', lines: [{ description: 'Crane hire', qty: '1', rate: '8000' }], vatAmount: '0' },
    }),
  );
  await api.dispose();

  await login(page, ADMIN_LOGIN, ADMIN_PASSWORD);

  // Money in, from the invoice page: its due is filled in
  await page.goto(`/jobs/invoices/${invoice.id}`);
  await page.getByRole('link', { name: 'Receive payment' }).click();
  await expect(page.getByRole('heading', { name: 'Receive money' })).toBeVisible();
  await expect(page.getByText(`Paying customer ${RUN}`)).toBeVisible();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('20000.00');
  await page.getByLabel('Payment method').click();
  await page.getByRole('option', { name: 'Bank' }).click();
  await page.getByLabel('Reference').fill(`TRX-${RUN}`);
  await page.getByRole('button', { name: 'Save receipt' }).click();

  const receiptHeading = page.getByRole('heading', { name: /^EMR-\d{4}-\d{6}$/ });
  await expect(receiptHeading).toBeVisible();
  const receiptNo = (await receiptHeading.textContent()) ?? '';
  await expect(page.getByText('Money receipt', { exact: true })).toBeVisible();
  const receiptPdf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print' }).click();
  expect((await receiptPdf).suggestedFilename()).toBe(`${receiptNo}.pdf`);

  await page.goto(`/jobs/orders/${job.id}`);
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();

  // Money out, from the bill page: pay part of it
  await page.goto(`/purchasing/bills/${bill.id}`);
  await page.getByRole('link', { name: 'Pay', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pay supplier' })).toBeVisible();
  await page.getByLabel('Amount', { exact: true }).fill('5000');
  await page.getByRole('button', { name: 'Fill oldest first' }).click();
  await expect(page.getByLabel(/^Pay now: BILL-/)).toHaveValue('5000.00');
  await page.getByRole('button', { name: 'Save payment' }).click();

  const voucherHeading = page.getByRole('heading', { name: /^EPV-\d{4}-\d{6}$/ });
  await expect(voucherHeading).toBeVisible();
  const voucherNo = (await voucherHeading.textContent()) ?? '';
  await page.goto(`/purchasing/bills/${bill.id}`);
  await expect(page.getByText('Partial', { exact: true }).first()).toBeVisible();

  // Both show in the payments list, by direction
  await page.goto('/payments');
  await expect(page.getByRole('link', { name: receiptNo })).toBeVisible();
  await page.goto('/payments?direction=OUT');
  await expect(page.getByRole('link', { name: voucherNo })).toBeVisible();
});
