import type { Types } from 'mongoose';
import type { MasterListQuery, UnitInput, UnitView, UpdateUnitInput } from '@shared/schemas/catalog';
import { QTY_SCALE } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, CASE_INSENSITIVE, isDuplicateKeyError, notFound } from '../../lib/errors';
import { escapeRegex } from '../../lib/pagination';
import * as audit from '../audit/audit.service';
import { countProductsBy } from '../products/product-counts';
import { Product } from '../products/product.model';
import { Unit, type UnitDoc } from './unit.model';

type Row = Pick<UnitDoc, 'name' | 'shortName' | 'allowDecimals' | 'isActive'> & { _id: Types.ObjectId };

function toView(u: Row, productCount: number): UnitView {
  return {
    id: String(u._id),
    name: u.name,
    shortName: u.shortName,
    allowDecimals: u.allowDecimals,
    isActive: u.isActive,
    productCount,
  };
}

/** Says which of name / shortName clashed (both are unique, case-insensitive). */
async function duplicate(input: { name?: string; shortName?: string }, exceptId?: string): Promise<AppError> {
  const or = [
    ...(input.name ? [{ name: input.name }] : []),
    ...(input.shortName ? [{ shortName: input.shortName }] : []),
  ];
  const clash = or.length
    ? await Unit.findOne({ $or: or, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, { name: 1 })
        .collation(CASE_INSENSITIVE)
        .lean()
    : null;
  const path =
    clash && input.name && clash.name.toLowerCase() === input.name.toLowerCase() ? 'name' : 'shortName';
  return new AppError('DUPLICATE', 'A unit with this name already exists.', [
    { path, message: `Another unit already has this ${path === 'name' ? 'name' : 'short name'}` },
  ]);
}

export async function list(q: MasterListQuery): Promise<UnitView[]> {
  const filter: Record<string, unknown> = {};
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: rx }, { shortName: rx }];
  }
  const [rows, counts] = await Promise.all([
    Unit.find(filter, { name: 1, shortName: 1, allowDecimals: 1, isActive: 1 })
      .collation(CASE_INSENSITIVE)
      .sort({ name: 1 })
      .lean(),
    countProductsBy('unit'),
  ]);
  return rows.map((u) => toView(u, counts.get(String(u._id)) ?? 0));
}

export async function create(input: UnitInput, actorId: string): Promise<UnitView> {
  try {
    return await withTx(async (session) => {
      const [created] = await Unit.create([input], { session });
      if (!created) throw new Error('unit was not created');
      await audit.record(
        { actor: actorId, action: 'CREATE', entity: 'Unit', entityId: created._id, after: input },
        session,
      );
      return toView(created.toObject(), 0);
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? await duplicate(input) : err;
  }
}

/** A product of this unit holds a fractional quantity (min stock or stock), so decimals can't be turned off. */
async function hasFractionalQty(unitId: Types.ObjectId): Promise<boolean> {
  const fractional = (field: string) => ({ $ne: [{ $mod: [`$${field}`, QTY_SCALE] }, 0] });
  const hit = await Product.exists({
    unit: unitId,
    $expr: { $or: [fractional('minStock'), fractional('stockQty'), fractional('damagedQty')] },
  });
  return hit !== null;
}

export async function update(id: string, input: UpdateUnitInput, actorId: string): Promise<UnitView> {
  try {
    return await withTx(async (session) => {
      const unit = await Unit.findById(id).session(session);
      if (!unit) throw notFound('Unit');
      if (input.allowDecimals === false && unit.allowDecimals && (await hasFractionalQty(unit._id))) {
        throw new AppError(
          'BUSINESS_RULE',
          'Some products of this unit have a fractional quantity, so it must keep allowing decimals.',
          [{ path: 'allowDecimals', message: 'Products of this unit have fractional quantities' }],
        );
      }
      const before = {
        name: unit.name,
        shortName: unit.shortName,
        allowDecimals: unit.allowDecimals,
        isActive: unit.isActive,
      };
      if (input.name !== undefined) unit.name = input.name;
      if (input.shortName !== undefined) unit.shortName = input.shortName;
      if (input.allowDecimals !== undefined) unit.allowDecimals = input.allowDecimals;
      if (input.isActive !== undefined) unit.isActive = input.isActive;
      await unit.save({ session });
      await audit.record(
        { actor: actorId, action: 'UPDATE', entity: 'Unit', entityId: unit._id, before, after: input },
        session,
      );
      const productCount = await Product.countDocuments({ unit: unit._id }).session(session);
      return toView(unit.toObject(), productCount);
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? await duplicate(input, id) : err;
  }
}

export async function remove(id: string, actorId: string): Promise<void> {
  await withTx(async (session) => {
    const unit = await Unit.findById(id).session(session);
    if (!unit) throw notFound('Unit');
    const used = await Product.countDocuments({ unit: unit._id }).session(session);
    if (used > 0) {
      throw new AppError(
        'BUSINESS_RULE',
        `${used} product${used === 1 ? '' : 's'} use this unit. Change them or deactivate the unit instead.`,
      );
    }
    await unit.deleteOne({ session });
    await audit.record(
      { actor: actorId, action: 'DELETE', entity: 'Unit', entityId: unit._id, before: { name: unit.name } },
      session,
    );
  });
}
