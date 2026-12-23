/**
 * Excel and PDF for the Inventory reports (trd.md §5.7, NFR-5). Each report is one or more tables,
 * each described once: the same columns drive the Excel sheet (numeric money and quantity cells, a
 * total row) and the A4 PDF table and its totals.
 */
import type { Response } from 'express';
import { formatBizDate } from '@shared/dates';
import { INV_REPORT_LABELS, type InvReport, type ReportRange } from '@shared/schemas/reports';
import { toPaisa } from '@shared/units';
import { type CellKind, type SheetRow, writeWorkbook } from '../../lib/excel/workbook';
import { PdfKit, type TotalRow } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';
import * as reports from './reports.service';

const money = (value: string): string => pdfMoney(toPaisa(value));

interface Column {
  header: string;
  key: string;
  kind?: CellKind;
  /** Share of the PDF table width. */
  width: number;
  /** Excel only: average cost has more decimals than the PDF's money format (as Engineering). */
  excelOnly?: boolean;
}
interface Table {
  sheet: string;
  columns: Column[];
  rows: SheetRow[];
  /** The Excel total row (by column key); omitted when the table has none. */
  total?: SheetRow;
}
interface Layout {
  tables: Table[];
  totals: TotalRow[];
}

const text = (header: string, key: string, width: number): Column => ({ header, key, width });
const cash = (header: string, key: string, width = 1.6): Column => ({ header, key, kind: 'money', width });
const qty = (header: string, key: string, width = 1.2): Column => ({ header, key, kind: 'qty', width });
const int = (header: string, key: string, width = 1): Column => ({ header, key, kind: 'integer', width });

function pdfCell(c: Column, row: SheetRow): string {
  const v = row[c.key];
  if (v === null || v === undefined) return '';
  if (c.kind === 'money') return money(String(v));
  return String(v);
}

const dated = <T extends { date: string }>(r: T) => ({ ...r, date: formatBizDate(r.date) });
const party = (p: { code: string | null; name: string }): string => (p.code ? `${p.code} ${p.name}` : p.name);

