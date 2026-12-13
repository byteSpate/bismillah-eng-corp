import mongoose from 'mongoose';
import { DOC_STATUSES, PAYMENT_STATUSES, PRICE_TIERS, type DocStatus, type PaymentStatus, type PriceTier } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../purchases/purchase.model';

const int = { type: Number, required: true, min: 0, validate: Number.isSafeInteger } as const;
const intDefault0 = { type: Number, default: 0, min: 0, validate: Number.isSafeInteger } as const;

/** schema.md §5 sales. Money in paisa, quantities in milli-units, unitCost in Cost (paisa × 100). */
export interface SaleItem {
  _id: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  qty: number;
  listPrice: number;
  unitPrice: number;
  priceOverridden: boolean;
  discount: number;
  lineTotal: number;
  /** avgCost when sold (COGS). */
  unitCost: number;
  returnedQty: number;
}
export interface SaleDoc {
  saleNo: string;
  date: string;
  customer: mongoose.Types.ObjectId | null;
  walkIn: { name: string | null; phone: string | null };
  priceTier: PriceTier;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  extraCharges: number;
  total: number;
  costTotal: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  note: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new mongoose.Schema<SaleItem>({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  qty: { ...int, min: 1 },
  listPrice: int,
  unitPrice: int,
  priceOverridden: { type: Boolean, default: false },
  discount: intDefault0,
  lineTotal: int,
  unitCost: int,
  returnedQty: intDefault0,
});

const saleSchema = new mongoose.Schema<SaleDoc>(
  {
    saleNo: { type: String, required: true },
    date: { type: String, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    walkIn: {
      name: { type: String, default: null },
      phone: { type: String, default: null },
    },
    priceTier: { type: String, enum: PRICE_TIERS, required: true },
    items: { type: [itemSchema], required: true },
    subtotal: int,
    discount: intDefault0,
    vatRate: intDefault0,
    vatAmount: intDefault0,
    extraCharges: intDefault0,
    total: int,
    costTotal: int,
    paidAmount: intDefault0,
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { collection: 'sales', timestamps: true },
);
saleSchema.index({ saleNo: 1 }, { unique: true });
saleSchema.index({ date: -1, status: 1 });
saleSchema.index({ customer: 1, date: -1 });
saleSchema.index({ paymentStatus: 1 });
saleSchema.index({ createdBy: 1, date: -1 });
saleSchema.index({ 'items.product': 1 });

export const Sale = mongoose.model<SaleDoc>('Sale', saleSchema);
