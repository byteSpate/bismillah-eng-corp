import mongoose from 'mongoose';
import {
  DOC_STATUSES,
  ORDER_KINDS,
  ORDER_LINE_TYPES,
  ORDER_STATES,
  type DocStatus,
  type OrderKind,
  type OrderLineType,
  type OrderState,
} from '@shared/enums';

/**
 * schema.md §9 customerOrders [Engineering]: a PO received from a customer, or a direct job.
 * Qty in milli-units, money in paisa. `deliveredQty` / `invoicedQty` are caches that challans and
 * invoices keep; `state` is derived from them (FR-B1-07).
 */
export interface CustomerOrderLine {
  _id: mongoose.Types.ObjectId;
  lineType: OrderLineType;
  product: mongoose.Types.ObjectId | null;
  productCode: string | null;
  productName: string | null;
  description: string;
  unitLabel: string;
  qty: number;
  rate: number;
  amount: number;
  deliveredQty: number;
  invoicedQty: number;
}
export interface CustomerOrderDoc {
  orderNo: string;
  kind: OrderKind;
  customerPoNo: string | null;
  poDate: string | null;
  customer: mongoose.Types.ObjectId;
  title: string;
  siteAddress: string | null;
  deliveryDate: string | null;
  lines: CustomerOrderLine[];
  subtotal: number;
  state: OrderState;
  attachments: mongoose.Types.ObjectId[];
  note: string | null;
  status: DocStatus;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<CustomerOrderLine>({
  lineType: { type: String, enum: ORDER_LINE_TYPES, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  productCode: { type: String, default: null },
  productName: { type: String, default: null },
  description: { type: String, required: true },
  unitLabel: { type: String, required: true },
  qty: { ...int, min: 1 },
  rate: int,
  amount: int,
  deliveredQty: { ...int, default: 0 },
  invoicedQty: { ...int, default: 0 },
});

const orderSchema = new mongoose.Schema<CustomerOrderDoc>(
  {
    orderNo: { type: String, required: true },
    kind: { type: String, enum: ORDER_KINDS, required: true },
    customerPoNo: { type: String, default: null },
    poDate: { type: String, default: null },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    title: { type: String, required: true },
    siteAddress: { type: String, default: null },
    deliveryDate: { type: String, default: null },
    lines: { type: [lineSchema], required: true },
    subtotal: int,
    state: { type: String, enum: ORDER_STATES, default: 'RECEIVED' },
    attachments: { type: [mongoose.Schema.Types.ObjectId], ref: 'File', default: [] },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
orderSchema.index({ orderNo: 1 }, { unique: true });
// A customer's PO number is used once (app-flow.md §5.1); direct jobs have none.
orderSchema.index({ customer: 1, customerPoNo: 1 }, { unique: true, partialFilterExpression: { kind: 'PO' } });
orderSchema.index({ state: 1 });
orderSchema.index({ customer: 1, createdAt: -1 });

export const CustomerOrder = mongoose.model<CustomerOrderDoc>('CustomerOrder', orderSchema, 'customerOrders');
