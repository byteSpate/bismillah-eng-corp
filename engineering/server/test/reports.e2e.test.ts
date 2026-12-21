import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { costValue } from '@shared/calc';
import {
  ENG_REPORTS,
  challanCostReportSchema,
  expensesReportSchema,
  partyDuesReportSchema,
  profitLossReportSchema,
  stockReportSchema,
} from '@shared/schemas/reports';
import { fromPaisa } from '@shared/units';
import { Product } from '../src/modules/products/product.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * Engineering reports (FR-B7-03, FR-B8-05; owner 2026-12-21): receivables and payables as period
 * movement from the ledger, expenses, the stock cost of challans, stock from its history at today's
 * average cost, and profit and loss = invoices without VAT − challan goods − bill lines that didn't
 * go into stock − expenses.
 */
useTestDb();

let keySeq = 0;
const key = () => `rep-${String(++keySeq).padStart(5, '0')}`;
async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;
const JAN = 'from=2026-01-02&to=2026-01-31';

/** GETs a file and returns its bytes. */
async function download(agent: TestAgent, path: string) {
  const res = await agent
    .get(path)
    .buffer(true)
    .parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        done(null, Buffer.concat(chunks));
      });
    });
  const body: unknown = res.body;
  if (!Buffer.isBuffer(body)) throw new Error(`${path}: no file`);
  return { res, file: body };
}

/** Reads a downloaded .xlsx (ExcelJS wants an ArrayBuffer). */
async function workbookOf(file: Buffer): Promise<ExcelJS.Workbook> {
  const copy = new ArrayBuffer(file.byteLength);
  new Uint8Array(copy).set(file);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(copy);
  return wb;
}

/**
 * January 2026, after an opening on 1 January (Akij owes 2,000; we owe Switch Depot 3,000; 10
 * switches at 100):
 * - 6 Jan: a challan of 2 switches to Akij (not invoiced) and 2 to BSRM, each at cost 200.
 * - 7 Jan: BSRM invoiced 600 + 10% VAT = 660. 10 Jan: BSRM pays 400.
 * - 3 Jan: a PO to Switch Depot for 5 switches at 120 (stock), crane hire 1,000 (service) and
 *   10 cft sand at 60 (goods with no product). 9 Jan: billed in full (2,200) and the switches
 *   received. 12 Jan: we pay 500.
 * - Expenses: fuel 300 (15 Jan), rent 1,000 (20 Jan), fuel 50 voided, and rent 999 in February.
 */
