import type { Types } from 'mongoose';
import type { CustomerInput, CustomerListQuery, CustomerView, UpdateCustomerInput } from '@shared/schemas/parties';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextCode } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { assertOpeningDueEditable } from '../opening/opening.service';
import { Customer, type CustomerDoc } from './customer.model';

export type CustomerRow = Omit<CustomerDoc, 'nameLower' | 'createdBy' | 'updatedAt'> & { _id: Types.ObjectId };

export function toView(c: CustomerRow): CustomerView {
  return {
    id: String(c._id),
    code: c.code,
    name: c.name,
    type: c.type,
    phone: c.phone,
    email: c.email,
    address: c.address,
    binNo: c.binNo,
    openingDue: fromPaisa(c.openingDue),
    balance: fromPaisa(c.balance),
    isActive: c.isActive,
    createdAt: c.createdAt.toISOString(),
  };
}

const VIEW_FIELDS = { nameLower: 0, createdBy: 0, updatedAt: 0 } as const;

/** q matches the start of the code or phone, or any part of the name. */
export function searchFilter(q: string): Record<string, unknown> {
  return {
    $or: [
      { code: new RegExp(`^${escapeRegex(q.toUpperCase())}`) },
      { phone: new RegExp(`^${escapeRegex(q)}`) },
      { nameLower: new RegExp(escapeRegex(q.toLowerCase())) },
    ],
  };
}

export async function list(q: CustomerListQuery): Promise<{ rows: CustomerView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.type) filter.type = q.type;
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) Object.assign(filter, searchFilter(q.q));
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Customer.find(filter, VIEW_FIELDS).sort({ nameLower: 1 }).skip(skip).limit(limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return { rows: rows.map(toView), total };
}

export async function getById(id: string): Promise<CustomerView> {
  const row = await Customer.findById(id, VIEW_FIELDS).lean();
  if (!row) throw notFound('Customer');
  return toView(row);
}

export async function create(input: CustomerInput, actor: Actor): Promise<CustomerView> {
  return withTx(async (session) => {
      await assertOpeningDueEditable((input.openingDue ?? 0) > 0, session);
      const code = await nextCode('ECUS', session);
      const [doc] = await Customer.create(
        [
          {
            ...input,
            code,
            nameLower: input.name.toLowerCase(),
            phone: input.phone ?? null,
            email: input.email ?? null,
            address: input.address ?? null,
            binNo: input.binNo ?? null,
            openingDue: input.openingDue ?? 0,
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!doc) throw new Error('customer was not created');
      await audit.record(
        { actor: actor.id, action: 'CREATE', entity: 'Customer', entityId: doc._id, after: { code, name: doc.name, type: doc.type } },
        session,
      );
      return toView(doc.toObject());
  });
}

export async function update(id: string, input: UpdateCustomerInput, actor: Actor): Promise<CustomerView> {
  return withTx(async (session) => {
      const customer = await Customer.findById(id).session(session);
      if (!customer) throw notFound('Customer');
      await assertOpeningDueEditable(input.openingDue !== undefined && input.openingDue !== customer.openingDue, session);
      const before = {
        name: customer.name,
        type: customer.type,
        phone: customer.phone,
        openingDue: customer.openingDue,
        isActive: customer.isActive,
      };
      const { name, ...rest } = input;
      customer.set({ ...rest, ...(name !== undefined ? { name, nameLower: name.toLowerCase() } : {}) });
      await customer.save({ session });
      await audit.record(
        { actor: actor.id, action: 'UPDATE', entity: 'Customer', entityId: customer._id, before, after: input },
        session,
      );
      return toView(customer.toObject());
  });
}
