/**
 * Excel and PDF for the Engineering reports (trd.md §5.7, NFR-5). Excel streams the full rows with
 * numeric money and quantity cells; the A4 PDF carries the same table and its totals.
 */
import type { Response } from 'express';
import { formatBizDate } from '@shared/dates';
import {
  ENG_REPORT_LABELS,
  type ChallanCostReport,
  type EngReport,
  type ExpensesReport,
  type PartyDuesReport,
  type ProfitLossReport,
  type ReportRange,
  type StockReport,
} from '@shared/schemas/reports';
import { toPaisa } from '@shared/units';
import { type SheetColumn, type SheetRow, type SheetSpec, writeWorkbook } from '../../lib/excel/workbook';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';
import * as reports from './reports.service';

const money = (value: string): string => pdfMoney(toPaisa(value));

interface Layout {
  sheets: SheetSpec[];
  pdf: (kit: PdfKit) => void;
}

function partyLayout(r: PartyDuesReport, party: 'Customer' | 'Supplier'): Layout {
  const charged = party === 'Customer' ? 'Invoiced' : 'Billed';
  const columns: SheetColumn[] = [
    { header: 'Code', key: 'code', width: 14 },
    { header: party, key: 'name', width: 30 },
    { header: 'Opening', key: 'opening', kind: 'money' },
    { header: charged, key: 'charged', kind: 'money' },
    { header: 'Paid', key: 'paid', kind: 'money' },
    { header: 'Closing', key: 'closing', kind: 'money' },
  ];
  const total: SheetRow = { code: '', name: 'Total', ...r.totals };
  return {
    sheets: [{ name: party === 'Customer' ? 'Receivables' : 'Payables', columns, rows: [...r.rows, total] }],
    pdf: (kit) => {
      kit.table(
        [
          { header: 'Code', width: 1.6 },
          { header: party, width: 3.4 },
          { header: 'Opening', width: 1.6, align: 'right' },
          { header: charged, width: 1.6, align: 'right' },
          { header: 'Paid', width: 1.6, align: 'right' },
          { header: 'Closing', width: 1.6, align: 'right' },
        ],
        r.rows.map((x) => [
          x.code,
          x.name,
          money(x.opening),
          money(x.charged),
          money(x.paid),
          money(x.closing),
        ]),
      );
      kit.totals([
        { label: 'Opening', value: money(r.totals.opening) },
        { label: charged, value: money(r.totals.charged) },
        { label: 'Paid', value: money(r.totals.paid) },
        { label: 'Closing', value: money(r.totals.closing), strong: true },
      ]);
    },
  };
}

function expensesLayout(r: ExpensesReport): Layout {
  const categoryColumns: SheetColumn[] = [
    { header: 'Category', key: 'name', width: 28 },
    { header: 'Count', key: 'count', kind: 'integer', width: 10 },
    { header: 'Amount', key: 'amount', kind: 'money' },
  ];
  const rowColumns: SheetColumn[] = [
    { header: 'No.', key: 'expenseNo', width: 18 },
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Category', key: 'category', width: 24 },
    { header: 'Method', key: 'method', width: 14 },
    { header: 'Note', key: 'note', width: 36 },
    { header: 'Amount', key: 'amount', kind: 'money' },
  ];
  return {
    sheets: [
      {
        name: 'By category',
        columns: categoryColumns,
        rows: [...r.byCategory, { name: 'Total', amount: r.total }],
      },
      { name: 'Expenses', columns: rowColumns, rows: r.rows },
    ],
    pdf: (kit) => {
      kit.table(
        [
          { header: 'Category', width: 5 },
          { header: 'Count', width: 1.2, align: 'right' },
          { header: 'Amount', width: 2, align: 'right' },
        ],
        r.byCategory.map((c) => [c.name, String(c.count), money(c.amount)]),
      );
      kit.table(
        [
          { header: 'No.', width: 2.2 },
          { header: 'Date', width: 1.5 },
          { header: 'Category', width: 2.2 },
          { header: 'Method', width: 1.5 },
          { header: 'Note', width: 3 },
          { header: 'Amount', width: 1.8, align: 'right' },
        ],
        r.rows.map((x) => [
          x.expenseNo,
          formatBizDate(x.date),
          x.category,
          x.method,
          x.note ?? '',
          money(x.amount),
        ]),
      );
      kit.totals([{ label: 'Total', value: money(r.total), strong: true }]);
    },
  };
}

function challanLayout(r: ChallanCostReport): Layout {
  const columns: SheetColumn[] = [
    { header: 'Challan', key: 'challanNo', width: 18 },
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Customer', key: 'customer', width: 28 },
    { header: 'Job', key: 'order', width: 18 },
    { header: 'Invoice', key: 'invoiceNo', width: 18 },
    { header: 'Cost', key: 'cost', kind: 'money' },
  ];
  const rows: SheetRow[] = r.rows.map((x) => ({
    challanNo: x.challanNo,
    date: x.date,
    customer: x.customer.name,
    order: x.order.orderNo,
    invoiceNo: x.invoiceNo ?? '',
    cost: x.cost,
  }));
  return {
    sheets: [{ name: 'Challan cost', columns, rows: [...rows, { challanNo: 'Total', cost: r.total }] }],
    pdf: (kit) => {
      kit.table(
        [
          { header: 'Challan', width: 2.2 },
          { header: 'Date', width: 1.5 },
          { header: 'Customer', width: 3 },
          { header: 'Job', width: 2 },
          { header: 'Invoice', width: 2 },
          { header: 'Cost', width: 1.8, align: 'right' },
        ],
        r.rows.map((x) => [
          x.challanNo,
          formatBizDate(x.date),
          x.customer.name,
          x.order.orderNo,
          x.invoiceNo ?? 'Not invoiced',
          money(x.cost),
        ]),
      );
      kit.totals([{ label: 'Total cost', value: money(r.total), strong: true }]);
    },
  };
}

