import mongoose from 'mongoose';
import { ASSET_STATUSES, ASSET_TYPES, type AssetStatus, type AssetType } from '@shared/enums';

/**
 * schema.md §9 assets (no purchase date, price or supplier, FR-B3-03). `holder` is set exactly when
 * `status` is IN_USE, and matches the one open `history` entry (integrity rule 6).
 */
export interface AssetHistoryEntry {
  employee: mongoose.Types.ObjectId;
  from: string;
  to: string | null;
  note: string | null;
}
export interface AssetDoc {
  tagNo: string;
  name: string;
  nameLower: string;
  type: AssetType;
  serialNo: string | null;
  status: AssetStatus;
  holder: mongoose.Types.ObjectId | null;
  heldSince: string | null;
  history: AssetHistoryEntry[];
  notes: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const historySchema = new mongoose.Schema<AssetHistoryEntry>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    from: { type: String, required: true },
    to: { type: String, default: null },
    note: { type: String, default: null },
  },
  { _id: false },
);

const assetSchema = new mongoose.Schema<AssetDoc>(
  {
    tagNo: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    type: { type: String, enum: ASSET_TYPES, required: true },
    serialNo: { type: String, default: null },
    status: { type: String, enum: ASSET_STATUSES, default: 'IN_STORE' },
    holder: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    heldSince: { type: String, default: null },
    history: { type: [historySchema], default: [] },
    notes: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
assetSchema.index({ tagNo: 1 }, { unique: true });
assetSchema.index({ type: 1, status: 1 });
assetSchema.index({ holder: 1 });
assetSchema.index({ nameLower: 1 });

export const Asset = mongoose.model<AssetDoc>('Asset', assetSchema, 'assets');
