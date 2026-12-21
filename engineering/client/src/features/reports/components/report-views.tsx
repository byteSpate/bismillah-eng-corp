import { RiBarChartBoxLine } from '@remixicon/react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { ReportRange } from '@shared/schemas/reports';
import { toMilli, toPaisa } from '@shared/units';
import {
  EmptyState,
  Money,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  formatQty,
  linkClass,
} from '@ui';
import { AREAS } from '../../../app/areas';
import { reportKeys, reportsApi } from '../api';

const money = (value: string) => <Money paisa={toPaisa(value)} />;
const less = (value: string) => <Money paisa={-toPaisa(value)} />;
const right = 'text-right tabular-nums';

/** Loading, error and empty states shared by every report. */
function Frame<T>({
  query,
  isEmpty,
  emptyTitle,
  children,
}: {
  query: { data: T | undefined; isPending: boolean; isError: boolean };
  isEmpty: (data: T) => boolean;
  emptyTitle: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <Skeleton className="h-48 w-full" />;
  if (query.isError || !query.data) {
    return <p className="text-sm text-danger">The report couldn’t load. Try again.</p>;
  }
  if (isEmpty(query.data)) {
    return (
      <EmptyState
        icon={<RiBarChartBoxLine size={32} />}
        title={emptyTitle}
        message="Pick another date range."
      />
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table>{children(query.data)}</Table>
    </div>
  );
}

function TotalRow({ label, cells, span }: { label: string; cells: ReactNode[]; span: number }) {
  return (
    <TableRow className="font-semibold">
      <TableCell colSpan={span}>{label}</TableCell>
      {cells.map((c, i) => (
        <TableCell key={i} className={right}>
          {c}
        </TableCell>
      ))}
    </TableRow>
  );
}

/** Receivables or payables: opening, charged, paid and closing per party (owner, 2026-12-21). */
export function PartyDuesView({ kind, range }: { kind: 'receivables' | 'payables'; range: ReportRange }) {
  const query = useQuery({ queryKey: reportKeys.one(kind, range), queryFn: () => reportsApi[kind](range) });
  const customer = kind === 'receivables';
  const path = customer ? AREAS.customers.path : AREAS.suppliers.path;
  return (
    <Frame
      query={query}
      isEmpty={(r) => r.rows.length === 0}
      emptyTitle={customer ? 'No customer dues in this range' : 'No supplier dues in this range'}
    >
      {(r) => (
        <>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>{customer ? 'Customer' : 'Supplier'}</TableHead>
              <TableHead className="text-right">Opening</TableHead>
              <TableHead className="text-right">{customer ? 'Invoiced' : 'Billed'}</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Closing</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((x) => (
              <TableRow key={x.id}>
                <TableCell className="tabular-nums">{x.code}</TableCell>
                <TableCell>
                  <Link to={`${path}/${x.id}`} className={linkClass}>
                    {x.name}
                  </Link>
                </TableCell>
                <TableCell className={right}>{money(x.opening)}</TableCell>
                <TableCell className={right}>{money(x.charged)}</TableCell>
                <TableCell className={right}>{money(x.paid)}</TableCell>
                <TableCell className={right}>{money(x.closing)}</TableCell>
              </TableRow>
            ))}
            <TotalRow
              label="Total"
              span={2}
              cells={[
                money(r.totals.opening),
                money(r.totals.charged),
                money(r.totals.paid),
                money(r.totals.closing),
              ]}
            />
          </TableBody>
        </>
      )}
    </Frame>
  );
}

export function ExpensesView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('expenses', range),
    queryFn: () => reportsApi.expenses(range),
  });
  return (
    <Frame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No expenses in this range">
      {(r) => (
        <>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>No.</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Note</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.byCategory.map((c) => (
              <TableRow key={c.id} className="bg-muted/30">
                <TableCell colSpan={5}>
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {c.count} {c.count === 1 ? 'expense' : 'expenses'}
                  </span>
                </TableCell>
                <TableCell className={cn(right, 'font-semibold')}>{money(c.amount)}</TableCell>
              </TableRow>
            ))}
            {r.rows.map((x) => (
              <TableRow key={x.id}>
                <TableCell className="whitespace-nowrap">{formatBizDate(x.date)}</TableCell>
                <TableCell className="tabular-nums">{x.expenseNo}</TableCell>
                <TableCell>{x.category}</TableCell>
                <TableCell>{x.method}</TableCell>
                <TableCell className="text-muted-foreground">{x.note ?? ''}</TableCell>
                <TableCell className={right}>{money(x.amount)}</TableCell>
              </TableRow>
            ))}
            <TotalRow label="Total" span={5} cells={[money(r.total)]} />
          </TableBody>
        </>
      )}
    </Frame>
  );
}