function stockLayout(r: StockReport): Layout {
  const columns: SheetColumn[] = [
    { header: 'Code', key: 'code', width: 14 },
    { header: 'Product', key: 'name', width: 30 },
    { header: 'Unit', key: 'unit', width: 8 },
    { header: 'Opening', key: 'opening', kind: 'qty', width: 12 },
    { header: 'In', key: 'in', kind: 'qty', width: 12 },
    { header: 'Out', key: 'out', kind: 'qty', width: 12 },
    { header: 'Closing', key: 'closing', kind: 'qty', width: 12 },
    { header: 'Avg cost', key: 'avgCost', kind: 'money', width: 12 },
    { header: 'Value', key: 'value', kind: 'money' },
  ];
  return {
    sheets: [{ name: 'Stock', columns, rows: [...r.rows, { code: 'Total', value: r.totalValue }] }],
    pdf: (kit) => {
      kit.table(
        [
          { header: 'Code', width: 1.6 },
          { header: 'Product', width: 3 },
          { header: 'Opening', width: 1.3, align: 'right' },
          { header: 'In', width: 1.3, align: 'right' },
          { header: 'Out', width: 1.3, align: 'right' },
          { header: 'Closing', width: 1.5, align: 'right' },
          { header: 'Value', width: 1.8, align: 'right' },
        ],
        r.rows.map((x) => [
          x.code,
          x.name,
          x.opening,
          x.in,
          x.out,
          `${x.closing} ${x.unit}`.trim(),
          money(x.value),
        ]),
      );
      kit.totals([{ label: 'Stock value', value: money(r.totalValue), strong: true }]);
    },
  };
}

/** The P&L lines in order; costs are shown as negative amounts. */
function profitLossLines(r: ProfitLossReport): { label: string; amount: string; strong: boolean }[] {
  const less = (amount: string): string => (toPaisa(amount) === 0 ? amount : `-${amount}`);
  return [
    {
      label: `Revenue: ${String(r.revenue.invoices)} invoices, without VAT`,
      amount: r.revenue.amount,
      strong: false,
    },
    {
      label: `Cost of challan goods: ${String(r.challanCost.challans)} challans`,
      amount: less(r.challanCost.amount),
      strong: false,
    },
    {
      label: `Bills not into stock: ${String(r.billCost.lines)} lines`,
      amount: less(r.billCost.amount),
      strong: false,
    },
    { label: 'Gross profit', amount: r.grossProfit, strong: true },
    ...r.expenses.map((e) => ({ label: `Expense: ${e.name}`, amount: less(e.amount), strong: false })),
    { label: 'Total expenses', amount: less(r.expensesTotal), strong: false },
    { label: 'Net profit', amount: r.netProfit, strong: true },
  ];
}

function profitLossLayout(r: ProfitLossReport): Layout {
  const lines = profitLossLines(r);
  const columns: SheetColumn[] = [
    { header: 'Line', key: 'label', width: 44 },
    { header: 'Amount', key: 'amount', kind: 'money' },
  ];
  return {
    sheets: [
      { name: 'Profit and loss', columns, rows: lines.map(({ label, amount }) => ({ label, amount })) },
    ],
    pdf: (kit) => {
      kit.table(
        [
          { header: 'Line', width: 6 },
          { header: 'Amount', width: 2, align: 'right' },
        ],
        lines.map((l) => [l.label, money(l.amount)]),
      );
      kit.totals([{ label: 'Net profit', value: money(r.netProfit), strong: true }]);
    },
  };
}

async function layoutOf(name: EngReport, range: ReportRange): Promise<Layout> {
  switch (name) {
    case 'receivables':
      return partyLayout(await reports.receivables(range), 'Customer');
    case 'payables':
      return partyLayout(await reports.payables(range), 'Supplier');
    case 'expenses':
      return expensesLayout(await reports.expenses(range));
    case 'challan-cost':
      return challanLayout(await reports.challanCost(range));
    case 'stock':
      return stockLayout(await reports.stock(range));
    case 'profit-loss':
      return profitLossLayout(await reports.profitLoss(range));
  }
}

export async function sendReport(
  res: Response,
  name: EngReport,
  range: ReportRange,
  format: 'xlsx' | 'pdf',
): Promise<void> {
  const layout = await layoutOf(name, range);
  const file = `${name}-${range.from}-to-${range.to}`;
  if (format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.xlsx"`);
    await writeWorkbook(res, layout.sheets);
    res.end();
    return;
  }
  const letterhead = await settings.letterhead();
  const period = `${formatBizDate(range.from)} to ${formatBizDate(range.to)}`;
  const kit = new PdfKit({
    title: `${ENG_REPORT_LABELS[name]} report`,
    number: period,
    date: range.to,
    ...letterhead,
  });
  kit.facts([['Period', period]]);
  layout.pdf(kit);
  const pdf = await kit.finish();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${file}.pdf"`);
  res.end(pdf);
}
