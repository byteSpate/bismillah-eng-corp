import mongoose from 'mongoose';
import { REFUND_STATUSES, type RefundStatus } from '@shared/enums';

/**
 * schema.md §5 refunds: cash back needs Admin approval. Money in paisa. A refund always has a
 * customer (owner's choice 2026-12-13: a walk-in owed money is added as a customer), so a
 * rejected refund stays as that customer's credit. `payment` is the voucher made on approval.
 */
export interface RefundDoc {
  refundNo: string;
  customer: mongoose.Types.ObjectId;
  exchange: mongoose.Types.ObjectId | null;
  amount: number;
  reason: string;
  status: RefundStatus;
  requestedBy: mongoose.Types.ObjectId;
  decidedBy: mongoose.Types.ObjectId | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  payment: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const refundSchema = new mongoose.Schema<RefundDoc>(
  {
    refundNo: { type: String, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    exchange: { type: mongoose.Schema.Types.ObjectId, ref: 'Exchange', default: null },
    amount: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    reason: { type: String, required: true },
    status: { type: String, enum: REFUND_STATUSES, default: 'REQUESTED' },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
  },
  { collection: 'refunds', timestamps: true },
);
refundSchema.index({ refundNo: 1 }, { unique: true });
refundSchema.index({ status: 1, createdAt: -1 });
refundSchema.index({ customer: 1, status: 1 });
refundSchema.index({ exchange: 1 });

export const Refund = mongoose.model<RefundDoc>('Refund', refundSchema);
