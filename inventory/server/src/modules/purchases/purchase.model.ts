import mongoose from 'mongoose';
import { DOC_STATUSES, PAYMENT_STATUSES, RECEIVE_STATUSES, type DocStatus, type PaymentStatus, type ReceiveStatus } from '@shared/enums';

/** How a voided document records it (schema.md §0 Documents vs masters). */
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

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;
const intDefault0 = { type: Number, default: 0, min: 0, validate: Number.isSafeInteger } as const;

/** schema.md §4 purchases. Money in paisa, quantities in milli-units, landedUnitCost in Cost. */
export interface PurchaseItem {
  _id: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
  discount: number;
  lineTotal: number;
  landedUnitCost: number;
}
export interface PurchaseDoc {
  purchaseNo: string;
  supplier: mongoose.Types.ObjectId;
  supplierInvoiceNo: string | null;
  date: string;
  items: PurchaseItem[];
  subtotal: number;
  discount: number;
  vatAmount: number;
  otherCharges: number;
  total: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  receiveStatus: ReceiveStatus;
  note: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new mongoose.Schema<PurchaseItem>({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  orderedQty: { ...int, min: 1 },
  receivedQty: intDefault0,
  unitCost: int,
  discount: intDefault0,
  lineTotal: int,
  landedUnitCost: int,
});

const purchaseSchema = new mongoose.Schema<PurchaseDoc>(
  {
    purchaseNo: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierInvoiceNo: { type: String, default: null },
    date: { type: String, required: true },
    items: { type: [itemSchema], required: true },
    subtotal: int,
    discount: intDefault0,
    vatAmount: intDefault0,
    otherCharges: intDefault0,
    total: int,
    paidAmount: intDefault0,
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    receiveStatus: { type: String, enum: RECEIVE_STATUSES, required: true },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
purchaseSchema.index({ purchaseNo: 1 }, { unique: true });
purchaseSchema.index({ supplier: 1, date: -1 });
purchaseSchema.index({ date: -1 });
purchaseSchema.index({ receiveStatus: 1 });
purchaseSchema.index({ paymentStatus: 1 });

export const Purchase = mongoose.model<PurchaseDoc>('Purchase', purchaseSchema, 'purchases');

/** schema.md §4 goodsReceipts: pending items received later, in parts. */
export interface GoodsReceiptLine {
  itemId: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  qty: number;
}
export interface GoodsReceiptDoc {
  receiptNo: string;
  purchase: mongoose.Types.ObjectId;
  date: string;
  lines: GoodsReceiptLine[];
  status: DocStatus;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const receiptLineSchema = new mongoose.Schema<GoodsReceiptLine>(
  {
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: { ...int, min: 1 },
  },
  { _id: false },
);
const receiptSchema = new mongoose.Schema<GoodsReceiptDoc>(
  {
    receiptNo: { type: String, required: true },
    purchase: { type: mongoose.Schema.Types.ObjectId, ref: 'Purchase', required: true },
    date: { type: String, required: true },
    lines: { type: [receiptLineSchema], required: true },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
receiptSchema.index({ receiptNo: 1 }, { unique: true });
receiptSchema.index({ purchase: 1 });

export const GoodsReceipt = mongoose.model<GoodsReceiptDoc>('GoodsReceipt', receiptSchema, 'goodsReceipts');
