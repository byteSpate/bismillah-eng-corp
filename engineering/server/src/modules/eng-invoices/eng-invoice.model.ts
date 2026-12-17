import mongoose from 'mongoose';
import { DOC_STATUSES, ORDER_LINE_TYPES, PAYMENT_STATUSES, type DocStatus, type OrderLineType, type PaymentStatus } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §9 engInvoices [Engineering]: our demand for payment, built from challans (GOODS lines,
 * one per challan line, at the order's rate) and service lines. Money in paisa, qty in milli-units,
 * vatRate in Rate (percent × 100). `paidAmount` / `paymentStatus` are caches payments will keep.
 */
export interface EngInvoiceLine {
  _id: mongoose.Types.ObjectId;
  lineType: OrderLineType;
  orderLineId: mongoose.Types.ObjectId | null;
  challanId: mongoose.Types.ObjectId | null;
  description: string;
  unitLabel: string;
  qty: number;
  rate: number;
  amount: number;
}
export interface EngInvoiceDoc {
  invoiceNo: string;
  order: mongoose.Types.ObjectId;
  customer: mongoose.Types.ObjectId;
  date: string;
  dueDate: string | null;
  challans: mongoose.Types.ObjectId[];
  lines: EngInvoiceLine[];
  subtotal: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  note: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<EngInvoiceLine>({
  lineType: { type: String, enum: ORDER_LINE_TYPES, required: true },
  orderLineId: { type: mongoose.Schema.Types.ObjectId, default: null },
  challanId: { type: mongoose.Schema.Types.ObjectId, default: null },
  description: { type: String, required: true },
  unitLabel: { type: String, required: true },
  qty: { ...int, min: 1 },
  rate: int,
  amount: int,
});

const invoiceSchema = new mongoose.Schema<EngInvoiceDoc>(
  {
    invoiceNo: { type: String, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    date: { type: String, required: true },
    dueDate: { type: String, default: null },
    challans: { type: [mongoose.Schema.Types.ObjectId], ref: 'Challan', default: [] },
    lines: { type: [lineSchema], required: true },
    subtotal: int,
    discount: { ...int, default: 0 },
    vatRate: int,
    vatAmount: int,
    total: int,
    paidAmount: { ...int, default: 0 },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
invoiceSchema.index({ invoiceNo: 1 }, { unique: true });
invoiceSchema.index({ customer: 1, date: -1 });
invoiceSchema.index({ order: 1 });
invoiceSchema.index({ paymentStatus: 1 });

export const EngInvoice = mongoose.model<EngInvoiceDoc>('EngInvoice', invoiceSchema, 'engInvoices');
