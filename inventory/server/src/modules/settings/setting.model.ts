import mongoose from 'mongoose';

/** One document per key; the value is validated by the zod schema for that key (@shared/schemas/settings). */
export interface SettingDoc {
  _id: string;
  value: unknown;
  updatedBy: mongoose.Types.ObjectId | null;
}

const settingSchema = new mongoose.Schema<SettingDoc>(
  {
    _id: { type: String, required: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);

export const Setting = mongoose.model<SettingDoc>('Setting', settingSchema, 'settings');
