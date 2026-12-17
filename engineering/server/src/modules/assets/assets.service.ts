/**
 * Assets (prd.md B3, app-flow.md §5.3, trd.md §6.4 Assets): what we own and who has it now. Admin
 * adds an item (In store), assigns it to an employee with a date (In use), and returns it (In store
 * or In repair); Sold and Lost are set by hand. The holder history is kept in full.
 */
import mongoose, { type Types } from 'mongoose';
import { todayBizDate } from '@shared/dates';
import type { AssetInput, AssetListItem, AssetListQuery, AssetView, AssignAssetInput, ReturnAssetInput, UpdateAssetInput } from '@shared/schemas/assets';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Employee } from '../employees/employee.model';
import { Asset, type AssetDoc } from './asset.model';

const ENTITY = 'Asset';
type Row = AssetDoc & { _id: Types.ObjectId };
type EmployeeRef = { id: string; code: string; name: string };
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const duplicateTag = (err: unknown): boolean => err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
const tagTaken = (): AppError => new AppError('DUPLICATE', 'Another asset has this tag number.', [{ path: 'tagNo', message: 'Already used' }]);

async function employeesOf(ids: readonly Types.ObjectId[]): Promise<Map<string, EmployeeRef>> {
  const rows = await Employee.find({ _id: { $in: ids } }, { code: 1, name: 1 }).lean();
  return new Map(rows.map((e) => [String(e._id), { id: String(e._id), code: e.code, name: e.name }]));
}
const refOf = (byId: Map<string, EmployeeRef>, id: Types.ObjectId): EmployeeRef => byId.get(String(id)) ?? { id: String(id), code: '?', name: 'Unknown employee' };

function listItem(a: Row, byId: Map<string, EmployeeRef>): AssetListItem {
  return {
    id: String(a._id),
    tagNo: a.tagNo,
    name: a.name,
    type: a.type,
    serialNo: a.serialNo,
    status: a.status,
    holder: a.holder ? refOf(byId, a.holder) : null,
    heldSince: a.heldSince,
  };
}

/** FR-B3-01/05: one list of what we own and who has it, by tag; `q` matches the tag, name or serial. */
export async function list(q: AssetListQuery): Promise<{ rows: AssetListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.type) filter.type = q.type;
  if (q.status) filter.status = q.status;
  if (q.holderId) filter.holder = new mongoose.Types.ObjectId(q.holderId);
  if (q.q) {
    const text = escapeRegex(q.q);
    filter.$or = [{ tagNo: new RegExp(`^${text.toUpperCase()}`) }, { nameLower: new RegExp(text.toLowerCase()) }, { serialNo: new RegExp(`^${text}`, 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([Asset.find(filter, { history: 0 }).sort({ tagNo: 1 }).skip(skip).limit(limit).lean(), Asset.countDocuments(filter)]);
  const byId = await employeesOf(rows.flatMap((r) => (r.holder ? [r.holder] : [])));
  return { rows: rows.map((r) => listItem({ ...r, history: [] }, byId)), total };
}

export async function get(id: string): Promise<AssetView> {
  const a = await Asset.findById(id).lean();
  if (!a) throw notFound('Asset');
  const byId = await employeesOf([...a.history.map((h) => h.employee), ...(a.holder ? [a.holder] : [])]);
  return {
    ...listItem(a, byId),
    notes: a.notes,
    history: [...a.history].reverse().map((h) => ({ employee: refOf(byId, h.employee), from: h.from, to: h.to, note: h.note })),
    createdAt: a.createdAt.toISOString(),
  };
}

export async function create(input: AssetInput, actor: Actor): Promise<AssetView> {
  try {
    const id = await withTx(async (session) => {
      const [doc] = await Asset.create(
        [{ tagNo: input.tagNo, name: input.name, nameLower: input.name.toLowerCase(), type: input.type, serialNo: input.serialNo ?? null, notes: input.notes ?? null, createdBy: actor.id }],
        { session },
      );
      if (!doc) throw new Error('asset was not created');
      await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: doc._id, after: { tagNo: doc.tagNo, name: doc.name } }, session);
      return doc._id;
    });
    return await get(String(id));
  } catch (err) {
    if (duplicateTag(err)) throw tagTaken();
    throw err;
  }
}

/** Details, or a status set by hand. An asset someone holds must be returned before its status changes. */
export async function update(id: string, input: UpdateAssetInput, actor: Actor): Promise<AssetView> {
  try {
    await withTx(async (session) => {
      const a = await Asset.findById(id).session(session);
      if (!a) throw notFound('Asset');
      if (input.status !== undefined && input.status !== a.status && a.status === 'IN_USE') {
        throw new AppError('BUSINESS_RULE', `${a.tagNo} is with someone. Return it first.`);
      }
      const before = { tagNo: a.tagNo, name: a.name, type: a.type, status: a.status };
      const { name, ...rest } = input;
      a.set({ ...rest, ...(name !== undefined ? { name, nameLower: name.toLowerCase() } : {}) });
      await a.save({ session });
      await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: a._id, before, after: input }, session);
    });
    return await get(id);
  } catch (err) {
    if (duplicateTag(err)) throw tagTaken();
    throw err;
  }
}

