import mongoose from 'mongoose';
import { OPENING_STATUSES, type OpeningStatus } from '@shared/enums';

/** schema.md §2 openingBalance: one document, `_id: 'singleton'`. */
export interface OpeningBalanceDoc {
  _id: 'singleton';
  status: OpeningStatus;
  asOfDate: string;
  lockedAt: Date | null;
  lockedBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const openingSchema = new mongoose.Schema<OpeningBalanceDoc>(
  {
    _id: { type: String, default: 'singleton' },
    status: { type: String, enum: OPENING_STATUSES, default: 'DRAFT' },
    asOfDate: { type: String, required: true },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
export const OpeningBalance = mongoose.model<OpeningBalanceDoc>('OpeningBalance', openingSchema, 'openingBalance');

/** schema.md §2 openingStockLines: one per product. Qty in milli-units, unitCost in Cost. */
export interface OpeningStockLineDoc {
  product: mongoose.Types.ObjectId;
  qty: number;
  unitCost: number;
  createdAt: Date;
  updatedAt: Date;
}

const lineSchema = new mongoose.Schema<OpeningStockLineDoc>(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    unitCost: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);
lineSchema.index({ product: 1 }, { unique: true });
export const OpeningStockLine = mongoose.model<OpeningStockLineDoc>('OpeningStockLine', lineSchema, 'openingStockLines');