async function layoutOf(name: InvReport, range: ReportRange): Promise<Layout> {
  switch (name) {
    case 'sales': {
      const r = await reports.sales(range);
      return {
        tables: [
          {
            sheet: 'Sales',
            columns: [
              text('No.', 'saleNo', 2),
              text('Date', 'date', 1.4),
              text('Customer', 'customer', 3),
              cash('Net', 'net'),
              cash('VAT', 'vat', 1.3),
              cash('Total', 'total'),
              cash('Paid', 'paid'),
            ],
            rows: r.rows.map((x) => ({ ...dated(x), customer: party(x.customer) })),
            total: { saleNo: 'Total', ...r.totals },
          },
        ],
        totals: [
          { label: `Sales (${r.totals.count})`, value: money(r.totals.net) },
          { label: 'VAT', value: money(r.totals.vat) },
          { label: 'Total', value: money(r.totals.total), strong: true },
          { label: 'Paid', value: money(r.totals.paid) },
        ],
      };
    }
    case 'sales-by-category': {
      const r = await reports.salesByCategory(range);
      return {
        tables: [
          {
            sheet: 'By category',
            columns: [text('Category', 'name', 5), qty('Qty', 'qty', 1.5), cash('Amount', 'amount', 2)],
            rows: r.rows,
            total: { name: 'Total', amount: r.total },
          },
        ],
        totals: [{ label: 'Total', value: money(r.total), strong: true }],
      };
    }
    case 'purchases': {
      const r = await reports.purchases(range);
      return {
        tables: [
          {
            sheet: 'Purchases',
            columns: [
              text('No.', 'purchaseNo', 2),
              text('Date', 'date', 1.4),
              text('Supplier', 'supplier', 3),
              text('Supplier bill', 'supplierInvoiceNo', 1.6),
              cash('VAT', 'vat', 1.3),
              cash('Total', 'total'),
              cash('Paid', 'paid'),
            ],
            rows: r.rows.map((x) => ({ ...dated(x), supplier: party(x.supplier) })),
            total: { purchaseNo: 'Total', ...r.totals },
          },
        ],
        totals: [
          { label: `Purchases (${r.totals.count})`, value: money(r.totals.total), strong: true },
          { label: 'VAT', value: money(r.totals.vat) },
          { label: 'Paid', value: money(r.totals.paid) },
        ],
      };
    }
    case 'stock': {
      const r = await reports.stock(range);
      return {
        tables: [
          {
            sheet: 'Stock',
            columns: [
              text('Code', 'code', 1.4),
              text('Product', 'name', 3),
              text('Unit', 'unit', 0.8),
              qty('Opening', 'opening'),
              qty('In', 'in'),
              qty('Out', 'out'),
              qty('Closing', 'closing'),
              { ...cash('Avg cost', 'avgCost', 1.3), excelOnly: true },
              cash('Value', 'value'),
            ],
            rows: r.rows,
            total: { code: 'Total', value: r.totalValue },
          },
        ],
        totals: [{ label: 'Stock value', value: money(r.totalValue), strong: true }],
      };
    }
    case 'exchanges': {
      const r = await reports.exchanges(range);
      return {
        tables: [
          {
            sheet: 'Exchanges',
            columns: [
              text('No.', 'exchangeNo', 2),
              text('Date', 'date', 1.4),
              text('Sale', 'saleNo', 2),
              text('Customer', 'customer', 2.4),
              cash('Returned', 'returned', 1.4),
              cash('Issued', 'issued', 1.4),
              cash('Difference', 'difference', 1.4),
              text('Settlement', 'settlement', 1.6),
            ],
            rows: r.rows.map((x) => ({ ...dated(x), customer: party(x.customer) })),
            total: { exchangeNo: 'Total', ...r.totals },
          },
        ],
        totals: [
          { label: `Returned (${r.totals.count})`, value: money(r.totals.returned) },
          { label: 'Issued', value: money(r.totals.issued) },
          { label: 'Difference', value: money(r.totals.difference), strong: true },
        ],
      };
    }
    case 'damages': {
      const r = await reports.damages(range);
      return {
        tables: [
          {
            sheet: 'Damage',
            columns: [
              text('No.', 'damageNo', 2),
              text('Date', 'date', 1.4),
              text('Product', 'product', 3),
              text('Type', 'type', 1.4),
              text('From', 'source', 1.1),
              qty('Qty', 'qty', 1),
              cash('Value', 'value', 1.4),
              text('Now', 'state', 1.6),
            ],
            rows: r.rows.map((x) => ({ ...dated(x), product: party(x.product) })),
            total: { damageNo: 'Total', value: r.totals.value },
          },
        ],
        totals: [{ label: `Damage (${r.totals.count})`, value: money(r.totals.value), strong: true }],
      };
    }
    case 'customer-dues':
    case 'supplier-dues': {
      const isCustomer = name === 'customer-dues';
      const r = isCustomer ? await reports.customerDues(range) : await reports.supplierDues(range);
      const charged = isCustomer ? 'Sold' : 'Bought';
      return {
        tables: [
          {
            sheet: isCustomer ? 'Customer dues' : 'Supplier dues',
            columns: [
              text('Code', 'code', 1.6),
              text(isCustomer ? 'Customer' : 'Supplier', 'name', 3.4),
              cash('Opening', 'opening'),
              cash(charged, 'charged'),
              cash('Paid', 'paid'),
              cash('Closing', 'closing'),
            ],
            rows: r.rows,
            total: { code: '', name: 'Total', ...r.totals },
          },
        ],
        totals: [
          { label: 'Opening', value: money(r.totals.opening) },
          { label: charged, value: money(r.totals.charged) },
          { label: 'Paid', value: money(r.totals.paid) },
          { label: 'Closing', value: money(r.totals.closing), strong: true },
        ],
      };
    }
    case 'expenses': {
      const r = await reports.expenses(range);
      return {
        tables: [
          {
            sheet: 'By category',
            columns: [text('Category', 'name', 5), int('Count', 'count', 1.2), cash('Amount', 'amount', 2)],
            rows: r.byCategory,
            total: { name: 'Total', amount: r.total },
          },
          {
            sheet: 'Expenses',
            columns: [
              text('No.', 'expenseNo', 2.2),
              text('Date', 'date', 1.5),
              text('Category', 'category', 2.2),
              text('Method', 'method', 1.5),
              text('Note', 'note', 3),
              cash('Amount', 'amount', 1.8),
            ],
            rows: r.rows.map(dated),
          },
        ],
        totals: [{ label: 'Total', value: money(r.total), strong: true }],
      };
    }
    case 'profit-loss': {
      const r = await reports.profitLoss(range);
      const neg = (v: string): string => (v.startsWith('-') ? v.slice(1) : `-${v}`);
      const lines = [
        { label: `Sales without VAT (${r.sales.count})`, amount: r.sales.amount },
        { label: `Exchange replacements (${r.replacements.count})`, amount: r.replacements.amount },
        { label: `Less exchange returns (${r.returns.count})`, amount: neg(r.returns.amount) },
        { label: 'Net sales', amount: r.netSales },
        { label: 'Less cost of goods', amount: neg(r.costOfGoods.amount) },
        { label: 'Gross profit', amount: r.grossProfit },
        { label: 'Less damage written off', amount: neg(r.damageWrittenOff) },
        ...r.expenses.map((e) => ({ label: `Less ${e.name}`, amount: neg(e.amount) })),
        { label: 'Net profit', amount: r.netProfit },
      ].map((l) => ({ ...l, amount: l.amount === '-0.00' ? '0.00' : l.amount }));
      return {
        tables: [
          {
            sheet: 'Profit and loss',
            columns: [text('Line', 'label', 6), cash('Amount', 'amount', 2)],
            rows: lines,
          },
        ],
        totals: [{ label: 'Net profit', value: money(r.netProfit), strong: true }],
      };
    }
  }
}

