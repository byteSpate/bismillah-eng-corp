import mongoose from 'mongoose';
import { ORDER_LINE_TYPES, VENDOR_ORDER_STATES, type OrderLineType, type VendorOrderState } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §9 vendorOrders [Engineering]: a PO issued to a supplier or subcontractor. No stock or
 * money effect. `billedQty` (bills) and `receivedQty` (stock receipts) are caches kept by those
 * documents inside their transactions; the ISSUED / PARTLY_BILLED / BILLED state follows `billedQty`.
 */
export interface VendorOrderLine {
  _id: mongoose.Types.ObjectId;
  lineType: OrderLineType;
  product: mongoose.Types.ObjectId | null;
  description: string;
  unitLabel: string;
  qty: number;
  rate: number;
  amount: number;
  billedQty: number;
  receivedQty: number;
}
export interface VendorOrderDoc {
  poNo: string;
  supplier: mongoose.Types.ObjectId;
  order: mongoose.Types.ObjectId | null;
  date: string;
  expectedDate: string | null;
  lines: VendorOrderLine[];
  subtotal: number;
  vatAmount: number;
  total: number;
  terms: string | null;
  state: VendorOrderState;
  issuedAt: Date | null;
  /** Set when cancelled. */
  cancel: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<VendorOrderLine>({
  lineType: { type: String, enum: ORDER_LINE_TYPES, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  description: { type: String, required: true },
  unitLabel: { type: String, required: true },
  qty: { ...int, min: 1 },
  rate: int,
  amount: int,
  billedQty: { ...int, default: 0 },
  receivedQty: { ...int, default: 0 },
});

const vendorOrderSchema = new mongoose.Schema<VendorOrderDoc>(
  {
    poNo: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', default: null },
    date: { type: String, required: true },
    expectedDate: { type: String, default: null },
    lines: { type: [lineSchema], required: true },
    subtotal: int,
    vatAmount: { ...int, default: 0 },
    total: int,
    terms: { type: String, default: null },
    state: { type: String, enum: VENDOR_ORDER_STATES, default: 'DRAFT' },
    issuedAt: { type: Date, default: null },
    cancel: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
vendorOrderSchema.index({ poNo: 1 }, { unique: true });
vendorOrderSchema.index({ supplier: 1, date: -1 });
vendorOrderSchema.index({ state: 1 });
vendorOrderSchema.index({ order: 1 });

export const VendorOrder = mongoose.model<VendorOrderDoc>('VendorOrder', vendorOrderSchema, 'vendorOrders');

/** ISSUED until something is billed, PARTLY_BILLED, then BILLED when every line is billed in full. */
export function billedState(lines: readonly Pick<VendorOrderLine, 'qty' | 'billedQty'>[]): VendorOrderState {
  if (lines.every((l) => l.billedQty >= l.qty)) return 'BILLED';
  return lines.some((l) => l.billedQty > 0) ? 'PARTLY_BILLED' : 'ISSUED';
}
