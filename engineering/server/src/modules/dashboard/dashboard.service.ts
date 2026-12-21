/**
 * The Engineering Admin dashboard (app-flow.md §1.1; owner 2026-12-21): open jobs and challans not
 * yet invoiced, receivables (party balances, overdue invoices, top customers), payables and today's
 * attendance with the approvals waiting. Read only: every figure comes from the cached balances and
 * the documents themselves, so it always matches the lists it links to.
 */
import { lineValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { type DashboardView, OPEN_JOB_STATES } from '@shared/schemas/dashboard';
import { fromPaisa } from '@shared/units';
import { Attendance } from '../attendance/attendance.model';
import { employedOn } from '../attendance/attendance.service';
import { dayKindOf } from '../attendance/day-rules';
import { Challan } from '../challans/challan.model';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import { Customer } from '../customers/customer.model';
import { Employee } from '../employees/employee.model';
import { EngInvoice } from '../eng-invoices/eng-invoice.model';
import { Holiday } from '../holidays/holiday.model';
import { LeaveRequest } from '../leave/leave.model';
import { OpeningBalance } from '../opening/opening.model';
import * as settings from '../settings/settings.service';
import { Supplier } from '../suppliers/supplier.model';

const TOP_CUSTOMERS = 5;

async function jobs(): Promise<DashboardView['jobs']> {
  const states = await CustomerOrder.aggregate<{ _id: string; n: number }>([
    { $match: { status: 'ACTIVE', state: { $in: [...OPEN_JOB_STATES] } } },
    { $group: { _id: '$state', n: { $sum: 1 } } },
  ]);
  const byState = { RECEIVED: 0, PARTLY_DELIVERED: 0, DELIVERED: 0, INVOICED: 0 };
  for (const s of states) {
    if (s._id === 'RECEIVED' || s._id === 'PARTLY_DELIVERED' || s._id === 'DELIVERED' || s._id === 'INVOICED')
      byState[s._id] = s.n;
  }

  // A challan not yet on an invoice is worth its lines at the order's rates: what it will bill.
  const challans = await Challan.find({ status: 'ACTIVE', invoice: null }, { order: 1, lines: 1 }).lean();
  const orders = await CustomerOrder.find(
    { _id: { $in: [...new Set(challans.map((c) => String(c.order)))] } },
    { lines: 1 },
  ).lean();
  const rateOf = new Map(orders.flatMap((o) => o.lines.map((l) => [String(l._id), l.rate] as const)));
  const value = challans.reduce(
    (sum, c) =>
      sum + c.lines.reduce((s, l) => s + lineValue(l.qty, rateOf.get(String(l.orderLineId)) ?? 0), 0),
    0,
  );

  return {
    open: byState.RECEIVED + byState.PARTLY_DELIVERED + byState.DELIVERED + byState.INVOICED,
    byState,
    uninvoicedChallans: { count: challans.length, value: fromPaisa(value) },
  };
}

async function receivables(today: string): Promise<DashboardView['receivables']> {
  const [sum] = await Customer.aggregate<{ total: number; n: number }>([
    { $match: { balance: { $gt: 0 } } },
    { $group: { _id: null, total: { $sum: '$balance' }, n: { $sum: 1 } } },
  ]);
  const [overdue] = await EngInvoice.aggregate<{ amount: number; n: number }>([
    { $match: { status: 'ACTIVE', paymentStatus: { $ne: 'PAID' }, dueDate: { $ne: null, $lt: today } } },
    { $group: { _id: null, amount: { $sum: { $subtract: ['$total', '$paidAmount'] } }, n: { $sum: 1 } } },
  ]);
  const top = await Customer.find({ balance: { $gt: 0 } }, { code: 1, name: 1, balance: 1 })
    .sort({ balance: -1, code: 1 })
    .limit(TOP_CUSTOMERS)
    .lean();
  return {
    total: fromPaisa(sum?.total ?? 0),
    customers: sum?.n ?? 0,
    overdue: { count: overdue?.n ?? 0, amount: fromPaisa(overdue?.amount ?? 0) },
    top: top.map((c) => ({ id: String(c._id), code: c.code, name: c.name, balance: fromPaisa(c.balance) })),
  };
}

async function payables(): Promise<DashboardView['payables']> {
  const [sum] = await Supplier.aggregate<{ total: number; n: number }>([
    { $match: { balance: { $gt: 0 } } },
    { $group: { _id: null, total: { $sum: '$balance' }, n: { $sum: 1 } } },
  ]);
  return { total: fromPaisa(sum?.total ?? 0), suppliers: sum?.n ?? 0 };
}

/** Today for everyone on the books (the same people the daily attendance list shows). */
async function attendance(today: string): Promise<DashboardView['attendance']> {
  const [rules, holiday] = await Promise.all([
    settings.get('attendance'),
    Holiday.findOne({ date: today }, { name: 1 }).lean(),
  ]);
  const dayKind = dayKindOf(today, rules, new Set(holiday ? [today] : []));
  const employees = await Employee.find({ isActive: true, ...employedOn(today) }, { _id: 1 }).lean();
  const days = await Attendance.find(
    { date: today, employee: { $in: employees.map((e) => e._id) } },
    { status: 1 },
  ).lean();
  const counted = (status: string): number => days.filter((d) => d.status === status).length;
  const [pendingCheckIns, pendingLeave] = await Promise.all([
    Attendance.countDocuments({ approval: 'PENDING' }),
    LeaveRequest.countDocuments({ status: 'PENDING' }),
  ]);
  return {
    dayKind,
    holidayName: holiday?.name ?? null,
    employees: employees.length,
    present: counted('PRESENT'),
    late: counted('LATE'),
    absent: counted('ABSENT'),
    onLeave: counted('ON_LEAVE'),
    notCheckedIn: dayKind === 'WORKDAY' ? employees.length - days.length : 0,
    pendingCheckIns,
    pendingLeave,
  };
}

export async function summary(now: Date = new Date()): Promise<DashboardView> {
  const today = todayBizDate(now);
  const [opening, j, r, p, a] = await Promise.all([
    OpeningBalance.findById('singleton', { status: 1 }).lean(),
    jobs(),
    receivables(today),
    payables(),
    attendance(today),
  ]);
  return {
    date: today,
    openingLocked: opening?.status === 'LOCKED',
    jobs: j,
    receivables: r,
    payables: p,
    attendance: a,
  };
}