/** FR-B3-04: gives an asset in the store to an active employee from a date. Held already → 409. */
export async function assign(id: string, input: AssignAssetInput, actor: Actor): Promise<AssetView> {
  await withTx(async (session) => {
    const a = await Asset.findById(id, { tagNo: 1, status: 1, history: 1 }).session(session).lean();
    if (!a) throw notFound('Asset');
    if (a.status === 'IN_USE') throw new AppError('DUPLICATE', `${a.tagNo} is already with someone. Return it first.`);
    if (a.status !== 'IN_STORE') throw new AppError('BUSINESS_RULE', `${a.tagNo} is not in the store. Mark it In store first.`);
    const employee = await Employee.findById(input.employeeId, { code: 1, isActive: 1 }).session(session).lean();
    if (!employee?.isActive) throw fieldError('employeeId', 'Pick an active employee');
    if (input.date > todayBizDate()) throw fieldError('date', 'The date can’t be in the future');
    const last = a.history.at(-1);
    if (last?.to && input.date < last.to) throw fieldError('date', `It was returned on ${last.to}; pick that day or later`);
    // Conditional, so two Admins assigning at once can't both win.
    const res = await Asset.updateOne(
      { _id: a._id, status: 'IN_STORE', holder: null },
      {
        $set: { status: 'IN_USE', holder: employee._id, heldSince: input.date },
        $push: { history: { employee: employee._id, from: input.date, to: null, note: input.note ?? null } },
      },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('DUPLICATE', `${a.tagNo} was just given to someone else. Reload.`);
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: a._id, after: { event: 'ASSIGN', tagNo: a.tagNo, employee: employee.code, date: input.date } }, session);
  });
  return get(id);
}

/** FR-B3-04: takes an asset back on a date, into the store or into repair; closes the holder's entry. */
export async function giveBack(id: string, input: ReturnAssetInput, actor: Actor): Promise<AssetView> {
  await withTx(async (session) => {
    const a = await Asset.findById(id, { tagNo: 1, status: 1, holder: 1, heldSince: 1, history: 1 }).session(session).lean();
    if (!a) throw notFound('Asset');
    if (a.status !== 'IN_USE' || !a.holder) throw new AppError('BUSINESS_RULE', `${a.tagNo} is not with anyone.`);
    if (input.date > todayBizDate()) throw fieldError('date', 'The date can’t be in the future');
    if (a.heldSince && input.date < a.heldSince) throw fieldError('date', `It was given on ${a.heldSince}; pick that day or later`);
    const open = a.history.length - 1;
    const res = await Asset.updateOne(
      { _id: a._id, status: 'IN_USE', holder: a.holder },
      {
        $set: {
          status: input.toStatus,
          holder: null,
          heldSince: null,
          [`history.${String(open)}.to`]: input.date,
          ...(input.note ? { [`history.${String(open)}.note`]: input.note } : {}),
        },
      },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `${a.tagNo} was just changed by someone else. Reload.`);
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: a._id, after: { event: 'RETURN', tagNo: a.tagNo, date: input.date, status: input.toStatus } }, session);
  });
  return get(id);
}
