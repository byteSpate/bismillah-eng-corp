import mongoose from 'mongoose';
import { DOC_STATUSES, SUPPLIER_RETURN_RESOLUTIONS, SUPPLIER_RETURN_STATES, type DocStatus, type SupplierReturnResolution, type SupplierReturnState } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../purchases/purchase.model';

/**
 * schema.md §7 supplierReturns: held damage sent back to a supplier. Quantities in milli-units,
 * `unitCost` in cost units (the damage record's), money in paisa. A REPLACE line's qty is settled
 * by replacements received (`replacedQty`) or switched to credit (`creditedQty`); a CREDIT line is
 * credited in full when saved. `settlements` keeps each receipt or switch for the history.
 */
export interface SupplierReturnLine {
  _id: mongoose.Types.ObjectId;
  damage: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  qty: number;
  unitCost: number;
  resolution: SupplierReturnResolution;
  creditAmount: number;
  replacedQty: number;
  creditedQty: number;
}
export interface SupplierReturnSettlement {
  kind: 'REPLACEMENT' | 'CREDIT';
  date: string;
  lines: { damage: mongoose.Types.ObjectId; qty: number; amount: number }[];
  note: string | null;
  by: mongoose.Types.ObjectId | null;
  at: Date;
}
export interface SupplierReturnDoc {
  returnNo: string;
  supplier: mongoose.Types.ObjectId;
  date: string;
  lines: SupplierReturnLine[];
  creditAmount: number;
  state: SupplierReturnState;
  settlements: SupplierReturnSettlement[];
  note: string | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = (min = 0) => ({ type: Number, required: true, min, validate: Number.isSafeInteger });

const lineSchema = new mongoose.Schema<SupplierReturnLine>({
  damage: { type: mongoose.Schema.Types.ObjectId, ref: 'Damage', required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  qty: int(1),
  unitCost: int(),
  resolution: { type: String, enum: SUPPLIER_RETURN_RESOLUTIONS, required: true },
  creditAmount: { ...int(), default: 0 },
  replacedQty: { ...int(), default: 0 },
  creditedQty: { ...int(), default: 0 },
});

const settlementLineSchema = new mongoose.Schema(
  { damage: { type: mongoose.Schema.Types.ObjectId, ref: 'Damage', required: true }, qty: int(1), amount: { ...int(), default: 0 } },
  { _id: false },
);
const settlementSchema = new mongoose.Schema<SupplierReturnSettlement>(
  {
    kind: { type: String, enum: ['REPLACEMENT', 'CREDIT'], required: true },
    date: { type: String, required: true },
    lines: { type: [settlementLineSchema], required: true },
    note: { type: String, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const supplierReturnSchema = new mongoose.Schema<SupplierReturnDoc>(
  {
    returnNo: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    date: { type: String, required: true },
    lines: { type: [lineSchema], required: true },
    creditAmount: { ...int(), default: 0 },
    state: { type: String, enum: SUPPLIER_RETURN_STATES, default: 'SENT' },
    settlements: { type: [settlementSchema], default: [] },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
supplierReturnSchema.index({ returnNo: 1 }, { unique: true });
supplierReturnSchema.index({ supplier: 1, date: -1 });
supplierReturnSchema.index({ date: -1 });

export const SupplierReturn = mongoose.model<SupplierReturnDoc>('SupplierReturn', supplierReturnSchema, 'supplierReturns');
