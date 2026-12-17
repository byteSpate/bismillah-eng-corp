import mongoose from 'mongoose';

/** schema.md §3 (Engineering: suppliers and subcontractors). Money in paisa. `balance` is a cache that only LedgerService writes (> 0: we owe them). */
export interface SupplierDoc {
  code: string;
  name: string;
  nameLower: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  isSubcontractor: boolean;
  openingPayable: number;
  balance: number;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const supplierSchema = new mongoose.Schema<SupplierDoc>(
  {
    code: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    phone: { type: String, default: null },
    email: { type: String, default: null },
    address: { type: String, default: null },
    isSubcontractor: { type: Boolean, default: false },
    openingPayable: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    balance: { type: Number, default: 0, validate: Number.isSafeInteger },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
supplierSchema.index({ code: 1 }, { unique: true });
supplierSchema.index({ nameLower: 1 });
supplierSchema.index({ phone: 1 });

export const Supplier = mongoose.model<SupplierDoc>('Supplier', supplierSchema, 'suppliers');
