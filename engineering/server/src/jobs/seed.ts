import { z } from 'zod';
import { phoneSchema } from '@shared/schemas/common';
import { passwordSchema } from '@shared/schemas/auth';
import { logger } from '../lib/logger';
import { hashPassword } from '../modules/auth/password';
import { ensureDefaults } from '../modules/settings/settings.service';
import { Category } from '../modules/categories/category.model';
import { Challan } from '../modules/challans/challan.model';
import { CustomerOrder } from '../modules/customer-orders/customer-order.model';
import { Bill } from '../modules/bills/bill.model';
import { Payment } from '../modules/payments/payment.model';
import { Asset } from '../modules/assets/asset.model';
import { Employee } from '../modules/employees/employee.model';
import { Holiday } from '../modules/holidays/holiday.model';
import { Attendance, AttendancePunch } from '../modules/attendance/attendance.model';
import { LeaveBalance, LeaveRequest, LeaveType, ensureLeaveTypes } from '../modules/leave/leave.model';
import { Expense, ExpenseCategory, ensureExpenseCategories } from '../modules/expenses/expense.model';
import { PayrollRun, SalaryStructure } from '../modules/payroll/payroll.model';
import { EngInvoice } from '../modules/eng-invoices/eng-invoice.model';
import { Customer } from '../modules/customers/customer.model';
import { StoredFile } from '../modules/files/file.model';
import { LedgerEntry } from '../modules/ledger/ledger-entry.model';
import { Notification } from '../modules/notifications/notification.model';
import { OpeningStockLine } from '../modules/opening/opening.model';
import { Product } from '../modules/products/product.model';
import { StockAdjustment } from '../modules/stock-adjustments/stock-adjustment.model';
import { StockMovement } from '../modules/stock/stock-movement.model';
import { StockReceipt } from '../modules/stock-receipts/stock-receipt.model';
import { Supplier } from '../modules/suppliers/supplier.model';
import { Unit, ensureDefaultUnits } from '../modules/units/unit.model';
import { User } from '../modules/users/user.model';
import { VendorOrder } from '../modules/vendor-orders/vendor-order.model';

const seedEnvSchema = z.object({
  SEED_ADMIN_NAME: z.string().trim().min(1, 'SEED_ADMIN_NAME is required'),
  SEED_ADMIN_PHONE: phoneSchema,
  SEED_ADMIN_PASSWORD: passwordSchema,
});

/**
 * Idempotent: syncs indexes, writes default settings, units, leave types and the Salary expense category, and creates the first Admin if there is no
 * Admin yet. The Admin must change the password at first login.
 */
export async function seed(): Promise<void> {
  await Promise.all([
    User.syncIndexes(),
    Category.syncIndexes(),
    Unit.syncIndexes(),
    Product.syncIndexes(),
    StockMovement.syncIndexes(),
    OpeningStockLine.syncIndexes(),
    StockReceipt.syncIndexes(),
    StockAdjustment.syncIndexes(),
    Notification.syncIndexes(),
    Customer.syncIndexes(),
    Supplier.syncIndexes(),
    LedgerEntry.syncIndexes(),
    CustomerOrder.syncIndexes(),
    Challan.syncIndexes(),
    EngInvoice.syncIndexes(),
    VendorOrder.syncIndexes(),
    Bill.syncIndexes(),
    Payment.syncIndexes(),
    Employee.syncIndexes(),
    Asset.syncIndexes(),
    Holiday.syncIndexes(),
    Attendance.syncIndexes(),
    AttendancePunch.syncIndexes(),
    LeaveType.syncIndexes(),
    LeaveBalance.syncIndexes(),
    LeaveRequest.syncIndexes(),
    SalaryStructure.syncIndexes(),
    PayrollRun.syncIndexes(),
    ExpenseCategory.syncIndexes(),
    Expense.syncIndexes(),
    StoredFile.syncIndexes(),
  ]);
  await ensureDefaults();
  await ensureDefaultUnits();
  await ensureLeaveTypes();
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
