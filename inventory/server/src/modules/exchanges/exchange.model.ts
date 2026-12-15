import mongoose from 'mongoose';
import {
  DAMAGE_TYPES,
  DOC_STATUSES,
  EXCHANGE_SETTLEMENTS,
  PAYMENT_STATUSES,
  RETURN_CONDITIONS,
  type DamageType,
  type DocStatus,
  type ExchangeSettlement,
  type PaymentStatus,
  type ReturnCondition,
} from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../purchases/purchase.model';

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;
const signedInt = { type: Number, required: true, validate: Number.isSafeInteger } as const;

/**
 * schema.md §5 exchanges. Money in paisa, quantities in milli-units, unitCost in Cost (paisa × 100).
 * `difference` = issueTotal − returnTotal (signed). Returned lines carry the cost they left with on
 * the sale (they come back at it); faulty ones point at the damage record they made.
 */
export interface ReturnLine {
  saleItemId: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  qty: number;
  /** The paid share of the returned qty (returnValue). */
  amount: number;
  unitCost: number;
  condition: ReturnCondition;
  damageType: DamageType | null;
  damage: mongoose.Types.ObjectId | null;
}
export interface IssueLine {
  product: mongoose.Types.ObjectId;
  qty: number;
  unitPrice: number;
  amount: number;
  /** avgCost when issued (COGS). */
  unitCost: number;
}
export interface ExchangeDoc {
  exchangeNo: string;
  sale: mongoose.Types.ObjectId;
  customer: mongoose.Types.ObjectId | null;
  walkIn: { name: string | null; phone: string | null };
  date: string;
  returnLines: ReturnLine[];
  issueLines: IssueLine[];
  returnTotal: number;
  issueSubtotal: number;
  vatRate: number;
  issueVat: number;
  issueTotal: number;
  difference: number;
  settlement: ExchangeSettlement;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  reason: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const returnLineSchema = new mongoose.Schema<ReturnLine>(
  {
    saleItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: { ...int, min: 1 },
    amount: int,
    unitCost: int,
    condition: { type: String, enum: RETURN_CONDITIONS, required: true },
    damageType: { type: String, enum: DAMAGE_TYPES, default: null },
    damage: { type: mongoose.Schema.Types.ObjectId, ref: 'Damage', default: null },
  },
  { _id: false },
);
const issueLineSchema = new mongoose.Schema<IssueLine>(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: { ...int, min: 1 },
    unitPrice: int,
    amount: int,
    unitCost: int,
  },
  { _id: false },
);

const exchangeSchema = new mongoose.Schema<ExchangeDoc>(
  {
    exchangeNo: { type: String, required: true },
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    walkIn: {
      name: { type: String, default: null },
      phone: { type: String, default: null },
    },
    date: { type: String, required: true },
    returnLines: { type: [returnLineSchema], required: true },
    issueLines: { type: [issueLineSchema], default: [] },
    returnTotal: int,
    issueSubtotal: int,
    vatRate: int,
    issueVat: int,
    issueTotal: int,
    difference: signedInt,
    settlement: { type: String, enum: EXCHANGE_SETTLEMENTS, required: true },
    paidAmount: { ...int, default: 0 },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    reason: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { collection: 'exchanges', timestamps: true },
);
exchangeSchema.index({ exchangeNo: 1 }, { unique: true });
exchangeSchema.index({ sale: 1 });
exchangeSchema.index({ customer: 1, date: -1 });
exchangeSchema.index({ date: -1 });

export const Exchange = mongoose.model<ExchangeDoc>('Exchange', exchangeSchema);
