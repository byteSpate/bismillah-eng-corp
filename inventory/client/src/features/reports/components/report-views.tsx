import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { ReportRange } from '@shared/schemas/reports';
import { linkClass } from '@ui';
import { reportKeys, reportsApi } from '../api';
import { type Column, ReportFrame, ReportTable, less, money, qty } from './report-table';

const go = (to: string, text: string) => (
  <Link to={to} className={linkClass}>
    {text}
  </Link>
);
type Buyer = { id: string | null; code: string | null; name: string };
const buyer = (c: Buyer) => (c.id ? go(`/customers/${c.id}`, c.name) : c.name);
const date = (d: string) => formatBizDate(d);

export function SalesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('sales', range),
    queryFn: () => reportsApi.sales(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No sales in this range">
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'No.', cell: (x) => go(`/sales/${x.id}`, x.saleNo) },
          { header: 'Date', cell: (x) => date(x.date) },
          { header: 'Customer', cell: (x) => buyer(x.customer) },
          { header: 'Net', cell: (x) => money(x.net), num: true },
          { header: 'VAT', cell: (x) => money(x.vat), num: true },
          { header: 'Total', cell: (x) => money(x.total), num: true },
          { header: 'Paid', cell: (x) => money(x.paid), num: true },
        ];
        const t = r.totals;
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[
              null,
              null,
              `${t.count} sales`,
              money(t.net),
              money(t.vat),
              money(t.total),
              money(t.paid),
            ]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function SalesByCategoryView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('sales-by-category', range),
    queryFn: () => reportsApi.salesByCategory(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No sales in this range">
      {(r) => (
        <ReportTable
          columns={[
            { header: 'Category', cell: (x) => x.name },
            { header: 'Qty', cell: (x) => qty(x.qty), num: true },
            { header: 'Amount', cell: (x) => money(x.amount), num: true },
          ]}
          rows={r.rows}
          total={[null, null, money(r.total)]}
        />
      )}
    </ReportFrame>
  );
}

export function PurchasesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('purchases', range),
    queryFn: () => reportsApi.purchases(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No purchases in this range">
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'No.', cell: (x) => go(`/purchases/${x.id}`, x.purchaseNo) },
          { header: 'Date', cell: (x) => date(x.date) },
          { header: 'Supplier', cell: (x) => go(`/suppliers/${x.supplier.id}`, x.supplier.name) },
          { header: 'Supplier bill', cell: (x) => x.supplierInvoiceNo ?? '' },
          { header: 'VAT', cell: (x) => money(x.vat), num: true },
          { header: 'Total', cell: (x) => money(x.total), num: true },
          { header: 'Paid', cell: (x) => money(x.paid), num: true },
        ];
        const t = r.totals;
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[null, null, `${t.count} purchases`, null, money(t.vat), money(t.total), money(t.paid)]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function StockView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('stock', range),
    queryFn: () => reportsApi.stock(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No stock in this range">
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'Code', cell: (x) => x.code },
          { header: 'Product', cell: (x) => go(`/products/${x.id}`, x.name) },
          { header: 'Opening', cell: (x) => qty(x.opening, x.unit), num: true },
          { header: 'In', cell: (x) => qty(x.in, x.unit), num: true },
          { header: 'Out', cell: (x) => qty(x.out, x.unit), num: true },
          { header: 'Closing', cell: (x) => qty(x.closing, x.unit), num: true },
          { header: 'Value', cell: (x) => money(x.value), num: true },
        ];
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[null, null, null, null, null, null, money(r.totalValue)]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function ExchangesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('exchanges', range),
    queryFn: () => reportsApi.exchanges(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No exchanges in this range">
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'No.', cell: (x) => go(`/sales/exchanges/${x.id}`, x.exchangeNo) },
          { header: 'Date', cell: (x) => date(x.date) },
          { header: 'Sale', cell: (x) => x.saleNo },
          { header: 'Customer', cell: (x) => buyer(x.customer) },
          { header: 'Returned', cell: (x) => money(x.returned), num: true },
          { header: 'Issued', cell: (x) => money(x.issued), num: true },
          { header: 'Difference', cell: (x) => money(x.difference), num: true },
          { header: 'Settlement', cell: (x) => x.settlement },
        ];
        const t = r.totals;
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[
              null,
              null,
              null,
              `${t.count} exchanges`,
              money(t.returned),
              money(t.issued),
              money(t.difference),
              null,
            ]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function DamagesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('damages', range),
    queryFn: () => reportsApi.damages(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No damage in this range">
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'No.', cell: (x) => go(`/stock/damage/${x.id}`, x.damageNo) },
          { header: 'Date', cell: (x) => date(x.date) },
          { header: 'Product', cell: (x) => go(`/products/${x.product.id}`, x.product.name) },
          { header: 'Type', cell: (x) => x.type },
          { header: 'From', cell: (x) => x.source },
          { header: 'Qty', cell: (x) => qty(x.qty, x.product.unit), num: true },
          { header: 'Value', cell: (x) => money(x.value), num: true },
          { header: 'Now', cell: (x) => x.state },
        ];
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[null, null, `${r.totals.count} records`, null, null, null, money(r.totals.value), null]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function PartyDuesView({
  kind,
  range,
}: {
  kind: 'customer-dues' | 'supplier-dues';
  range: ReportRange;
}) {
  const customer = kind === 'customer-dues';
  const query = useQuery({
    queryKey: reportKeys.one(kind, range),
    queryFn: () => (customer ? reportsApi.customerDues(range) : reportsApi.supplierDues(range)),
  });
  const path = customer ? '/customers' : '/suppliers';
  return (
    <ReportFrame
      query={query}
      isEmpty={(r) => r.rows.length === 0}
      emptyTitle={customer ? 'No customer dues in this range' : 'No supplier dues in this range'}
    >
      {(r) => {
        type Row = (typeof r.rows)[number];
        const columns: Column<Row>[] = [
          { header: 'Code', cell: (x) => x.code },
          { header: customer ? 'Customer' : 'Supplier', cell: (x) => go(`${path}/${x.id}`, x.name) },
          { header: 'Opening', cell: (x) => money(x.opening), num: true },
          { header: customer ? 'Sold' : 'Bought', cell: (x) => money(x.charged), num: true },
          { header: 'Paid', cell: (x) => money(x.paid), num: true },
          { header: 'Closing', cell: (x) => money(x.closing), num: true },
        ];
        const t = r.totals;
        return (
          <ReportTable
            columns={columns}
            rows={r.rows}
            total={[null, null, money(t.opening), money(t.charged), money(t.paid), money(t.closing)]}
          />
        );
      }}
    </ReportFrame>
  );
}

