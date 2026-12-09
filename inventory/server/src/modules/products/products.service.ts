import { Types } from 'mongoose';
import type {
  ProductInput,
  ProductListQuery,
  ProductLookupQuery,
  ProductLookupRow,
  ProductView,
  UpdateProductInput,
} from '@shared/schemas/catalog';
import { LOOKUP_LIMIT } from '@shared/schemas/catalog';
import { QTY_SCALE, fromCost, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, isDuplicateKeyError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import * as audit from '../audit/audit.service';
import { Category, type CategoryDoc } from '../categories/category.model';
import { Unit, type UnitDoc } from '../units/unit.model';
import { Product, nameLowerOf, type ProductDoc } from './product.model';

export type ProductRow = Omit<ProductDoc, 'nameLower' | 'updatedAt'> & { _id: Types.ObjectId };
type CategoryRef = Pick<CategoryDoc, 'name' | 'isActive'> & { _id: Types.ObjectId };
type UnitRef = Pick<UnitDoc, 'name' | 'shortName' | 'allowDecimals' | 'isActive'> & { _id: Types.ObjectId };

const ROW_FIELDS = {
  code: 1,
  name: 1,
  category: 1,
  unit: 1,
  buyPrice: 1,
  shopPrice: 1,
  wholesalePrice: 1,
  minStock: 1,
  stockQty: 1,
  damagedQty: 1,
  avgCost: 1,
  isActive: 1,
  createdAt: 1,
} as const;

/** What the viewer may see: Showroom staff get no cost fields (app-flow.md §2). */
export interface Viewer {
  showCost: boolean;
}

export function isLowStock(p: Pick<ProductDoc, 'minStock' | 'stockQty'>): boolean {
  return p.minStock > 0 && p.stockQty <= p.minStock;
}

function toView(
  p: ProductRow,
  category: CategoryRef | undefined,
  unit: UnitRef | undefined,
  viewer: Viewer,
): ProductView {
  return {
    id: String(p._id),
    code: p.code,
    name: p.name,
    category: { id: String(p.category), name: category?.name ?? '' },
    unit: {
      id: String(p.unit),
      shortName: unit?.shortName ?? '',
      allowDecimals: unit?.allowDecimals ?? false,
    },
    buyPrice: viewer.showCost ? fromPaisa(p.buyPrice) : null,
    avgCost: viewer.showCost ? fromCost(p.avgCost) : null,
    shopPrice: fromPaisa(p.shopPrice),
    wholesalePrice: fromPaisa(p.wholesalePrice),
    minStock: fromMilli(p.minStock),
    stockQty: fromMilli(p.stockQty),
    damagedQty: fromMilli(p.damagedQty),
    lowStock: isLowStock(p),
    isActive: p.isActive,
    createdAt: p.createdAt.toISOString(),
  };
}

/** Categories and units are short lists: load the ones these rows use in two queries. */
async function viewsOf(rows: ProductRow[], viewer: Viewer): Promise<ProductView[]> {
  const [categories, units] = await Promise.all([
    Category.find(
      { _id: { $in: [...new Set(rows.map((r) => String(r.category)))] } },
      { name: 1, isActive: 1 },
    ).lean(),
    Unit.find(
      { _id: { $in: [...new Set(rows.map((r) => String(r.unit)))] } },
      { name: 1, shortName: 1, allowDecimals: 1, isActive: 1 },
    ).lean(),
  ]);
  const cat = new Map(categories.map((c) => [String(c._id), c]));
  const unit = new Map(units.map((u) => [String(u._id), u]));
  return rows.map((r) => toView(r, cat.get(String(r.category)), unit.get(String(r.unit)), viewer));
}

const LOW_STOCK = { $expr: { $and: [{ $gt: ['$minStock', 0] }, { $lte: ['$stockQty', '$minStock'] }] } };

export async function list(
  q: ProductListQuery,
  viewer: Viewer,
): Promise<{ rows: ProductView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.active) filter.isActive = q.active === 'true';
  if (q.categoryId) filter.category = q.categoryId;
  if (q.lowStock) Object.assign(filter, LOW_STOCK);
  if (q.q) {
    filter.$or = [
      { code: new RegExp(`^${escapeRegex(q.q.toUpperCase())}`) },
      { nameLower: new RegExp(escapeRegex(q.q.toLowerCase())) },
    ];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Product.find(filter, ROW_FIELDS).sort({ code: 1 }).skip(skip).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  return { rows: await viewsOf(rows, viewer), total };
}

export async function getById(id: string, viewer: Viewer): Promise<ProductView> {
  const row = await Product.findById(id, ROW_FIELDS).lean();
  if (!row) throw notFound('Product');
  const [view] = await viewsOf([row], viewer);
  if (!view) throw notFound('Product');
  return view;
}

/**
 * POS search (≤ 20 active products): exact code first, then codes that start with the text, then
 * names that contain it. Barcode scanners type the code into the same box.
 */
export async function lookup(q: ProductLookupQuery): Promise<ProductLookupRow[]> {
  const fields = { code: 1, name: 1, unit: 1, shopPrice: 1, wholesalePrice: 1, stockQty: 1 } as const;
  const code = q.q.toUpperCase();
  const [byCode, byName] = await Promise.all([
    Product.find({ isActive: true, code: new RegExp(`^${escapeRegex(code)}`) }, fields)
      .sort({ code: 1 })
      .limit(LOOKUP_LIMIT)
      .lean(),
    Product.find({ isActive: true, nameLower: new RegExp(escapeRegex(q.q.toLowerCase())) }, fields)
      .sort({ nameLower: 1 })
      .limit(LOOKUP_LIMIT)
      .lean(),
  ]);
  const exactFirst = byCode.sort((a, b) => Number(b.code === code) - Number(a.code === code));
  const unique = new Map([...exactFirst, ...byName].map((p) => [String(p._id), p]));
  const rows = [...unique.values()].slice(0, LOOKUP_LIMIT);
  const units = new Map(
    (
      await Unit.find({ _id: { $in: rows.map((r) => r.unit) } }, { shortName: 1, allowDecimals: 1 }).lean()
    ).map((u) => [String(u._id), u]),
  );
  return rows.map((p) => {
    const unit = units.get(String(p.unit));
    return {
      id: String(p._id),
      code: p.code,
      name: p.name,
      unit: { shortName: unit?.shortName ?? '', allowDecimals: unit?.allowDecimals ?? false },
      price: fromPaisa(q.tier === 'WHOLESALE' ? p.wholesalePrice : p.shopPrice),
      stockQty: fromMilli(p.stockQty),
    };
  });
}

// ---------- writes ----------

export function wholeQtyError(path: string, unit: Pick<UnitDoc, 'shortName'>): AppError {
  return new AppError('VALIDATION_FAILED', 'Some fields need attention.', [
    { path, message: `${unit.shortName} is counted in whole numbers` },
  ]);
}
export function isWhole(qty: number): boolean {
  return qty % QTY_SCALE === 0;
}

async function activeRefs(categoryId: string | undefined, unitId: string | undefined) {
  const [category, unit] = await Promise.all([
    categoryId ? Category.findById(categoryId, { name: 1, isActive: 1 }).lean() : null,
    unitId ? Unit.findById(unitId, { shortName: 1, allowDecimals: 1, isActive: 1 }).lean() : null,
  ]);
  const details = [
    ...(categoryId && !category?.isActive
      ? [{ path: 'categoryId', message: 'Choose an active category' }]
      : []),
    ...(unitId && !unit?.isActive ? [{ path: 'unitId', message: 'Choose an active unit' }] : []),
  ];
  if (details.length) throw new AppError('VALIDATION_FAILED', 'Some fields need attention.', details);
  return { unit };
}

const duplicateCode = (): AppError =>
  new AppError('DUPLICATE', 'A product with this code already exists.', [
    { path: 'code', message: 'Another product already has this code' },
  ]);

function toDoc(input: Partial<ProductInput>): Partial<ProductDoc> {
  const { categoryId, unitId, ...rest } = input;
  return {
    ...rest,
    ...(input.name !== undefined ? { nameLower: nameLowerOf(input.name) } : {}),
    ...(categoryId !== undefined ? { category: toObjectId(categoryId) } : {}),
    ...(unitId !== undefined ? { unit: toObjectId(unitId) } : {}),
  };
}
function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

export async function create(input: ProductInput, actorId: string): Promise<ProductView> {
  const { unit } = await activeRefs(input.categoryId, input.unitId);
  if (unit && !unit.allowDecimals && !isWhole(input.minStock)) throw wholeQtyError('minStock', unit);
  try {
    const created = await withTx(async (session) => {
      const [doc] = await Product.create([toDoc(input)], { session });
      if (!doc) throw new Error('product was not created');
      await audit.record(
        {
          actor: actorId,
          action: 'CREATE',
          entity: 'Product',
          entityId: doc._id,
          after: { code: doc.code, name: doc.name },
        },
        session,
      );
      return doc.toObject();
    });
    return await getById(String(created._id), { showCost: true });
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicateCode() : err;
  }
}

export async function update(id: string, input: UpdateProductInput, actorId: string): Promise<ProductView> {
  const { isActive, ...fields } = input;
  const { unit: newUnit } = await activeRefs(fields.categoryId, fields.unitId);
  try {
    await withTx(async (session) => {
      const product = await Product.findById(id).session(session);
      if (!product) throw notFound('Product');
      const unitChanges = fields.unitId !== undefined && fields.unitId !== String(product.unit);
      if (unitChanges && (product.stockQty !== 0 || product.damagedQty !== 0)) {
        throw new AppError('BUSINESS_RULE', "A product that has stock can't change its unit.", [
          { path: 'unitId', message: 'This product has stock; its unit is fixed' },
        ]);
      }
      const unit =
        newUnit ??
        (await Unit.findById(product.unit, { shortName: 1, allowDecimals: 1 }).session(session).lean());
      const minStock = fields.minStock ?? product.minStock;
      if (unit && !unit.allowDecimals && !isWhole(minStock)) throw wholeQtyError('minStock', unit);

      const before = {
        code: product.code,
        name: product.name,
        buyPrice: product.buyPrice,
        shopPrice: product.shopPrice,
        wholesalePrice: product.wholesalePrice,
        minStock: product.minStock,
        isActive: product.isActive,
      };
      product.set({ ...toDoc(fields), ...(isActive !== undefined ? { isActive } : {}) });
      await product.save({ session });
      await audit.record(
        { actor: actorId, action: 'UPDATE', entity: 'Product', entityId: product._id, before, after: input },
        session,
      );
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicateCode() : err;
  }
  return getById(id, { showCost: true });
}