function dailyLayout(r: Awaited<ReturnType<typeof reports.daily>>): Layout {
  return {
    tables: [
      {
        sheet: 'Sales',
        columns: [
          text('No.', 'saleNo', 2.2),
          text('Customer', 'customer', 3.4),
          cash('VAT', 'vat', 1.4),
          cash('Total', 'total'),
          cash('Paid', 'paid'),
        ],
        rows: r.sales.rows.map((x) => ({ ...x, customer: party(x.customer) })),
        total: { saleNo: 'Total', vat: r.sales.vat, total: r.sales.total },
      },
      {
        sheet: 'Received',
        columns: [text('Method', 'method', 4), int('Payments', 'count', 1.4), cash('Amount', 'amount', 2)],
        rows: r.received.byMethod,
        total: { method: 'Total', amount: r.received.total },
      },
    ],
    totals: [
      { label: `Sales (${r.sales.count})`, value: money(r.sales.total), strong: true },
      { label: 'Money received', value: money(r.received.total), strong: true },
      { label: `Exchange difference (${r.exchanges.count})`, value: money(r.exchanges.difference) },
      { label: `Refunds paid (${r.refunds.count})`, value: money(r.refunds.amount) },
    ],
  };
}

async function send(
  res: Response,
  layout: Layout,
  meta: { file: string; title: string; period: string; date: string },
  format: 'xlsx' | 'pdf',
): Promise<void> {
  if (format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${meta.file}.xlsx"`);
    await writeWorkbook(
      res,
      layout.tables.map((t) => ({
        name: t.sheet,
        columns: t.columns.map(({ header, key, kind }) => ({ header, key, kind, width: kind ? 14 : 24 })),
        rows: t.total ? [...t.rows, t.total] : t.rows,
      })),
    );
    res.end();
    return;
  }
  const letterhead = await settings.letterhead();
  const kit = new PdfKit({ title: meta.title, number: meta.period, date: meta.date, ...letterhead });
  kit.facts([['Period', meta.period]]);
  for (const t of layout.tables) {
    const columns = t.columns.filter((c) => !c.excelOnly);
    kit.table(
      columns.map((c) => ({ header: c.header, width: c.width, align: c.kind ? 'right' : 'left' })),
      t.rows.map((row) => columns.map((c) => pdfCell(c, row))),
    );
  }
  kit.totals(layout.totals);
  const pdf = await kit.finish();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${meta.file}.pdf"`);
  res.end(pdf);
}

export async function sendReport(
  res: Response,
  name: InvReport,
  range: ReportRange,
  format: 'xlsx' | 'pdf',
): Promise<void> {
  const period = `${formatBizDate(range.from)} to ${formatBizDate(range.to)}`;
  await send(
    res,
    await layoutOf(name, range),
    {
      file: `${name}-${range.from}-to-${range.to}`,
      title: `${INV_REPORT_LABELS[name]} report`,
      period,
      date: range.to,
    },
    format,
  );
}

export async function sendDaily(res: Response, date: string, format: 'xlsx' | 'pdf'): Promise<void> {
  await send(
    res,
    dailyLayout(await reports.daily(date)),
    { file: `daily-${date}`, title: 'Daily report', period: formatBizDate(date), date },
    format,
  );
}
