import { z } from 'zod';
import { phoneSchema } from '@shared/schemas/common';
import { passwordSchema } from '@shared/schemas/auth';
import { logger } from '../lib/logger';
import { hashPassword } from '../modules/auth/password';
import { ensureDefaults } from '../modules/settings/settings.service';
import { Category } from '../modules/categories/category.model';
import { Customer } from '../modules/customers/customer.model';
import { LedgerEntry } from '../modules/ledger/ledger-entry.model';
import { Notification } from '../modules/notifications/notification.model';
import { OpeningStockLine } from '../modules/opening/opening.model';
import { Payment } from '../modules/payments/payment.model';
import { GoodsReceipt, Purchase } from '../modules/purchases/purchase.model';
import { Sale } from '../modules/sales/sale.model';
import { Damage } from '../modules/damages/damage.model';
import { Exchange } from '../modules/exchanges/exchange.model';
import { Expense, ExpenseCategory, ensureExpenseCategories } from '../modules/expenses/expense.model';
import { Refund } from '../modules/refunds/refund.model';
import { StockMovement } from '../modules/stock/stock-movement.model';
import { Supplier } from '../modules/suppliers/supplier.model';
import { Product } from '../modules/products/product.model';
import { Unit, ensureDefaultUnits } from '../modules/units/unit.model';
import { User } from '../modules/users/user.model';

const seedEnvSchema = z.object({
  SEED_ADMIN_NAME: z.string().trim().min(1, 'SEED_ADMIN_NAME is required'),
  SEED_ADMIN_PHONE: phoneSchema,
  SEED_ADMIN_PASSWORD: passwordSchema,
});

/**
 * Idempotent: syncs indexes, writes default settings, units and expense categories, and creates the first Admin if there is no
 * Admin yet. The Admin must change the password at first login.
 */
export async function seed(): Promise<void> {
  await Promise.all([User.syncIndexes(), Category.syncIndexes(), Unit.syncIndexes(), Product.syncIndexes(), Customer.syncIndexes(), Supplier.syncIndexes(), StockMovement.syncIndexes(), LedgerEntry.syncIndexes(), Notification.syncIndexes(), OpeningStockLine.syncIndexes(), Purchase.syncIndexes(), GoodsReceipt.syncIndexes(), Payment.syncIndexes(), Sale.syncIndexes(), Damage.syncIndexes(), Exchange.syncIndexes(), Refund.syncIndexes(), ExpenseCategory.syncIndexes(), Expense.syncIndexes()]);
  await ensureDefaults();
  await ensureDefaultUnits();
  await ensureExpenseCategories();
  if (await User.exists({ role: 'ADMIN' })) {
    logger().info('seed: an Admin already exists; no user created');
    return;
  }
  const parsed = seedEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`seed: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  }
  const { SEED_ADMIN_NAME, SEED_ADMIN_PHONE, SEED_ADMIN_PASSWORD } = parsed.data;
  await User.create({
    name: SEED_ADMIN_NAME,
    phone: SEED_ADMIN_PHONE,
    role: 'ADMIN',
    passwordHash: await hashPassword(SEED_ADMIN_PASSWORD),
    mustChangePassword: true,
  });
  logger().info({ phone: SEED_ADMIN_PHONE }, 'seed: first Admin created');
}
