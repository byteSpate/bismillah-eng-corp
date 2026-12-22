import {
  RiArchiveLine,
  RiBarChartBoxLine,
  RiBuilding2Line,
  RiDashboardLine,
  RiErrorWarningLine,
  RiHistoryLine,
  RiInboxArchiveLine,
  RiPercentLine,
  RiReceiptLine,
  RiShoppingBag3Line,
  RiShoppingCartLine,
  RiTruckLine,
  RiUserLine,
  RiUserSettingsLine,
  RiWallet3Line,
  RiArrowGoBackLine,
  RiExchangeLine,
  RiRefund2Line,
  RiAlertLine,
  RiEqualizerLine,
  RiCalendarCheckLine,
  RiPriceTag3Line,
  RiRulerLine,
} from '@remixicon/react';
import type { Role } from '@shared/enums';
import type { Permission } from '@shared/permissions';
import type { NavItem, NavSection } from '@ui';

/**
 * Every Inventory area (app-flow.md §3): its path, the permission its page needs, and its icon.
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
  dashboard: {
    path: '/dashboard',
    title: 'Dashboard',
    permission: 'reports.all',
    icon: RiDashboardLine,
    milestone: 'M6',
  },
  pos: { path: '/pos', title: 'POS', permission: 'sales.create', icon: RiShoppingCartLine, milestone: 'M2' },
  sales: { path: '/sales', title: 'Sales', permission: 'sales.read', icon: RiReceiptLine, milestone: 'M2' },
  todaySales: {
    path: '/sales/today',
    title: "Today's sales",
    permission: 'sales.read',
    icon: RiReceiptLine,
    milestone: 'M2',
  },
  exchanges: {
    path: '/sales/exchanges',
    title: 'Exchanges',
    permission: 'exchanges.create',
    icon: RiExchangeLine,
    milestone: 'M2',
  },
  refunds: {
    path: '/sales/refunds',
    title: 'Refunds',
    permission: 'refunds.request',
    icon: RiRefund2Line,
    milestone: 'M2',
  },
  customers: {
    path: '/customers',
    title: 'Customers',
    permission: 'sales.read',
    icon: RiUserLine,
    milestone: 'M1',
  },
  purchases: {
    path: '/purchases',
    title: 'Purchases',
    permission: 'purchases.read',
    icon: RiShoppingBag3Line,
    milestone: 'M1',
  },
  suppliers: {
    path: '/suppliers',
    title: 'Suppliers',
    permission: 'purchases.read',
    icon: RiTruckLine,
    milestone: 'M1',
  },
  products: { path: '/products', title: 'Products', permission: 'products.read', icon: RiArchiveLine },
  categories: {
    path: '/products/categories',
    title: 'Categories',
    permission: 'products.read',
    icon: RiPriceTag3Line,
  },
  units: { path: '/products/units', title: 'Units', permission: 'products.read', icon: RiRulerLine },
  opening: {
    path: '/stock/opening',
    title: 'Opening balance',
    permission: 'opening.manage',
    icon: RiInboxArchiveLine,
    milestone: 'M1',
  },
  adjust: {
    path: '/stock/adjust',
    title: 'Stock adjustments',
    permission: 'stock.adjust',
    icon: RiEqualizerLine,
    milestone: 'M1',
  },
  damage: {
    path: '/stock/damage',
    title: 'Damage',
    permission: 'damage.manage',
    icon: RiErrorWarningLine,
    milestone: 'M2',
  },
  damageReport: {
    path: '/stock/damage/report',
    title: 'Damage report',
    permission: 'damage.report',
    icon: RiErrorWarningLine,
    milestone: 'M2',
  },
  supplierReturns: {
    path: '/stock/supplier-returns',
    title: 'Supplier returns',
    permission: 'damage.manage',
    icon: RiArrowGoBackLine,
    milestone: 'M2',
  },
  lowStock: {
    path: '/stock/low',
    title: 'Low stock',
    permission: 'products.read',
    icon: RiAlertLine,
    milestone: 'M1',
  },
  expenses: {
    path: '/expenses',
    title: 'Expenses',
    permission: 'expenses.manage',
    icon: RiWallet3Line,
    milestone: 'M6',
  },
  reports: {
    path: '/reports',
    title: 'Reports',
    permission: 'reports.all',
    icon: RiBarChartBoxLine,
    milestone: 'M6',
  },
  dailyReport: {
    path: '/reports/daily',
    title: 'Daily report',
    permission: 'reports.daily',
    icon: RiCalendarCheckLine,
    milestone: 'M6',
  },
  company: {
    path: '/settings/company',
    title: 'Company',
    permission: 'settings.manage',
    icon: RiBuilding2Line,
  },
  users: { path: '/settings/users', title: 'Users', permission: 'users.manage', icon: RiUserSettingsLine },
  vat: { path: '/settings/vat', title: 'VAT', permission: 'settings.manage', icon: RiPercentLine },
  audit: { path: '/audit-log', title: 'Audit log', permission: 'audit.read', icon: RiHistoryLine },
} as const satisfies Record<string, Area>;

export type AreaKey = keyof typeof AREAS;

/** Areas that have a real page; the rest show an empty page until their milestone. */
export const BUILT_AREAS: readonly AreaKey[] = [
  'pos',
  'sales',
  'todaySales',
  'exchanges',
  'refunds',
  'lowStock',
  'purchases',
  'opening',
  'adjust',
  'damage',
  'damageReport',
  'supplierReturns',
  'customers',
  'suppliers',
  'products',
  'categories',
  'units',
  'company',
  'users',
  'vat',
  'audit',
  'expenses',
  'dashboard',
  'reports',
  'dailyReport',
];

