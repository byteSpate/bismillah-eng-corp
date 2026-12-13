import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { CreateDamageInput } from '@shared/schemas/damages';
import { withTx } from '../src/lib/db';
import { Category } from '../src/modules/categories/category.model';
import * as damages from '../src/modules/damages/damages.service';
import { Product } from '../src/modules/products/product.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();

/** A lamp (pc) with 10 in stock at ৳60. */
async function stocked(): Promise<string> {
  const category = await Category.create({ name: 'Lighting' });
  const unit = await Unit.create({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const p = await Product.create({ code: 'LAMP', name: 'Lamp', nameLower: 'lamp', category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 10_000, wholesalePrice: 9_000 });
  await withTx((session) => stock.stockIn([{ product: p._id, qty: 10_000, unitCost: 600_000 }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session));
  return String(p._id);
}
async function actorOf(role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF') {
  const u = await createUser(role);
  return { id: u.id, role: u.role };
}
const counters = async (id: string) => {
  const p = await Product.findById(id, { stockQty: 1, damagedQty: 1 }).lean();
  return [p?.stockQty, p?.damagedQty];
};
const input = (productId: string, qty: number, over: Partial<CreateDamageInput> = {}): CreateDamageInput => ({ date: TODAY, productId, qty, type: 'BROKEN', reason: 'Dropped at the counter', ...over });

describe('Damage (FR-A6-01)', () => {
  it('FR-A6-01 reporting moves saleable stock to the damaged bucket at average cost; too much, part units and future dates are refused', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const lamp = await stocked();

    const d = await damages.report(input(lamp, 3_000), staff);
    expect(d).toMatchObject({ qty: '3.000', heldQty: '3.000', unitCost: '60.00', value: '180.00', type: 'BROKEN', source: 'STOCK', state: 'HELD' });
    expect(d.damageNo).toMatch(/^DMG-\d{4}-\d{6}$/);
    expect(await counters(lamp)).toEqual([7_000, 3_000]);
    const moves = await StockMovement.find({ 'ref.type': 'DAMAGE' }).lean();
    expect(moves.map((m) => [m.type, m.bucket, m.qty]).sort()).toEqual([
      ['DAMAGE_OUT', 'DAMAGED', 3_000],
      ['DAMAGE_OUT', 'SALEABLE', -3_000],
    ]);

    await expect(damages.report(input(lamp, 8_000), staff)).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ path: 'qty' }] });
    await expect(damages.report(input(lamp, 1_500), staff)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'qty' }] });
    await expect(damages.report(input(lamp, 1_000, { date: '2999-01-01' }), staff)).rejects.toMatchObject({ details: [{ path: 'date' }] });
    expect(await counters(lamp)).toEqual([7_000, 3_000]);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('Admin writes off or restores all that is held, once', async () => {
    const admin = await actorOf('ADMIN');
    const lamp = await stocked();
    const broken = await damages.report(input(lamp, 2_000), admin);
    const fine = await damages.report(input(lamp, 1_000, { type: 'DEFECTIVE' }), admin);

    const off = await damages.writeOff(broken.id, { reason: 'Glass shattered' }, admin);
    expect(off).toMatchObject({ state: 'WRITTEN_OFF', heldQty: '0.000', decision: { note: 'Glass shattered' } });
    expect(await counters(lamp)).toEqual([7_000, 1_000]);
    await expect(damages.restore(broken.id, { note: null }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

    const back = await damages.restore(fine.id, { note: 'Works after all' }, admin);
    expect(back.state).toBe('RESTORED');
    expect(await counters(lamp)).toEqual([8_000, 0]);
    const types = (await StockMovement.find({ 'ref.type': 'DAMAGE' }).lean()).map((m) => `${m.type}:${m.bucket}`);
    expect(types).toContain('DAMAGE_WRITE_OFF:DAMAGED');
    expect(types).toContain('DAMAGE_RESTORE:SALEABLE');
    expect((await Product.findById(lamp, { avgCost: 1 }).lean())?.avgCost).toBe(600_000);
    expect(await stock.findDrift()).toEqual([]);

    const list = await damages.list({ page: 1, limit: 25, state: 'WRITTEN_OFF' });
    expect(list.rows.map((r) => r.id)).toEqual([broken.id]);
    expect((await damages.list({ page: 1, limit: 25, q: 'lam' })).total).toBe(2);
  });

  it('a write-off and a restore of the same damage at once: one succeeds', async () => {
    const admin = await actorOf('ADMIN');
    const lamp = await stocked();
    const d = await damages.report(input(lamp, 2_000), admin);
    const results = await Promise.allSettled([damages.writeOff(d.id, { reason: 'Broken' }, admin), damages.restore(d.id, { note: null }, admin)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [saleable, damaged] = await counters(lamp);
    expect(damaged).toBe(0);
    expect([8_000, 10_000]).toContain(saleable);
    expect(await stock.findDrift()).toEqual([]);
  });
});
