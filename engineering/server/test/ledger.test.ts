import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import type { DocRef } from '../src/lib/doc-ref';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { useTestDb } from './helpers';

useTestDb();

const DAY = '2026-12-10';
const ref = (type: string, no: string): DocRef => ({ type, id: new mongoose.Types.ObjectId(), no });

describe('FR-B7-01 LedgerService (schema.md §3, §12 rule 10)', () => {
  const customer = async () => (await Customer.create({ code: 'ECUS-000001', name: 'Akij', nameLower: 'akij', type: 'CORPORATE' }))._id;
  const supplier = async () => (await Supplier.create({ code: 'ESUP-000001', name: 'BRB', nameLower: 'brb' }))._id;

  it('SC-3 posting keeps the cached balance equal to Σ ledger, in each party’s own sign', async () => {
    const c = await customer();
    const sup = await supplier();
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: c, kind: 'ENG_INVOICE', debit: 150_000, date: '2026-12-01', ref: ref('ENG_INVOICE', 'SAL-1') },
          { partyType: 'CUSTOMER', party: c, kind: 'PAYMENT_IN', credit: 50_000, date: '2026-12-02', ref: ref('PAYMENT', 'PAY-1') },
          { partyType: 'SUPPLIER', party: sup, kind: 'BILL', credit: 300_000, date: '2026-12-01', ref: ref('BILL', 'BILL-1') },
          { partyType: 'SUPPLIER', party: sup, kind: 'PAYMENT_OUT', debit: 100_000, date: '2026-12-03', ref: ref('PAYMENT', 'PAY-2') },
        ],
        s,
      ),
    );
    expect((await Customer.findById(c).lean())?.balance).toBe(100_000);
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(100_000);
    expect((await Supplier.findById(sup).lean())?.balance).toBe(200_000);
    expect(await ledger.balanceFromLedger('SUPPLIER', sup)).toBe(200_000);
  });

  it('rejects an entry with both or neither side, and a party that does not exist', async () => {
    const c = await customer();
    const bad = (debit: number, credit: number) =>
      withTx((s) => ledger.post([{ partyType: 'CUSTOMER', party: c, kind: 'ENG_INVOICE', debit, credit, date: DAY, ref: ref('ENG_INVOICE', 'X') }], s));
    await expect(bad(0, 0)).rejects.toThrow(RangeError);
    await expect(bad(5, 5)).rejects.toThrow(RangeError);
    const ghost = withTx((s) =>
      ledger.post([{ partyType: 'SUPPLIER', party: new mongoose.Types.ObjectId(), kind: 'BILL', credit: 1, date: DAY, ref: ref('BILL', 'X') }], s),
    );
    await expect(ghost).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await LedgerEntry.countDocuments()).toBe(0);
  });

  it('reverse swaps debit and credit once; the statement brings the balance forward and runs it', async () => {
    const c = await customer();
    const sale = ref('ENG_INVOICE', 'SAL-7');
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: c, kind: 'OPENING', debit: 10_000, date: '2026-11-30', ref: ref('OPENING', 'OPENING') },
          { partyType: 'CUSTOMER', party: c, kind: 'ENG_INVOICE', debit: 25_000, date: '2026-12-05', ref: sale },
        ],
        s,
      ),
    );
    await withTx((s) => ledger.reverse(sale, { date: '2026-12-06', note: 'wrong customer' }, s));
    await expect(withTx((s) => ledger.reverse(sale, { date: '2026-12-06' }, s))).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    expect((await Customer.findById(c).lean())?.balance).toBe(10_000);

    const view = await ledger.statement('CUSTOMER', String(c), { from: '2026-12-01' });
    expect(view).toMatchObject({
      openingBalance: '100.00',
      totalDebit: '250.00',
      totalCredit: '250.00',
      closingBalance: '100.00',
      party: { code: 'ECUS-000001', type: 'CUSTOMER' },
    });
    expect(view.lines.map((l) => [l.kind, l.balance])).toEqual([
      ['ENG_INVOICE', '350.00'],
      ['VOID_REVERSAL', '100.00'],
    ]);
  });
});
