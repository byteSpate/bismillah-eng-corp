import mongoose from 'mongoose';

/**
 * schema.md §2. Money in paisa, Qty in milli-units, Cost in paisa × 100.
 * stockQty, damagedQty and avgCost are caches that only StockService writes.
 */
export interface ProductDoc {
  code: string;
  name: string;
  nameLower: string;
  category: mongoose.Types.ObjectId;
  unit: mongoose.Types.ObjectId;
  buyPrice: number;
  shopPrice: number;
  wholesalePrice: number;
  minStock: number;
  stockQty: number;
  damagedQty: number;
  avgCost: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const int = { type: Number, required: true, validate: Number.isSafeInteger, min: 0 } as const;

const productSchema = new mongoose.Schema<ProductDoc>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', required: true },
    buyPrice: int,
    shopPrice: int,
    wholesalePrice: int,
    minStock: { ...int, default: 0 },
    stockQty: { ...int, default: 0 },
    damagedQty: { ...int, default: 0 },
    avgCost: { ...int, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);
productSchema.index({ code: 1 }, { unique: true });
productSchema.index({ nameLower: 1 });
productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ isActive: 1, stockQty: 1 });

export const Product = mongoose.model<ProductDoc>('Product', productSchema, 'products');

export function nameLowerOf(name: string): string {
  return name.trim().toLowerCase();
}
