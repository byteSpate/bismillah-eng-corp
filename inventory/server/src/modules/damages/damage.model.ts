import mongoose from 'mongoose';
import { DAMAGE_SOURCES, DAMAGE_STATES, DAMAGE_TYPES, DOC_STATUSES, type DamageSource, type DamageState, type DamageType, type DocStatus } from '@shared/enums';

/**
 * schema.md §7 damages: one damage record. Quantities in milli-units, `unitCost` in cost units
 * (paisa × 100) at the product's average cost when reported. `returnedQty` is a cache that supplier
 * returns raise. `decision` records the Admin write-off or restore.
 */
export interface DamageDecision {
  by: mongoose.Types.ObjectId;
  at: Date;
  note: string | null;
}
export interface DamageDoc {
  damageNo: string;
  date: string;
  product: mongoose.Types.ObjectId;
  qty: number;
  type: DamageType;
  reason: string;
  source: DamageSource;
  exchange: mongoose.Types.ObjectId | null;
  supplier: mongoose.Types.ObjectId | null;
  unitCost: number;
  returnedQty: number;
  state: DamageState;
  decision: DamageDecision | null;
  status: DocStatus;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const int = (min = 0) => ({ type: Number, required: true, min, validate: Number.isSafeInteger });

const decisionSchema = new mongoose.Schema<DamageDecision>(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
    note: { type: String, default: null },
  },
  { _id: false },
);

const damageSchema = new mongoose.Schema<DamageDoc>(
  {
    damageNo: { type: String, required: true },
    date: { type: String, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: int(1),
    type: { type: String, enum: DAMAGE_TYPES, required: true },
    reason: { type: String, required: true },
    source: { type: String, enum: DAMAGE_SOURCES, required: true },
    exchange: { type: mongoose.Schema.Types.ObjectId, ref: 'Exchange', default: null },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
    unitCost: int(),
    returnedQty: { ...int(), default: 0 },
    state: { type: String, enum: DAMAGE_STATES, default: 'HELD' },
    decision: { type: decisionSchema, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
damageSchema.index({ damageNo: 1 }, { unique: true });
damageSchema.index({ date: -1 });
damageSchema.index({ product: 1 });
damageSchema.index({ state: 1 });

export const Damage = mongoose.model<DamageDoc>('Damage', damageSchema, 'damages');
