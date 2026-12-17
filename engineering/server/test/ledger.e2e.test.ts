import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const ref = (type: string, no: string) => ({ type, id: new mongoose.Types.ObjectId(), no });

describe('FR-B7-01 Engineering party ledgers', () => {
  it('a customer ledger brings the balance forward; Admin reads it and downloads the PDF', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const created = await admin.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE' });
    const id = String(created.body.data.id);
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: id, kind: 'OPENING', debit: 100_000, date: '2026-11-30', ref: ref('OPENING', 'OPENING') },
          { partyType: 'CUSTOMER', party: id, kind: 'ENG_INVOICE', debit: 50_000, date: '2026-12-03', ref: ref('ENG_INVOICE', 'INV-2026-000001') },
          { partyType: 'CUSTOMER', party: id, kind: 'PAYMENT_IN', credit: 120_000, date: '2026-12-04', ref: ref('PAYMENT', 'RCV-2026-000001') },
        ],
        s,
      ),
    );

    const res = await admin.get(`/api/customers/${id}/ledger?from=2026-12-01`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ openingBalance: '1000.00', totalDebit: '500.00', totalCredit: '1200.00', closingBalance: '300.00' });
    expect(res.body.data.lines.map((l: { balance: string }) => l.balance)).toEqual(['1500.00', '300.00']);
    expect((await admin.get(`/api/customers/${id}`)).body.data.balance).toBe('300.00');

    const pdf = await admin.get(`/api/customers/${id}/ledger.pdf`).buffer(true).responseType('blob');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const body: unknown = pdf.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');

    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get(`/api/customers/${id}/ledger.pdf`)).status).toBe(403);
  });

  it('a supplier ledger is in the supplier’s sign (bill credit, payment debit)', async () => {
    const { agent } = await loginAs('ADMIN');
    const created = await agent.post('/api/suppliers').set(CSRF).send({ name: 'BRB Cables' });
    const id = String(created.body.data.id);
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'SUPPLIER', party: id, kind: 'BILL', credit: 500_000, date: '2026-12-02', ref: ref('BILL', 'BILL-2026-000001') },
          { partyType: 'SUPPLIER', party: id, kind: 'PAYMENT_OUT', debit: 200_000, date: '2026-12-03', ref: ref('PAYMENT', 'EPV-2026-000001') },
        ],
        s,
      ),
    );
    const res = await agent.get(`/api/suppliers/${id}/ledger`);
    expect(res.body.data).toMatchObject({ openingBalance: '0.00', closingBalance: '3000.00', party: { type: 'SUPPLIER', name: 'BRB Cables' } });
    expect((await agent.get(`/api/suppliers/${new mongoose.Types.ObjectId().toString()}/ledger`)).status).toBe(404);
  });

  it('SC-3 reversing a document undoes its entries and the cached balance matches Σ ledger', async () => {
    const { agent } = await loginAs('ADMIN');
    const created = await agent.post('/api/customers').set(CSRF).send({ name: 'Summit Power', type: 'CORPORATE' });
    const id = String(created.body.data.id);
    const inv = ref('ENG_INVOICE', 'INV-2026-000002');
    await withTx((s) => ledger.post([{ partyType: 'CUSTOMER', party: id, kind: 'ENG_INVOICE', debit: 70_000, date: '2026-12-05', ref: inv }], s));
    await withTx((s) => ledger.reverse(inv, { date: '2026-12-06' }, s));
    const cached = (await Customer.findById(id).lean())?.balance;
    expect(cached).toBe(0);
    expect(await ledger.balanceFromLedger('CUSTOMER', id)).toBe(0);
    const lines = (await agent.get(`/api/customers/${id}/ledger`)).body.data.lines as { kind: string }[];
    expect(lines.map((l) => l.kind)).toEqual(['ENG_INVOICE', 'VOID_REVERSAL']);
  });
});
