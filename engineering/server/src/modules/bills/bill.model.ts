import mongoose from 'mongoose';
import { DOC_STATUSES, PAYMENT_STATUSES, type DocStatus, type PaymentStatus } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §9 bills [Engineering]: a supplier's bill, what we must pay. Posts a BILL credit to the
 * supplier's ledger. `paidAmount` / `paymentStatus` are caches payments will keep.
 */
export interface BillLine {
  _id: mongoose.Types.ObjectId;
  vendorOrderLineId: mongoose.Types.ObjectId | null;
  description: string;
  qty: number;
  rate: number;
  amount: number;
}
export interface BillDoc {
  billNo: string;
  supplierBillNo: string | null;
  supplier: mongoose.Types.ObjectId;
  vendorOrder: mongoose.Types.ObjectId | null;
  order: mongoose.Types.ObjectId | null;
  date: string;
  dueDate: string | null;
  lines: BillLine[];
  subtotal: number;
  vatAmount: number;
  total: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  attachments: mongoose.Types.ObjectId[];
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<BillLine>({
  vendorOrderLineId: { type: mongoose.Schema.Types.ObjectId, default: null },
  description: { type: String, required: true },
  qty: { ...int, min: 1 },
  rate: int,
  amount: int,
});

const billSchema = new mongoose.Schema<BillDoc>(
  {
    billNo: { type: String, required: true },
    supplierBillNo: { type: String, default: null },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    vendorOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'VendorOrder', default: null },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', default: null },
    date: { type: String, required: true },
    dueDate: { type: String, default: null },
    lines: { type: [lineSchema], required: true },
    subtotal: int,
    vatAmount: { ...int, default: 0 },
    total: int,
    paidAmount: { ...int, default: 0 },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    attachments: { type: [mongoose.Schema.Types.ObjectId], ref: 'File', default: [] },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
billSchema.index({ billNo: 1 }, { unique: true });
billSchema.index({ supplier: 1, date: -1 });
billSchema.index({ paymentStatus: 1 });
billSchema.index({ vendorOrder: 1 });
billSchema.index({ order: 1 });

export const Bill = mongoose.model<BillDoc>('Bill', billSchema, 'bills');
