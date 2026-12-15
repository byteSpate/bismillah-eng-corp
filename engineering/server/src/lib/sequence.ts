import mongoose, { type ClientSession } from 'mongoose';

interface CounterDoc {
  _id: string;
  seq: number;
}
const counterSchema = new mongoose.Schema<CounterDoc>(
  { _id: { type: String, required: true }, seq: { type: Number, default: 0 } },
  { timestamps: true, versionKey: false },
);
export const Counter = mongoose.model<CounterDoc>('Counter', counterSchema, 'counters');

/**
 * Next document number, e.g. nextDocNumber('SAL', '2026', session) → 'SAL-2026-000318'.
 * Run it inside the transaction that saves the document so a failed save doesn't burn a number.
 */
export async function nextDocNumber(prefix: string, year: string, session?: ClientSession): Promise<string> {
  const key = `${prefix}-${year}`;
  const doc = await Counter.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session: session ?? null, lean: true },
  );
  if (!doc) throw new Error(`counter ${key} was not created`);
  return `${key}-${String(doc.seq).padStart(6, '0')}`;
}

/** Party codes have no year: nextCode('CUS') → 'CUS-000001'. */
export async function nextCode(prefix: string, session?: ClientSession): Promise<string> {
  const doc = await Counter.findOneAndUpdate(
    { _id: prefix },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session: session ?? null, lean: true },
  );
  if (!doc) throw new Error(`counter ${prefix} was not created`);
  return `${prefix}-${String(doc.seq).padStart(6, '0')}`;
}

/** `count` party codes in one step (imports): nextCodes('CUS', 3) → ['CUS-000004', 'CUS-000005', 'CUS-000006']. */
export async function nextCodes(prefix: string, count: number, session?: ClientSession): Promise<string[]> {
  if (count <= 0) return [];
  const doc = await Counter.findOneAndUpdate(
    { _id: prefix },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after', session: session ?? null, lean: true },
  );
  if (!doc) throw new Error(`counter ${prefix} was not created`);
  const first = doc.seq - count + 1;
  return Array.from({ length: count }, (_, i) => `${prefix}-${String(first + i).padStart(6, '0')}`);
}