export function ChallanCostView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('challan-cost', range),
    queryFn: () => reportsApi.challanCost(range),
  });
  return (
    <Frame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No challans in this range">
      {(r) => (
        <>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Challan</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Job</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead className="text-right">Cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((x) => (
              <TableRow key={x.id}>
                <TableCell className="whitespace-nowrap">{formatBizDate(x.date)}</TableCell>
                <TableCell>
                  <Link to={`${AREAS.challans.path}/${x.id}`} className={linkClass}>
                    {x.challanNo}
                  </Link>
                </TableCell>
                <TableCell>{x.customer.name}</TableCell>
                <TableCell className="tabular-nums">{x.order.orderNo}</TableCell>
                <TableCell className={cn('tabular-nums', !x.invoiceNo && 'text-muted-foreground')}>
                  {x.invoiceNo ?? 'Not invoiced'}
                </TableCell>
                <TableCell className={right}>{money(x.cost)}</TableCell>
              </TableRow>
            ))}
            <TotalRow label="Total cost" span={5} cells={[money(r.total)]} />
          </TableBody>
        </>
      )}
    </Frame>
  );
}

export function StockView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('stock', range),
    queryFn: () => reportsApi.stock(range),
  });
  const qty = (value: string, unit: string) => `${formatQty(toMilli(value))} ${unit}`.trim();
  return (
    <Frame query={query} isEmpty={(r) => r.rows.length === 0} emptyTitle="No stock moved up to this date">
      {(r) => (
        <>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Opening</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Closing</TableHead>
              <TableHead className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((x) => (
              <TableRow key={x.id}>
                <TableCell className="tabular-nums">{x.code}</TableCell>
                <TableCell>
                  <Link to={`${AREAS.products.path}/${x.id}`} className={linkClass}>
                    {x.name}
                  </Link>
                </TableCell>
                <TableCell className={right}>{qty(x.opening, x.unit)}</TableCell>
                <TableCell className={right}>{qty(x.in, x.unit)}</TableCell>
                <TableCell className={right}>{qty(x.out, x.unit)}</TableCell>
                <TableCell className={cn(right, 'font-semibold')}>{qty(x.closing, x.unit)}</TableCell>
                <TableCell className={right}>{money(x.value)}</TableCell>
              </TableRow>
            ))}
            <TotalRow label="Stock value at today’s average cost" span={6} cells={[money(r.totalValue)]} />
          </TableBody>
        </>
      )}
    </Frame>
  );
}

/** Revenue − challan goods − bills not into stock = gross; − expenses = net (owner, 2026-12-21). */
export function ProfitLossView({ range }: { range: ReportRange }) {
  const query = useQuery({
    queryKey: reportKeys.one('profit-loss', range),
    queryFn: () => reportsApi.profitLoss(range),
  });
  const note = (text: string) => <span className="text-muted-foreground"> · {text}</span>;
  return (
    <Frame query={query} isEmpty={() => false} emptyTitle="">
      {(r) => (
        <TableBody>
          <TableRow>
            <TableCell>Revenue{note(`${String(r.revenue.invoices)} invoices, without VAT`)}</TableCell>
            <TableCell className={right}>{money(r.revenue.amount)}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Cost of challan goods{note(`${String(r.challanCost.challans)} challans`)}</TableCell>
            <TableCell className={right}>{less(r.challanCost.amount)}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Bills not into stock{note(`${String(r.billCost.lines)} lines`)}</TableCell>
            <TableCell className={right}>{less(r.billCost.amount)}</TableCell>
          </TableRow>
          <TableRow className="font-semibold">
            <TableCell>Gross profit</TableCell>
            <TableCell className={right}>{money(r.grossProfit)}</TableCell>
          </TableRow>
          {r.expenses.map((e) => (
            <TableRow key={e.id}>
              <TableCell className="pl-8">{e.name}</TableCell>
              <TableCell className={right}>{less(e.amount)}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell>Total expenses</TableCell>
            <TableCell className={right}>{less(r.expensesTotal)}</TableCell>
          </TableRow>
          <TableRow className="text-base font-semibold">
            <TableCell>Net profit</TableCell>
            <TableCell className={right}>{money(r.netProfit)}</TableCell>
          </TableRow>
        </TableBody>
      )}
    </Frame>
  );
}
