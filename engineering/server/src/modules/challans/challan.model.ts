import mongoose from 'mongoose';
import { DOC_STATUSES, type DocStatus } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §9 challans [Engineering]: goods delivered against a customer order. Qty in milli-units,
 * unitCost in Cost (paisa × 100): the product's avgCost when the challan was saved. `invoice` is set
 * once the challan is on an invoice (built next) and blocks a void.
 */
export interface ChallanLine {
  _id: mongoose.Types.ObjectId;
  orderLineId: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  productCode: string;
  productName: string;
  qty: number;
  unitCost: number;
}
export interface ChallanDoc {
  challanNo: string;
  order: mongoose.Types.ObjectId;
  customer: mongoose.Types.ObjectId;
  date: string;
  deliveryAddress: string | null;
  receivedByName: string | null;
  vehicleNo: string | null;
  lines: ChallanLine[];
  invoice: mongoose.Types.ObjectId | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;

const lineSchema = new mongoose.Schema<ChallanLine>({
  orderLineId: { type: mongoose.Schema.Types.ObjectId, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productCode: { type: String, required: true },
  productName: { type: String, required: true },
  qty: { ...int, min: 1 },
  unitCost: int,
});

const challanSchema = new mongoose.Schema<ChallanDoc>(
  {
    challanNo: { type: String, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    date: { type: String, required: true },
    deliveryAddress: { type: String, default: null },
    receivedByName: { type: String, default: null },
    vehicleNo: { type: String, default: null },
    lines: { type: [lineSchema], required: true },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'EngInvoice', default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
challanSchema.index({ challanNo: 1 }, { unique: true });
challanSchema.index({ order: 1 });
challanSchema.index({ customer: 1, date: -1 });
challanSchema.index({ invoice: 1 });

export const Challan = mongoose.model<ChallanDoc>('Challan', challanSchema, 'challans');
