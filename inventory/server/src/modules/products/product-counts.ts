import type { Types } from 'mongoose';
import { Product } from './product.model';

/** Products per category or unit (any status), for the list views and the delete rule. */
export async function countProductsBy(field: 'category' | 'unit'): Promise<Map<string, number>> {
  const rows = await Product.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $group: { _id: `$${field}`, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}
