import mongoose from 'mongoose';
import { DOC_STATUSES, type DocStatus } from '@shared/enums';

/**
 * schema.md §2 stockAdjustments: one physical count. Quantities in milli-units; `diffQty` is
 * counted − system (signed). Each non-zero difference is an ADJUSTMENT stock movement.
 */
export interface StockAdjustmentLine {
  product: mongoose.Types.ObjectId;
  systemQty: number;
  countedQty: number;
  diffQty: number;
}
export interface StockAdjustmentDoc {
  adjNo: string;
  date: string;
  reason: string;
  lines: StockAdjustmentLine[];
  status: DocStatus;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = (min?: number) => ({ type: Number, required: true, validate: Number.isSafeInteger, ...(min === undefined ? {} : { min }) });

const lineSchema = new mongoose.Schema<StockAdjustmentLine>(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    systemQty: int(0),
    countedQty: int(0),
    diffQty: int(),
  },
  { _id: false },
);

const stockAdjustmentSchema = new mongoose.Schema<StockAdjustmentDoc>(
  {
    adjNo: { type: String, required: true },
    date: { type: String, required: true },
    reason: { type: String, required: true },
    lines: { type: [lineSchema], required: true },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
stockAdjustmentSchema.index({ adjNo: 1 }, { unique: true });
stockAdjustmentSchema.index({ date: -1 });

export const StockAdjustment = mongoose.model<StockAdjustmentDoc>('StockAdjustment', stockAdjustmentSchema, 'stockAdjustments');
