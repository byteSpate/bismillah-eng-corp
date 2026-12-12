import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Category } from '../src/modules/categories/category.model';
import { Product } from '../src/modules/products/product.model';
import * as adjustments from '../src/modules/stock-adjustments/stock-adjustments.service';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Unit } from '../src/modules/units/unit.model';
import { withTx } from '../src/lib/db';
import { createUser, useTestDb } from './helpers';

useTestDb();

const units = (n: number) => Math.round(n * 1000);

/** A product with `qty` on hand at `cost` (Cost = paisa × 100). */
async function product(code: string, qty: number, cost: number, allowDecimals = false) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `u-${code}`, allowDecimals });
  const p = await Product.create({ code, name: `Product ${code}`, nameLower: `product ${code.toLowerCase()}`, category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 0, wholesalePrice: 0 });
  if (qty > 0) {
    await withTx((session) =>
      stock.stockIn([{ product: p._id, qty: units(qty), unitCost: cost }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session),
    );
  }
  return String(p._id);
}
async function admin() {
  const u = await createUser('ADMIN');
  return { id: u.id, role: u.role };
}
const stockOf = async (id: string) => Product.findById(id, { stockQty: 1, avgCost: 1 }).lean();

describe('Stock adjustment (FR-A7-03)', () => {
  it('FR-A7-03: a count moves each product to the counted quantity at its average cost, with the reason on each movement', async () => {
    const actor = await admin();
    const found = await product('P-1', 10, 50_000);
    const missing = await product('P-2', 8, 20_000);
    const right = await product('P-3', 5, 10_000);

    const view = await adjustments.create(
      {
        date: '2026-12-12',
        reason: 'Year-end count',
        lines: [
          { productId: found, countedQty: units(12) },
          { productId: missing, countedQty: units(5) },
          { productId: right, countedQty: units(5) },
        ],
      },
      actor,
    );

    expect(view).toMatchObject({ adjNo: 'ADJ-2026-000001', date: '2026-12-12', reason: 'Year-end count', lineCount: 3, changedCount: 2, status: 'ACTIVE' });
    const byCode = new Map(view.lines.map((l) => [l.product.code, l]));
    expect(byCode.get('P-1')).toMatchObject({ systemQty: '10.000', countedQty: '12.000', diffQty: '+2.000' });
    expect(byCode.get('P-2')).toMatchObject({ systemQty: '8.000', countedQty: '5.000', diffQty: '-3.000' });
    expect(byCode.get('P-3')).toMatchObject({ systemQty: '5.000', countedQty: '5.000', diffQty: '0.000' });

    expect(await stockOf(found)).toMatchObject({ stockQty: units(12), avgCost: 50_000 }); // found units come in at the average
    expect(await stockOf(missing)).toMatchObject({ stockQty: units(5), avgCost: 20_000 });
    expect(await stockOf(right)).toMatchObject({ stockQty: units(5) });

    const moves = await StockMovement.find({ type: 'ADJUSTMENT' }).sort({ qty: 1 }).lean();
    expect(moves).toHaveLength(2); // nothing for the line that matched
    expect(moves.map((m) => [m.qty, m.unitCost, m.note, m.ref.no])).toEqual([
      [units(-3), 20_000, 'Year-end count', 'ADJ-2026-000001'],
      [units(2), 50_000, 'Year-end count', 'ADJ-2026-000001'],
    ]);
    expect(await AuditLog.countDocuments({ entity: 'StockAdjustment', action: 'CREATE', reason: 'Year-end count' })).toBe(1);

    const history = await stock.history(missing, { page: 1, limit: 20 });
    expect(history.rows[0]).toMatchObject({ type: 'ADJUSTMENT', qty: '-3.000', note: 'Year-end count', by: expect.stringMatching(/^ADMIN \d+$/) });

    const list = await adjustments.list({ page: 1, limit: 20 });
    expect(list.total).toBe(1);
    expect(list.rows[0]).toMatchObject({ adjNo: 'ADJ-2026-000001', changedCount: 2 });
  });

  it('FR-A7-03: a whole-unit product refuses a part count, and a failed count changes nothing', async () => {
    const actor = await admin();
    const piece = await product('P-1', 4, 10_000);
    const kg = await product('P-2', 4, 10_000, true);

    await expect(
      adjustments.create({ date: '2026-12-12', reason: 'Count', lines: [{ productId: kg, countedQty: units(1.5) }, { productId: piece, countedQty: units(2.5) }] }, actor),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'lines.1.countedQty' }] });
    expect(await stockOf(kg)).toMatchObject({ stockQty: units(4) });
    expect(await StockMovement.countDocuments({ type: 'ADJUSTMENT' })).toBe(0);

    await adjustments.create({ date: '2026-12-12', reason: 'Count', lines: [{ productId: kg, countedQty: units(1.5) }] }, actor);
    expect(await stockOf(kg)).toMatchObject({ stockQty: units(1.5) });
  });

  it('FR-A7-03: counting a product down to zero empties it and a later count can bring it back', async () => {
    const actor = await admin();
    const id = await product('P-1', 3, 30_000);
    await adjustments.create({ date: '2026-12-12', reason: 'Broken in the store', lines: [{ productId: id, countedQty: 0 }] }, actor);
    expect(await stockOf(id)).toMatchObject({ stockQty: 0, avgCost: 30_000 });
    const back = await adjustments.create({ date: '2026-12-13', reason: 'Found in the back room', lines: [{ productId: id, countedQty: units(1) }] }, actor);
    expect(back.adjNo).toBe('ADJ-2026-000002');
    expect(await stockOf(id)).toMatchObject({ stockQty: units(1), avgCost: 30_000 });
    expect(await stock.findDrift()).toEqual([]);
  });
});
