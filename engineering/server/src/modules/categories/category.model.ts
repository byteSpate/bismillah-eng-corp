import mongoose from 'mongoose';
import { CASE_INSENSITIVE } from '../../lib/errors';

export interface CategoryDoc {
  name: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new mongoose.Schema<CategoryDoc>(
  {
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);
categorySchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });

export const Category = mongoose.model<CategoryDoc>('Category', categorySchema, 'categories');