export function ExpensesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('expenses', range),
    queryFn: () => reportsApi.expenses(range),
  });
  return (
    <ReportFrame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No expenses in this range">
      {(r) => (
        <div className="flex flex-col gap-4">
          <ReportTable
            caption="By category"
            columns={[
              { header: 'Category', cell: (x) => x.name },
              { header: 'Count', cell: (x) => x.count, num: true },
              { header: 'Amount', cell: (x) => money(x.amount), num: true },
            ]}
            rows={r.byCategory}
            total={[null, null, money(r.total)]}
          />
          <ReportTable
            caption="Expenses"
            columns={[
              { header: 'No.', cell: (x) => x.expenseNo },
              { header: 'Date', cell: (x) => date(x.date) },
              { header: 'Category', cell: (x) => x.category },
              { header: 'Method', cell: (x) => x.method },
              { header: 'Note', cell: (x) => x.note ?? '' },
              { header: 'Amount', cell: (x) => money(x.amount), num: true },
            ]}
            rows={r.rows}
          />
        </div>
      )}
    </ReportFrame>
  );
}

/** Profit and loss (owner, 2026-12-22): costs show as negative amounts; bold lines are subtotals. */
export function ProfitLossView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('profit-loss', range),
    queryFn: () => reportsApi.profitLoss(range),
  });
  return (
    <ReportFrame query={query} isEmpty={() => false} emptyTitle="">
      {(r) => {
        const lines = [
          { id: 'sales', label: `Sales without VAT (${r.sales.count})`, amount: money(r.sales.amount) },
          {
            id: 'rep',
            label: `Exchange replacements (${r.replacements.count})`,
            amount: money(r.replacements.amount),
          },
          { id: 'ret', label: `Less exchange returns (${r.returns.count})`, amount: less(r.returns.amount) },
          { id: 'net', label: 'Net sales', amount: money(r.netSales), strong: true },
          { id: 'cogs', label: 'Less cost of goods', amount: less(r.costOfGoods.amount) },
          { id: 'gross', label: 'Gross profit', amount: money(r.grossProfit), strong: true },
          { id: 'dmg', label: 'Less damage written off', amount: less(r.damageWrittenOff) },
          ...r.expenses.map((e) => ({ id: `exp-${e.id}`, label: `Less ${e.name}`, amount: less(e.amount) })),
          { id: 'profit', label: 'Net profit', amount: money(r.netProfit), strong: true },
        ];
        return (
          <ReportTable
            columns={[
              {
                header: 'Line',
                cell: (x) => (x.strong ? <span className="font-semibold">{x.label}</span> : x.label),
              },
              {
                header: 'Amount',
                cell: (x) => (x.strong ? <span className="font-semibold">{x.amount}</span> : x.amount),
                num: true,
              },
            ]}
            rows={lines}
          />
        );
      }}
    </ReportFrame>
  );
}
