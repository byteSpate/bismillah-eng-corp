import mongoose from 'mongoose';
import { DOC_STATUSES, type DocStatus } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §2 stockReceipts [Engineering]: goods into Engineering stock. Qty in milli-units,
 * unitCost in Cost (paisa × 100). `supplier` and `vendorOrder` are set once suppliers and PO issued
 * exist (M4); until then they stay null.
 */
export interface StockReceiptLine {
  _id: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  qty: number;
  unitCost: number;
  vendorOrderLineId: mongoose.Types.ObjectId | null;
}
export interface StockReceiptDoc {
  receiptNo: string;
  date: string;
  supplier: mongoose.Types.ObjectId | null;
  vendorOrder: mongoose.Types.ObjectId | null;
  lines: StockReceiptLine[];
  note: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<StockReceiptLine>({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  qty: { ...int, min: 1 },
  unitCost: int,
  vendorOrderLineId: { type: mongoose.Schema.Types.ObjectId, default: null },
});

const receiptSchema = new mongoose.Schema<StockReceiptDoc>(
  {
    receiptNo: { type: String, required: true },
    date: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
    vendorOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'VendorOrder', default: null },
    lines: { type: [lineSchema], required: true },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
receiptSchema.index({ receiptNo: 1 }, { unique: true });
receiptSchema.index({ date: -1 });
receiptSchema.index({ supplier: 1, date: -1 });
receiptSchema.index({ vendorOrder: 1 });

export const StockReceipt = mongoose.model<StockReceiptDoc>('StockReceipt', receiptSchema, 'stockReceipts');
