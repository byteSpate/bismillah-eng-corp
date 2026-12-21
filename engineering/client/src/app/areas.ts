import {
  RiArchiveLine,
  RiBarChartBoxLine,
  RiBillLine,
  RiBriefcaseLine,
  RiBuilding2Line,
  RiCalendarCheckLine,
  RiCalendarEventLine,
  RiComputerLine,
  RiDashboardLine,
  RiEqualizerLine,
  RiFileList3Line,
  RiFileTextLine,
  RiGroupLine,
  RiHandCoinLine,
  RiHistoryLine,
  RiInboxArchiveLine,
  RiInboxLine,
  RiMoneyDollarCircleLine,
  RiPercentLine,
  RiPriceTag3Line,
  RiRulerLine,
  RiSettings3Line,
  RiShoppingBag3Line,
  RiSurveyLine,
  RiTeamLine,
  RiTimeLine,
  RiTruckLine,
  RiUserLine,
  RiUserSettingsLine,
  RiWallet3Line,
} from '@remixicon/react';
import type { Role } from '@shared/enums';
import type { Permission } from '@shared/permissions';
import type { NavItem, NavSection } from '@ui';

/**
 * Every Engineering area (app-flow.md §3): its path, the permission its page needs, and its icon.
 * The server enforces permissions; this only decides what to show.
 */
export interface Area {
  path: string;
  title: string;
  permission: Permission;
  icon: NavItem['icon'];
  /** Milestone that builds the page (plan.md). Empty pages say so. */
  milestone?: string;
}

export const AREAS = {
  dashboard: { path: '/dashboard', title: 'Dashboard', permission: 'reports.all', icon: RiDashboardLine, milestone: 'M6' },
  // Jobs
  customerOrders: { path: '/jobs/orders', title: 'PO received', permission: 'eng.manage', icon: RiBriefcaseLine, milestone: 'M4' },
  challans: { path: '/jobs/challans', title: 'Challans', permission: 'eng.manage', icon: RiTruckLine, milestone: 'M4' },
  invoices: { path: '/jobs/invoices', title: 'Invoices', permission: 'eng.manage', icon: RiFileTextLine, milestone: 'M4' },
  // Purchasing
  vendorOrders: { path: '/purchasing/orders', title: 'PO issued', permission: 'eng.manage', icon: RiShoppingBag3Line, milestone: 'M4' },
  bills: { path: '/purchasing/bills', title: 'Bills', permission: 'eng.manage', icon: RiBillLine, milestone: 'M4' },
  // Stock
  products: { path: '/stock/products', title: 'Products', permission: 'stock.manage', icon: RiArchiveLine, milestone: 'M4' },
  categories: { path: '/stock/products/categories', title: 'Categories', permission: 'stock.manage', icon: RiPriceTag3Line, milestone: 'M4' },
  units: { path: '/stock/products/units', title: 'Units', permission: 'stock.manage', icon: RiRulerLine, milestone: 'M4' },
  opening: { path: '/stock/opening', title: 'Opening balance', permission: 'stock.manage', icon: RiInboxArchiveLine, milestone: 'M4' },
  receipts: { path: '/stock/receipts', title: 'Stock receipts', permission: 'stock.manage', icon: RiInboxLine, milestone: 'M4' },
  adjust: { path: '/stock/adjust', title: 'Stock adjustments', permission: 'stock.manage', icon: RiEqualizerLine, milestone: 'M4' },
  // Parties and money
  customers: { path: '/customers', title: 'Customers', permission: 'parties.manage', icon: RiUserLine, milestone: 'M4' },
  suppliers: { path: '/suppliers', title: 'Suppliers', permission: 'parties.manage', icon: RiTruckLine, milestone: 'M4' },
  payments: { path: '/payments', title: 'Payments', permission: 'payments.in', icon: RiHandCoinLine, milestone: 'M4' },
  expenses: { path: '/expenses', title: 'Expenses', permission: 'expenses.manage', icon: RiWallet3Line, milestone: 'M6' },
  reports: { path: '/reports', title: 'Reports', permission: 'reports.all', icon: RiBarChartBoxLine, milestone: 'M6' },
  assets: { path: '/assets', title: 'Assets', permission: 'assets.manage', icon: RiComputerLine, milestone: 'M4' },
  // HR (Admin). Employees came forward to M4 so assets can be given to someone (plan.md 2026-12-17).
  employees: { path: '/hr/employees', title: 'Employees', permission: 'attendance.all', icon: RiGroupLine, milestone: 'M4' },
  attendance: { path: '/hr/attendance', title: 'Attendance', permission: 'attendance.all', icon: RiTimeLine, milestone: 'M5' },
  leave: { path: '/hr/leave', title: 'Leave', permission: 'leave.all', icon: RiCalendarCheckLine, milestone: 'M5' },
  holidays: { path: '/hr/holidays', title: 'Holidays', permission: 'attendance.all', icon: RiCalendarEventLine, milestone: 'M5' },
  payroll: { path: '/payroll', title: 'Payroll', permission: 'payroll.manage', icon: RiMoneyDollarCircleLine, milestone: 'M5' },
  // Me and team (app-flow.md §1.1: /me is the Manager and Employee landing page)
  me: { path: '/me', title: 'Me', permission: 'attendance.self', icon: RiUserLine, milestone: 'M5' },
  myAttendance: { path: '/me/attendance', title: 'My attendance', permission: 'attendance.self', icon: RiTimeLine, milestone: 'M5' },
  myLeave: { path: '/me/leave', title: 'My leave', permission: 'leave.self', icon: RiCalendarCheckLine, milestone: 'M5' },
  teamAttendance: { path: '/team/attendance', title: 'Team attendance', permission: 'attendance.team', icon: RiTeamLine, milestone: 'M5' },
  teamLeave: { path: '/team/leave', title: 'Leave approvals', permission: 'leave.team', icon: RiSurveyLine, milestone: 'M5' },
  // Settings
  company: { path: '/settings/company', title: 'Company', permission: 'settings.manage', icon: RiBuilding2Line },
  users: { path: '/settings/users', title: 'Users', permission: 'users.manage', icon: RiUserSettingsLine },
  vat: { path: '/settings/vat', title: 'VAT', permission: 'settings.manage', icon: RiPercentLine },
  attendanceRules: { path: '/settings/attendance', title: 'Attendance rules', permission: 'settings.manage', icon: RiSettings3Line, milestone: 'M5' },
  leaveTypes: { path: '/settings/leave-types', title: 'Leave types', permission: 'settings.manage', icon: RiFileList3Line, milestone: 'M5' },
  audit: { path: '/audit-log', title: 'Audit log', permission: 'audit.read', icon: RiHistoryLine },
} as const satisfies Record<string, Area>;

