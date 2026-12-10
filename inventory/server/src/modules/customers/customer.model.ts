import mongoose from 'mongoose';
import { CUSTOMER_TYPES, type CustomerType } from '@shared/enums';

/** schema.md §3. Money in paisa. `balance` is a cache that only LedgerService writes. */
export interface CustomerDoc {
  code: string;
  name: string;
  nameLower: string;
  type: CustomerType;
  phone: string | null;
  email: string | null;
  address: string | null;
  binNo: string | null;
  openingDue: number;
  creditLimit: number | null;
  balance: number;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new mongoose.Schema<CustomerDoc>(
  {
    code: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    type: { type: String, enum: CUSTOMER_TYPES, required: true },
    phone: { type: String, default: null },
    email: { type: String, default: null },
    address: { type: String, default: null },
    binNo: { type: String, default: null },
    openingDue: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    creditLimit: { type: Number, default: null, min: 0, validate: (v: number | null) => v === null || Number.isSafeInteger(v) },
    balance: { type: Number, default: 0, validate: Number.isSafeInteger },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
customerSchema.index({ code: 1 }, { unique: true });
customerSchema.index({ nameLower: 1 });
// A phone identifies one customer (POS search, dues, imports); customers without a phone are fine.
customerSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
customerSchema.index({ type: 1, isActive: 1 });

export const Customer = mongoose.model<CustomerDoc>('Customer', customerSchema, 'customers');
