import mongoose from 'mongoose';
import {
  DOC_STATUSES,
  PARTY_TYPES,
  PAYMENT_DIRECTIONS,
  PAYMENT_DOC_TYPES,
  PAYMENT_METHODS,
  type DocStatus,
  type PartyType,
  type PaymentDirection,
  type PaymentDocType,
  type PaymentMethod,
} from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §6 payments [Engineering]. Money in paisa. Numbers: EMR-… in, EPV-… out.
 * Σ allocations ≤ amount (the rest is an advance or credit); per document Σ allocations ≤ its total.
 */
export interface PaymentAllocation {
  docType: PaymentDocType;
  docId: mongoose.Types.ObjectId;
  amount: number;
}
export interface PaymentDoc {
  paymentNo: string;
  direction: PaymentDirection;
  partyType: PartyType;
  party: mongoose.Types.ObjectId;
  date: string;
  method: PaymentMethod;
  amount: number;
  reference: string | null;
  note: string | null;
  allocations: PaymentAllocation[];
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const money = { type: Number, required: true, min: 1, validate: Number.isSafeInteger } as const;

const allocationSchema = new mongoose.Schema<PaymentAllocation>(
  {
    docType: { type: String, enum: PAYMENT_DOC_TYPES, required: true },
    docId: { type: mongoose.Schema.Types.ObjectId, required: true },
    amount: money,
  },
  { _id: false },
);

const paymentSchema = new mongoose.Schema<PaymentDoc>(
  {
    paymentNo: { type: String, required: true },
    direction: { type: String, enum: PAYMENT_DIRECTIONS, required: true },
    partyType: { type: String, enum: PARTY_TYPES, required: true },
    party: { type: mongoose.Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    amount: money,
    reference: { type: String, default: null },
    note: { type: String, default: null },
    allocations: { type: [allocationSchema], default: [] },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
paymentSchema.index({ paymentNo: 1 }, { unique: true });
paymentSchema.index({ partyType: 1, party: 1, date: -1 });
paymentSchema.index({ date: -1, direction: 1 });
paymentSchema.index({ 'allocations.docType': 1, 'allocations.docId': 1 });

export const Payment = mongoose.model<PaymentDoc>('Payment', paymentSchema, 'payments');
