import type { Types } from 'mongoose';
import { can } from '@shared/permissions';
import type { SupplierInput, SupplierListQuery, SupplierView, UpdateSupplierInput } from '@shared/schemas/parties';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import { nextCode } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { searchFilter } from '../customers/customers.service';
import { assertOpeningDueEditable } from '../opening/opening.service';
import { Supplier, type SupplierDoc } from './supplier.model';

export type SupplierRow = Omit<SupplierDoc, 'nameLower' | 'createdBy' | 'updatedAt'> & { _id: Types.ObjectId };

export function toView(s: SupplierRow): SupplierView {
  return {
    id: String(s._id),
    code: s.code,
    name: s.name,
    phone: s.phone,
    email: s.email,
    address: s.address,
    openingPayable: fromPaisa(s.openingPayable),
    balance: fromPaisa(s.balance),
    isActive: s.isActive,
    createdAt: s.createdAt.toISOString(),
  };
}

const VIEW_FIELDS = { nameLower: 0, createdBy: 0, updatedAt: 0 } as const;

export async function list(q: SupplierListQuery): Promise<{ rows: SupplierView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) Object.assign(filter, searchFilter(q.q));
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Supplier.find(filter, VIEW_FIELDS).sort({ nameLower: 1 }).skip(skip).limit(limit).lean(),
    Supplier.countDocuments(filter),
  ]);
  return { rows: rows.map(toView), total };
}

export async function getById(id: string): Promise<SupplierView> {
  const row = await Supplier.findById(id, VIEW_FIELDS).lean();
  if (!row) throw notFound('Supplier');
  return toView(row);
}

function assertOpening(input: UpdateSupplierInput, actor: Actor): void {
  if (input.openingPayable !== undefined && !can(actor.role, 'opening.manage')) {
    throw new AppError('FORBIDDEN', 'Only Admin can set opening payables (they are part of the opening balance).');
  }
}

export async function create(input: SupplierInput, actor: Actor): Promise<SupplierView> {
  assertOpening(input, actor);
  return withTx(async (session) => {
    await assertOpeningDueEditable((input.openingPayable ?? 0) > 0, session);
    const code = await nextCode('SUP', session);
    const [doc] = await Supplier.create(
      [
        {
          name: input.name,
          nameLower: input.name.toLowerCase(),
          code,
          phone: input.phone ?? null,
          email: input.email ?? null,
          address: input.address ?? null,
          openingPayable: input.openingPayable ?? 0,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (!doc) throw new Error('supplier was not created');
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: 'Supplier', entityId: doc._id, after: { code, name: doc.name } },
      session,
    );
    return toView(doc.toObject());
  });
}

export async function update(id: string, input: UpdateSupplierInput, actor: Actor): Promise<SupplierView> {
  assertOpening(input, actor);
  return withTx(async (session) => {
    const supplier = await Supplier.findById(id).session(session);
    if (!supplier) throw notFound('Supplier');
    await assertOpeningDueEditable(input.openingPayable !== undefined && input.openingPayable !== supplier.openingPayable, session);
    const before = { name: supplier.name, phone: supplier.phone, openingPayable: supplier.openingPayable, isActive: supplier.isActive };
    const { name, ...rest } = input;
    supplier.set({ ...rest, ...(name !== undefined ? { name, nameLower: name.toLowerCase() } : {}) });
    await supplier.save({ session });
    await audit.record(
      { actor: actor.id, action: 'UPDATE', entity: 'Supplier', entityId: supplier._id, before, after: input },
      session,
    );
    return toView(supplier.toObject());
  });
}
