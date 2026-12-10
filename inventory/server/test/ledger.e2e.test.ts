import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import * as ledger from '../src/modules/ledger/ledger.service';
import * as stock from '../src/modules/stock/stock.service';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const ref = (type: string, no: string) => ({ type, id: new mongoose.Types.ObjectId(), no });

async function seedProduct(): Promise<string> {
  const { agent } = await loginAs('ADMIN');
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Cable' });
  const unit = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const unitId = String(unit.body.data.id);
  const product = await agent
    .post('/api/products')
    .set(CSRF)
    .send({ code: 'CBL-1', name: 'Cable 1.5 rm', categoryId: category.body.data.id, unitId, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' });
  const id = String(product.body.data.id);
  await withTx((s) => stock.stockIn([{ product: id, qty: 10_000, unitCost: 100_000 }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: '2026-12-01' }, s));
  await withTx((s) => stock.stockOut([{ product: id, qty: 3000 }], { type: 'SALE_OUT', ref: ref('SALE', 'SAL-2026-000001'), date: '2026-12-05' }, s));
  return id;
}

describe('FR-A7-02 product stock history', () => {
  it('Admin and Manager page through movements newest first, filtered by type and date; Showroom staff may not', async () => {
    const id = await seedProduct();
    const { agent } = await loginAs('MANAGER');
    const all = await agent.get(`/api/products/${id}/movements`);
    expect(all.status).toBe(200);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0]).toMatchObject({ type: 'SALE_OUT', qty: '-3.000', unitCost: '10.0000', balanceAfter: '7.000', ref: { no: 'SAL-2026-000001' } });
    expect((await agent.get(`/api/products/${id}/movements?type=OPENING`)).body.data).toHaveLength(1);
    expect((await agent.get(`/api/products/${id}/movements?from=2026-12-02`)).body.data).toHaveLength(1);
    expect((await agent.get(`/api/products/${id}/movements?from=2026-12-09&to=2026-12-01`)).status).toBe(400);
    expect((await agent.get(`/api/products/${new mongoose.Types.ObjectId().toString()}/movements`)).status).toBe(404);

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get(`/api/products/${id}/movements`)).status).toBe(403);
  });
});

describe('FR-A4-08 / FR-A3-05 party ledgers', () => {
  it('a customer ledger brings the balance forward; staff read it, the PDF is Admin and Manager only', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const created = await admin.post('/api/customers').set(CSRF).send({ name: 'Rahim', type: 'RETAIL', phone: '01711000001' });
    const id = String(created.body.data.id);
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: id, kind: 'OPENING', debit: 100_000, date: '2026-11-30', ref: ref('OPENING', 'OPENING') },
          { partyType: 'CUSTOMER', party: id, kind: 'SALE', debit: 50_000, date: '2026-12-03', ref: ref('SALE', 'SAL-2026-000002') },
          { partyType: 'CUSTOMER', party: id, kind: 'PAYMENT_IN', credit: 120_000, date: '2026-12-04', ref: ref('PAYMENT', 'RCV-2026-000001') },
        ],
        s,
      ),
    );

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    const res = await staff.get(`/api/customers/${id}/ledger?from=2026-12-01`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ openingBalance: '1000.00', totalDebit: '500.00', totalCredit: '1200.00', closingBalance: '300.00' });
    expect(res.body.data.lines.map((l: { balance: string }) => l.balance)).toEqual(['1500.00', '300.00']);
    expect((await admin.get(`/api/customers/${id}`)).body.data.balance).toBe('300.00');
    expect((await staff.get(`/api/customers/${id}/ledger.pdf`)).status).toBe(403);

    const { agent: manager } = await loginAs('MANAGER');
    const pdf = await manager.get(`/api/customers/${id}/ledger.pdf`).buffer(true).responseType('blob');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const body: unknown = pdf.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('a supplier ledger is for Admin and Manager only, in the supplier’s sign', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    const created = await manager.post('/api/suppliers').set(CSRF).send({ name: 'BRB Cables' });
    const id = String(created.body.data.id);
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'SUPPLIER', party: id, kind: 'PURCHASE', credit: 500_000, date: '2026-12-02', ref: ref('PURCHASE', 'PUR-2026-000001') },
          { partyType: 'SUPPLIER', party: id, kind: 'PAYMENT_OUT', debit: 200_000, date: '2026-12-03', ref: ref('PAYMENT', 'PAY-2026-000001') },
        ],
        s,
      ),
    );
    const res = await manager.get(`/api/suppliers/${id}/ledger`);
    expect(res.body.data).toMatchObject({ openingBalance: '0.00', closingBalance: '3000.00', party: { type: 'SUPPLIER', name: 'BRB Cables' } });
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get(`/api/suppliers/${id}/ledger`)).status).toBe(403);
    expect((await manager.get(`/api/suppliers/${new mongoose.Types.ObjectId().toString()}/ledger`)).status).toBe(404);
  });
});
