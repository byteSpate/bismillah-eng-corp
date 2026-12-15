import { fromMilli } from '@shared/units';
import { logger } from '../lib/logger';
import { Notification } from '../modules/notifications/notification.model';
import { findDrift, type StockDrift } from '../modules/stock/stock.service';
import { User } from '../modules/users/user.model';

/**
 * Nightly (architecture.md §6): checks every product counter against the sum of its movements
 * (schema.md §12 rule 1, prd.md SC-1). On drift it logs each mismatch and notifies every active Admin.
 */
export async function stockIntegrity(): Promise<StockDrift[]> {
  const drift = await findDrift();
  if (drift.length === 0) {
    logger().info('stock:integrity no drift');
    return drift;
  }
  for (const d of drift) logger().error(d, 'stock:integrity drift');
  const admins = await User.find({ role: 'ADMIN', isActive: true }, { _id: 1 }).lean();
  const listed = drift
    .slice(0, 10)
    .map((d) => `${d.code} (${d.bucket === 'SALEABLE' ? 'stock' : 'damaged'}): shows ${fromMilli(d.counter)}, movements add up to ${fromMilli(d.movements)}`)
    .join('\n');
  await Notification.insertMany(
    admins.map((a) => ({
      user: a._id,
      kind: 'STOCK_DRIFT',
      title: `Stock check found ${drift.length} mismatch${drift.length === 1 ? '' : 'es'}`,
      body: drift.length > 10 ? `${listed}\n…and ${drift.length - 10} more` : listed,
      link: '/products',
    })),
  );
  return drift;
}
