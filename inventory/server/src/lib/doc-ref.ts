import mongoose from 'mongoose';

/** What a stock movement or ledger entry came from: { type: 'SALE', id, no: 'SAL-2026-000318' }. */
export interface DocRef {
  type: string;
  id: mongoose.Types.ObjectId;
  no: string;
}

export const docRefSchema = new mongoose.Schema<DocRef>(
  {
    type: { type: String, required: true },
    id: { type: mongoose.Schema.Types.ObjectId, required: true },
    no: { type: String, required: true },
  },
  { _id: false },
);

export function refView(ref: DocRef): { type: string; id: string; no: string } {
  return { type: ref.type, id: String(ref.id), no: ref.no };
}
