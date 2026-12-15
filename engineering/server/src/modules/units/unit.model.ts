import mongoose from 'mongoose';
import { CASE_INSENSITIVE } from '../../lib/errors';

export interface UnitDoc {
  name: string;
  shortName: string;
  /** false: quantities must be whole (multiples of 1000 milli-units). */
  allowDecimals: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const unitSchema = new mongoose.Schema<UnitDoc>(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true },
    allowDecimals: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);
unitSchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });
unitSchema.index({ shortName: 1 }, { unique: true, collation: CASE_INSENSITIVE });

export const Unit = mongoose.model<UnitDoc>('Unit', unitSchema, 'units');

/** Units created by the seed (app-flow.md §4.1: "pre-seeded common units"). */
export const DEFAULT_UNITS: readonly Pick<UnitDoc, 'name' | 'shortName' | 'allowDecimals'>[] = [
  { name: 'Piece', shortName: 'pcs', allowDecimals: false },
  { name: 'Box', shortName: 'box', allowDecimals: false },
  { name: 'Set', shortName: 'set', allowDecimals: false },
  { name: 'Pair', shortName: 'pair', allowDecimals: false },
  { name: 'Roll', shortName: 'roll', allowDecimals: false },
  { name: 'Coil', shortName: 'coil', allowDecimals: false },
  { name: 'Packet', shortName: 'pkt', allowDecimals: false },
  { name: 'Metre', shortName: 'm', allowDecimals: true },
  { name: 'Foot', shortName: 'ft', allowDecimals: true },
  { name: 'Kilogram', shortName: 'kg', allowDecimals: true },
  { name: 'Litre', shortName: 'L', allowDecimals: true },
];

export async function ensureDefaultUnits(): Promise<void> {
  for (const u of DEFAULT_UNITS) {
    await Unit.updateOne(
      { name: u.name },
      { $setOnInsert: u },
      { upsert: true, collation: CASE_INSENSITIVE },
    );
  }
}