async function january(admin: TestAgent) {
  const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await admin
    .post('/api/units')
    .set(CSRF)
    .send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const sw = idOf(
    await admin.post('/api/products').set(CSRF).send({
      categoryId: category.body.data.id,
      unitId: piece.body.data.id,
      minStock: '0',
      code: 'SW-1',
      name: 'Switch',
    }),
  );
  const akij = idOf(
    await admin
      .post('/api/customers')
      .set(CSRF)
      .send({ name: 'Akij Steel Ltd', type: 'CORPORATE', openingDue: '2000' }),
  );
  const bsrm = idOf(await admin.post('/api/customers').set(CSRF).send({ name: 'BSRM', type: 'CORPORATE' }));
  const depot = idOf(
    await admin.post('/api/suppliers').set(CSRF).send({ name: 'Switch Depot', openingPayable: '3000' }),
  );
  await admin.put('/api/opening').set(CSRF).send({ asOfDate: '2026-01-01' });
  await admin
    .put('/api/opening/stock-lines')
    .set(CSRF)
    .send({ lines: [{ productId: sw, qty: '10', unitCost: '100' }] });
  expect((await admin.post('/api/opening/lock').set(CSRF)).status).toBe(200);

  const order = async (customerId: string, poNo: string) => {
    const res = await post(admin, '/api/customer-orders', {
      kind: 'PO',
      customerPoNo: poNo,
      poDate: '2026-01-05',
      customerId,
      title: `Job ${poNo}`,
      lines: [{ lineType: 'GOODS', productId: sw, qty: '4', rate: '300' }],
    });
    return { id: idOf(res), line: String(res.body.data.lines[0].id) };
  };
  const a1 = await order(akij, 'AK-1');
  await post(admin, '/api/challans', {
    orderId: a1.id,
    date: '2026-01-06',
    lines: [{ orderLineId: a1.line, qty: '2' }],
  });
  const b1 = await order(bsrm, 'BS-1');
  const ch = idOf(
    await post(admin, '/api/challans', {
      orderId: b1.id,
      date: '2026-01-06',
      lines: [{ orderLineId: b1.line, qty: '2' }],
    }),
  );
  const invoice = idOf(
    await post(admin, '/api/eng-invoices', {
      orderId: b1.id,
      date: '2026-01-07',
      challanIds: [ch],
      serviceLines: [],
      discount: '0',
      vatRate: '10',
    }),
  );
  await post(admin, '/api/payments', {
    direction: 'IN',
    customerId: bsrm,
    date: '2026-01-10',
    method: 'CASH',
    amount: '400',
    allocations: [{ docType: 'ENG_INVOICE', docId: invoice, amount: '400' }],
  });

  const po = await post(admin, '/api/vendor-orders', {
    supplierId: depot,
    date: '2026-01-03',
    lines: [
      { lineType: 'GOODS', productId: sw, qty: '5', rate: '120' },
      { lineType: 'SERVICE', description: 'Crane hire', unitLabel: 'job', qty: '1', rate: '1000' },
      { lineType: 'GOODS', description: 'Sand', unitLabel: 'cft', qty: '10', rate: '60' },
    ],
  });
  const poId = idOf(po);
  const poLine = (i: number) => String(po.body.data.lines[i].id);
  expect((await admin.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({})).status).toBe(200);
  const bill = idOf(
    await post(admin, '/api/bills', {
      supplierId: depot,
      vendorOrderId: poId,
      date: '2026-01-09',
      lines: [
        { vendorOrderLineId: poLine(0), description: 'Switch', qty: '5', rate: '120' },
        { vendorOrderLineId: poLine(1), description: 'Crane hire', qty: '1', rate: '1000' },
        { vendorOrderLineId: poLine(2), description: 'Sand', qty: '10', rate: '60' },
      ],
    }),
  );
  await post(admin, '/api/stock-receipts', {
    date: '2026-01-09',
    vendorOrderId: poId,
    lines: [{ productId: sw, qty: '5', unitCost: '120' }],
  });
  await post(admin, '/api/payments', {
    direction: 'OUT',
    supplierId: depot,
    date: '2026-01-12',
    method: 'BANK',
    amount: '500',
    allocations: [{ docType: 'BILL', docId: bill, amount: '500' }],
  });

  const fuel = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Fuel' }));
  const rent = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Rent' }));
  const spend = (categoryId: string, date: string, amount: string) =>
    post(admin, '/api/expenses', { categoryId, date, amount, method: 'CASH' });
  await spend(fuel, '2026-01-15', '300');
  await spend(rent, '2026-01-20', '1000');
  const wrong = idOf(await spend(fuel, '2026-01-21', '50'));
  const voided = await admin.post(`/api/expenses/${wrong}/void`).set(CSRF).send({ reason: 'Entered twice' });
  expect(voided.status).toBe(200);
  await spend(rent, '2026-02-02', '999');
  return { sw };
}

