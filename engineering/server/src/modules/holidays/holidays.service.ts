/** Holidays (trd.md §6.4 HR `/holidays`): Admin keeps the list; every role reads it. */
import mongoose from 'mongoose';
import type { HolidayInput, HolidayListQuery, HolidayView, UpdateHolidayInput } from '@shared/schemas/holidays';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Holiday, type HolidayDoc } from './holiday.model';

const ENTITY = 'Holiday';
const view = (h: HolidayDoc & { _id: mongoose.Types.ObjectId }): HolidayView => ({ id: String(h._id), date: h.date, name: h.name });
const dateTaken = (err: unknown): boolean => err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
const takenError = (): AppError => new AppError('DUPLICATE', 'That day is already a holiday.', [{ path: 'date', message: 'Already a holiday' }]);

/** The holidays of one calendar year, by date. */
export async function list(q: HolidayListQuery): Promise<HolidayView[]> {
  const year = String(q.year);
  const rows = await Holiday.find({ date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }).sort({ date: 1 }).lean();
  return rows.map(view);
}

/** Holiday dates between two days, inclusive (for attendance and leave). */
export async function datesBetween(from: string, to: string): Promise<Set<string>> {
  const rows = await Holiday.find({ date: { $gte: from, $lte: to } }, { date: 1 }).lean();
  return new Set(rows.map((h) => h.date));
}

export async function create(input: HolidayInput, actor: Actor): Promise<HolidayView> {
  try {
    return await withTx(async (session) => {
      const [doc] = await Holiday.create([{ ...input, createdBy: actor.id }], { session });
      if (!doc) throw new Error('holiday was not created');
      await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: doc._id, after: input }, session);
      return view(doc.toObject());
    });
  } catch (err) {
    throw dateTaken(err) ? takenError() : err;
  }
}

export async function update(id: string, input: UpdateHolidayInput, actor: Actor): Promise<HolidayView> {
  try {
    return await withTx(async (session) => {
      const doc = await Holiday.findById(id).session(session);
      if (!doc) throw notFound('Holiday');
      const before = { date: doc.date, name: doc.name };
      doc.set(input);
      await doc.save({ session });
      await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: doc._id, before, after: input }, session);
      return view(doc.toObject());
    });
  } catch (err) {
    throw dateTaken(err) ? takenError() : err;
  }
}

/** A holiday has no stock or money effect, so it may be deleted (a typo, a cancelled day). */
export async function remove(id: string, actor: Actor): Promise<void> {
  await withTx(async (session) => {
    const doc = await Holiday.findByIdAndDelete(id, { session }).lean();
    if (!doc) throw notFound('Holiday');
    await audit.record({ actor: actor.id, action: 'DELETE', entity: ENTITY, entityId: doc._id, before: { date: doc.date, name: doc.name } }, session);
  });
}