/** Areas whose nav link stays highlighted on their sub-pages and detail pages (Products → Categories, a product). */
const PARENT_AREAS: readonly AreaKey[] = ['products', 'customers', 'suppliers', 'purchases', 'sales', 'exchanges', 'refunds', 'damage', 'supplierReturns'];

function item(key: AreaKey, label?: string): NavItem {
  const area: Area = AREAS[key];
  return { to: area.path, label: label ?? area.title, icon: area.icon, end: !PARENT_AREAS.includes(key) };
}

/** Navigation per role, exactly as app-flow.md §3 lists it. */
export const NAV: Record<Role, readonly NavSection[]> = {
  ADMIN: [
    { items: [item('dashboard'), item('pos'), item('sales'), item('customers')] },
    { label: 'Buying', items: [item('purchases'), item('suppliers'), item('products')] },
    {
      label: 'Stock',
      items: [item('opening', 'Opening'), item('adjust', 'Adjust'), item('damage'), item('supplierReturns')],
    },
    { label: 'Money', items: [item('expenses'), item('reports')] },
    { label: 'Settings', items: [item('company'), item('users'), item('vat'), item('audit')] },
  ],
  MANAGER: [
    { items: [item('dashboard'), item('pos'), item('sales'), item('customers')] },
    { label: 'Buying', items: [item('purchases'), item('suppliers'), item('products')] },
    { label: 'Stock', items: [item('damage'), item('supplierReturns'), item('lowStock')] },
    { label: 'Money', items: [item('expenses'), item('reports')] },
  ],
  SHOWROOM_STAFF: [
    {
      items: [
        item('pos'),
        item('todaySales'),
        item('exchanges', 'Exchange'),
        item('customers'),
        item('products'),
        item('damageReport'),
        item('dailyReport'),
      ],
    },
  ],
};

/** Where each role lands after login. */
export const HOME: Record<Role, string> = {
  ADMIN: AREAS.dashboard.path,
  MANAGER: AREAS.dashboard.path,
  SHOWROOM_STAFF: AREAS.pos.path,
};
