import mongoose from 'mongoose';
import { STOCK_BUCKETS, STOCK_MOVEMENT_TYPES, type StockBucket, type StockMovementType } from '@shared/enums';
import { docRefSchema, type DocRef } from '../../lib/doc-ref';

/** schema.md §2. APPEND-ONLY: only StockService inserts rows, nothing updates or deletes them. */
export interface StockMovementDoc {
  product: mongoose.Types.ObjectId;
  type: StockMovementType;
  bucket: StockBucket;
  /** Signed milli-units: + in, − out. */
  qty: number;
  /** Cost (paisa × 100) per unit. */
  unitCost: number;
  balanceAfter: number;
  date: string;
  ref: DocRef;
  note: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
}

const int = { type: Number, required: true, validate: Number.isSafeInteger } as const;

const movementSchema = new mongoose.Schema<StockMovementDoc>(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    type: { type: String, enum: STOCK_MOVEMENT_TYPES, required: true },
    bucket: { type: String, enum: STOCK_BUCKETS, default: 'SALEABLE' },
    qty: { ...int, validate: (v: number) => Number.isSafeInteger(v) && v !== 0 },
    unitCost: { ...int, min: 0 },
    balanceAfter: { ...int, min: 0 },
    date: { type: String, required: true },
    ref: { type: docRefSchema, required: true },
    note: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
movementSchema.index({ product: 1, createdAt: -1 });
movementSchema.index({ date: 1, type: 1 });
movementSchema.index({ 'ref.type': 1, 'ref.id': 1 });

export const StockMovement = mongoose.model<StockMovementDoc>('StockMovement', movementSchema, 'stockMovements');