describe('M6 Engineering reports', () => {
  it('FR-B7-03 FR-B8-05 only Admin reads or exports a report; the range is checked', async () => {
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      for (const name of ENG_REPORTS) {
        expect((await agent.get(`/api/reports/${name}?${JAN}`)).status, `${role} ${name}`).toBe(403);
        const file = await agent.get(`/api/reports/${name}/export?${JAN}&format=pdf`);
        expect(file.status, `${role} ${name} export`).toBe(403);
      }
    }
    const { agent: admin } = await loginAs('ADMIN');
    expect((await admin.get(`/api/reports/sales?${JAN}`)).status).toBe(400);
    expect((await admin.get('/api/reports/stock?from=2026-01-02')).status).toBe(400);
    const backwards = await admin.get('/api/reports/stock?from=2026-02-01&to=2026-01-01');
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.details[0].path).toBe('to');
    for (const name of ENG_REPORTS) {
      expect((await admin.get(`/api/reports/${name}?${JAN}`)).status, name).toBe(200);
    }
  });

  it('FR-B7-03 receivables and payables: opening, charged, paid and closing per party', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await january(admin);
    const rec = partyDuesReportSchema.parse((await admin.get(`/api/reports/receivables?${JAN}`)).body.data);
    expect(
      rec.rows.map(({ name, opening, charged, paid, closing }) => ({
        name,
        opening,
        charged,
        paid,
        closing,
      })),
    ).toEqual([
      { name: 'Akij Steel Ltd', opening: '2000.00', charged: '0.00', paid: '0.00', closing: '2000.00' },
      { name: 'BSRM', opening: '0.00', charged: '660.00', paid: '400.00', closing: '260.00' },
    ]);
    expect(rec.totals).toEqual({ opening: '2000.00', charged: '660.00', paid: '400.00', closing: '2260.00' });

    // A range that starts on the opening date counts the opening entry as charged in it
    const withOpening = partyDuesReportSchema.parse(
      (await admin.get('/api/reports/receivables?from=2026-01-01&to=2026-01-07')).body.data,
    );
    expect(withOpening.totals).toEqual({
      opening: '0.00',
      charged: '2660.00',
      paid: '0.00',
      closing: '2660.00',
    });

    const pay = partyDuesReportSchema.parse((await admin.get(`/api/reports/payables?${JAN}`)).body.data);
    expect(pay.rows).toHaveLength(1);
    expect(pay.rows[0]).toMatchObject({
      name: 'Switch Depot',
      opening: '3000.00',
      charged: '2200.00',
      paid: '500.00',
      closing: '4700.00',
    });
  });

  it('FR-B7-03 FR-B8-05 expenses, challan cost, stock and profit and loss', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { sw } = await january(admin);

    const exp = expensesReportSchema.parse((await admin.get(`/api/reports/expenses?${JAN}`)).body.data);
    expect(exp.byCategory.map(({ name, count, amount }) => ({ name, count, amount }))).toEqual([
      { name: 'Rent', count: 1, amount: '1000.00' },
      { name: 'Fuel', count: 1, amount: '300.00' },
    ]);
    expect(exp.rows.map((r) => [r.date, r.category, r.method, r.amount])).toEqual([
      ['2026-01-15', 'Fuel', 'Cash', '300.00'],
      ['2026-01-20', 'Rent', 'Cash', '1000.00'],
    ]);
    expect(exp.total).toBe('1300.00');

    const cost = challanCostReportSchema.parse(
      (await admin.get(`/api/reports/challan-cost?${JAN}`)).body.data,
    );
    expect(cost.rows.map((r) => [r.customer.name, r.invoiceNo, r.cost])).toEqual([
      ['Akij Steel Ltd', null, '200.00'],
      ['BSRM', 'INV-2026-000001', '200.00'],
    ]);
    expect(cost.total).toBe('400.00');

    const stock = stockReportSchema.parse((await admin.get(`/api/reports/stock?${JAN}`)).body.data);
    const product = await Product.findById(sw).lean();
    expect(product?.stockQty).toBe(11_000);
    expect(stock.rows).toHaveLength(1);
    expect(stock.rows[0]).toMatchObject({
      code: 'SW-1',
      unit: 'pc',
      opening: '10.000',
      in: '5.000',
      out: '4.000',
      closing: '11.000',
    });
    expect(stock.totalValue).toBe(fromPaisa(costValue(11_000, product?.avgCost ?? 0)));
    // The opening stock is dated 1 January, so it comes in on that day
    const early = stockReportSchema.parse(
      (await admin.get('/api/reports/stock?from=2026-01-01&to=2026-01-02')).body.data,
    );
    expect(early.rows[0]).toMatchObject({ opening: '0.000', in: '10.000', out: '0.000', closing: '10.000' });

    const pl = profitLossReportSchema.parse((await admin.get(`/api/reports/profit-loss?${JAN}`)).body.data);
    expect(pl).toMatchObject({
      revenue: { invoices: 1, amount: '600.00' },
      challanCost: { challans: 2, amount: '400.00' },
      billCost: { lines: 2, amount: '1600.00' },
      grossProfit: '-1400.00',
      expensesTotal: '1300.00',
      netProfit: '-2700.00',
    });
    expect(pl.expenses.map((e) => [e.name, e.amount])).toEqual([
      ['Rent', '1000.00'],
      ['Fuel', '300.00'],
    ]);
    const feb = profitLossReportSchema.parse(
      (await admin.get('/api/reports/profit-loss?from=2026-02-01&to=2026-02-28')).body.data,
    );
    expect(feb).toMatchObject({ revenue: { amount: '0.00' }, expensesTotal: '999.00', netProfit: '-999.00' });
  });

  it('FR-B7-03 FR-B8-05 every report exports to Excel and PDF', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await january(admin);
    for (const name of ENG_REPORTS) {
      const pdf = await download(admin, `/api/reports/${name}/export?${JAN}&format=pdf`);
      expect(pdf.res.status, name).toBe(200);
      expect(pdf.res.headers['content-type']).toBe('application/pdf');
      expect(pdf.file.subarray(0, 4).toString()).toBe('%PDF');

      const xlsx = await download(admin, `/api/reports/${name}/export?${JAN}&format=xlsx`);
      expect(xlsx.res.status, name).toBe(200);
      expect(xlsx.res.headers['content-disposition']).toContain(`${name}-2026-01-02-to-2026-01-31.xlsx`);
      const wb = await workbookOf(xlsx.file);
      expect(wb.worksheets.length, name).toBeGreaterThan(0);
    }

    const pl = await download(admin, `/api/reports/profit-loss/export?${JAN}&format=xlsx`);
    const wb = await workbookOf(pl.file);
    const sheet = wb.getWorksheet('Profit and loss');
    const last = sheet?.getRow(sheet.rowCount);
    expect(last?.getCell(1).value).toBe('Net profit');
    expect(last?.getCell(2).value).toBe(-2700);
  });
});