export type AreaKey = keyof typeof AREAS;

/** Areas that have a real page; the rest show an empty page until their milestone. */
export const BUILT_AREAS: readonly AreaKey[] = ['dashboard', 'customerOrders', 'challans', 'invoices', 'vendorOrders', 'bills', 'products', 'categories', 'units', 'opening', 'receipts', 'adjust', 'customers', 'suppliers', 'payments', 'expenses', 'reports', 'assets', 'employees', 'holidays', 'attendance', 'leave', 'me', 'myAttendance', 'myLeave', 'payroll', 'teamAttendance', 'teamLeave', 'company', 'users', 'vat', 'attendanceRules', 'leaveTypes', 'audit'];

/** Areas whose nav link stays highlighted on their sub-pages and detail pages. */
const PARENT_AREAS: readonly AreaKey[] = ['customerOrders', 'challans', 'invoices', 'vendorOrders', 'bills', 'products', 'receipts', 'adjust', 'customers', 'suppliers', 'payments', 'assets'];

function item(key: AreaKey, label?: string): NavItem {
  const area: Area = AREAS[key];
  return { to: area.path, label: label ?? area.title, icon: area.icon, end: !PARENT_AREAS.includes(key) };
}

/** Navigation per role, exactly as app-flow.md §3 lists it. */
export const NAV: Record<Role, readonly NavSection[]> = {
  ADMIN: [
    { items: [item('dashboard')] },
    { label: 'Jobs', items: [item('customerOrders'), item('challans'), item('invoices')] },
    { label: 'Purchasing', items: [item('vendorOrders'), item('bills')] },
    { label: 'Stock', items: [item('products'), item('opening', 'Opening'), item('receipts', 'Receipts'), item('adjust', 'Adjust')] },
    { label: 'Money', items: [item('customers'), item('suppliers'), item('payments'), item('expenses'), item('reports')] },
    { items: [item('assets')] },
    { label: 'HR', items: [item('employees'), item('attendance'), item('leave'), item('holidays')] },
    { items: [item('payroll')] },
    {
      label: 'Settings',
      items: [item('company'), item('users'), item('vat'), item('attendanceRules'), item('leaveTypes'), item('audit')],
    },
  ],
  MANAGER: [
    { label: 'Me', items: [item('myAttendance', 'Attendance'), item('myLeave', 'Leave')] },
    { label: 'Team', items: [item('teamAttendance', 'Attendance'), item('teamLeave')] },
  ],
  EMPLOYEE: [{ label: 'Me', items: [item('myAttendance', 'Attendance'), item('myLeave', 'Leave')] }],
};

/** Where each role lands after login. */
export const HOME: Record<Role, string> = {
  ADMIN: AREAS.dashboard.path,
  MANAGER: AREAS.me.path,
  EMPLOYEE: AREAS.me.path,
};
