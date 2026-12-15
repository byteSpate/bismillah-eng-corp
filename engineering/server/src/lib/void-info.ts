import mongoose from 'mongoose';

/** Who voided a document, when and why (documents with a stock or money effect are voided, never deleted). */
export interface VoidInfo {
  reason: string;
  by: mongoose.Types.ObjectId;
  at: Date;
}
export const voidInfoSchema = new mongoose.Schema<VoidInfo>(
  {
    reason: { type: String, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);
