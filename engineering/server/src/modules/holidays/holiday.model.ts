import mongoose from 'mongoose';

/** schema.md §10 holidays: one per date. Attendance marks these days Holiday; leave skips them unless the type counts them. */
export interface HolidayDoc {
  date: string;
  name: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const holidaySchema = new mongoose.Schema<HolidayDoc>(
  {
    date: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
holidaySchema.index({ date: 1 }, { unique: true });

export const Holiday = mongoose.model<HolidayDoc>('Holiday', holidaySchema, 'holidays');
