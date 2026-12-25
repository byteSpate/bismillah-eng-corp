import { useQuery } from '@tanstack/react-query';
import { RiAddLine, RiArrowRightUpLine, RiShoppingCartLine } from '@remixicon/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DashboardView } from '@shared/schemas/dashboard';
import { toMilli, toPaisa } from '@shared/units';
import {
  ColumnChart,
  CountUp,
  Money,
  MoneyFigure,
  PageHeader,
  ShareBar,
  Skeleton,
  buttonVariants,
  cn,
  formatMoney,
  formatQty,
  linkClass,
} from '@ui';
import { AREAS } from '../../../app/areas';
import { reportsApi } from '../../reports/api';
import { presetRange, shift } from '../../reports/range';
import { dashboardApi, dashboardKeys } from '../api';
import { twoWeeks } from '../week';

/**
 * /dashboard: the Admin and Manager landing page in the Inventory app (FR-A8-02, app-flow.md §1.1):
 * today's sales and purchases, dues, two weeks of sales, the month's profit, low stock and top
 * products. Each block opens the list behind its figures. The charts read the same reports as the
 * Reports page (`reports.all`).
 */
export function DashboardPage() {
  const summary = useQuery({ queryKey: dashboardKeys.all, queryFn: dashboardApi.summary });
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Today's trading, money owed and stock to reorder."
        actions={
          <>
            <Link to="/purchases/new" className={buttonVariants({ variant: 'outline' })}>
              <RiAddLine size={18} />
              Record purchase
            </Link>
            <Link to={AREAS.pos.path} className={buttonVariants()}>
              <RiShoppingCartLine size={18} />
              New sale
            </Link>
          </>
        }
      />
      {summary.data ? (
        <Board view={summary.data} />
      ) : summary.isError ? (
        <p role="alert" className="text-sm text-muted-foreground">
          The dashboard could not be loaded. Refresh the page to try again.
        </p>
      ) : (
        <div className="flex flex-col gap-10">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      )}
    </>
  );
}

function Board({ view }: { view: DashboardView }) {
  const { today, full } = view;
  const best = Math.max(0, ...(full?.topProducts.items ?? []).map((p) => toPaisa(p.amount)));
  return (
    <div className="flex flex-col gap-10">
      {full && !full.openingLocked ? (
        <p role="alert" className="notice px-4 py-3 text-sm text-warning">
          Opening balance not locked.{' '}
          <Link to={AREAS.opening.path} className={linkClass}>
            Review and lock it
          </Link>
        </p>
      ) : null}

      <div className="panel grid divide-y divide-border sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0 xl:grid-cols-4 xl:gap-x-0 xl:divide-x">
        <Headline
          title="Today's sales"
          to={`${AREAS.sales.path}?from=${view.date}&to=${view.date}`}
          link="See sales"
          note={plural(today.sales.count, 'sale')}
          paisa={toPaisa(today.sales.total)}
        />
        <Headline
          title="Today's purchases"
          to={AREAS.purchases.path}
          link="See purchases"
          note={plural(today.purchases.count, 'purchase')}
          paisa={toPaisa(today.purchases.total)}
        />
        {full ? (
          <>
            <Headline
              title="Customer dues"
              to={AREAS.customers.path}
              link="See customers"
              note={`owed by ${plural(full.customerDues.customers, 'customer')}`}
              paisa={toPaisa(full.customerDues.total)}
            />
            <Headline
              title="Supplier dues"
              to={AREAS.suppliers.path}
              link="See suppliers"
              note={`owed to ${plural(full.supplierDues.suppliers, 'supplier')}`}
              paisa={toPaisa(full.supplierDues.total)}
            />
          </>
        ) : null}
      </div>

      {full ? (
        <>
          <div className="grid gap-10 xl:grid-cols-3">
            <SalesChart today={view.date} />
            <MonthResult today={view.date} />
          </div>

          <div className="grid gap-10 lg:grid-cols-2">
            <Block title="Top products this month" to={AREAS.products.path} link="See products">
              {full.topProducts.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sales yet this month.</p>
              ) : (
                <Rows>
                  {full.topProducts.items.map((p) => (
                    <Row
                      key={p.id}
                      label={<ProductLink id={p.id} code={p.code} name={p.name} />}
                      share={best > 0 ? toPaisa(p.amount) / best : 0}
                    >
                      <span className="text-muted-foreground">
                        {formatQty(toMilli(p.qty))} {p.unit} ·{' '}
                      </span>
                      <Money paisa={toPaisa(p.amount)} className="font-semibold" />
                    </Row>
                  ))}
                </Rows>
              )}
            </Block>

            <Block title="Low stock" to={AREAS.lowStock.path} link="See low stock">
              <Rows>
                <p className="flex items-baseline gap-2 text-muted-foreground">
                  <span className="text-3xl font-semibold text-foreground">
                    <CountUp value={full.lowStock.count} format={String} />
                  </span>
                  {full.lowStock.count === 1
                    ? 'product at or below its minimum'
                    : 'products at or below their minimum'}
                </p>
                {full.lowStock.items.map((p) => (
                  <Row
                    key={p.id}
                    label={<ProductLink id={p.id} code={p.code} name={p.name} />}
                    share={toMilli(p.minStock) > 0 ? toMilli(p.stockQty) / toMilli(p.minStock) : 0}
                    tone="bg-warning"
                  >
                    <span className="font-semibold text-warning">{formatQty(toMilli(p.stockQty))}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      / {formatQty(toMilli(p.minStock))} {p.unit}
                    </span>
                  </Row>
                ))}
              </Rows>
            </Block>
          </div>

          <div className="grid gap-10 lg:grid-cols-3">
            <Categories today={view.date} />
            <Block title="Who owes us most">
              <Parties parties={full.customerDues.top} base={AREAS.customers.path} />
            </Block>
            <Block title="Who we owe most">
              <Parties parties={full.supplierDues.top} base={AREAS.suppliers.path} />
            </Block>
          </div>
        </>
      ) : null}
    </div>
  );
}

function SalesChart({ today }: { today: string }) {
  const range = { from: shift(today, -13), to: today };
  const report = useQuery({
    queryKey: dashboardKeys.report('sales', range),
    queryFn: () => reportsApi.sales(range),
  });
  const sales = report.data ? twoWeeks(report.data.rows, today) : null;
  return (
    <Block title="Sales, last 14 days" to={AREAS.reports.path} link="See reports" className="xl:col-span-2">
      {sales ? (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <p className="text-5xl font-semibold whitespace-nowrap">
              <CountUp value={sales.week} format={(v) => <Whole paisa={v} />} />
            </p>
            <p className="text-sm text-muted-foreground">
              In the last 7 days
              {sales.change === null ? null : (
                <>
                  {', '}
                  <span className={cn('font-semibold', sales.change < 0 ? 'text-danger' : 'text-success')}>
                    {sales.change < 0 ? 'down' : 'up'} {String(Math.abs(sales.change))}%
                  </span>{' '}
                  on the 7 days before
                </>
              )}
            </p>
          </div>
          <ColumnChart
            label="Sales per day, last 14 days"
            series={[{ name: 'Sales', tone: 'bg-primary' }]}
            points={sales.days.map((d) => ({
              key: d.date,
              tick: dayMonth(d.date),
              title: longDay(d.date),
              values: [d.paisa],
              quiet: !d.latest,
            }))}
          />
        </div>
      ) : (
        <Waiting failed={report.isError} />
      )}
    </Block>
  );
}

function MonthResult({ today }: { today: string }) {
  const range = presetRange('thisMonth', today);
  const report = useQuery({
    queryKey: dashboardKeys.report('profit-loss', range),
    queryFn: () => reportsApi.profitLoss(range),
  });
  const r = report.data;
  return (
    <Block title="Profit this month" to={AREAS.reports.path} link="See report">
      {r ? (
        <Statement
          lines={[
            { label: 'Net sales', paisa: toPaisa(r.netSales) },
            { label: 'Cost of goods', paisa: toPaisa(r.costOfGoods.amount) },
            { label: 'Gross profit', paisa: toPaisa(r.grossProfit), total: true },
            { label: 'Damage written off', paisa: toPaisa(r.damageWrittenOff) },
            { label: 'Expenses', paisa: toPaisa(r.expensesTotal) },
            { label: 'Net profit', paisa: toPaisa(r.netProfit), total: true },
          ]}
        />
      ) : (
        <Waiting failed={report.isError} />
      )}
    </Block>
  );
}

function Categories({ today }: { today: string }) {
  const range = presetRange('thisMonth', today);
  const report = useQuery({
    queryKey: dashboardKeys.report('sales-by-category', range),
    queryFn: () => reportsApi.salesByCategory(range),
  });
  return (
    <Block title="Best categories this month">
      {report.data ? (
        report.data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sales yet this month.</p>
        ) : (
          <Rows>
            {report.data.rows.slice(0, 5).map((c) => (
              <Row key={c.id} label={c.name}>
                <Money paisa={toPaisa(c.amount)} />
              </Row>
            ))}
          </Rows>
        )
      ) : (
        <Waiting failed={report.isError} />
      )}
    </Block>
  );
}

function Headline({
  title,
  to,
  link,
  note,
  paisa,
}: {
  title: string;
  to: string;
  link: string;
  note: string;
  paisa: number;
}) {
  const id = `dash-${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1 py-4 xl:px-6 xl:first:pl-0 xl:last:pr-0">
      <div className="flex items-center justify-between gap-4">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        <Link
          to={to}
          aria-label={link}
          className="text-muted-foreground transition-colors outline-none hover:text-primary focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
        >
          <RiArrowRightUpLine size={18} aria-hidden />
        </Link>
      </div>
      <p>
        <MoneyFigure paisa={paisa} />
      </p>
      <p className="text-sm text-muted-foreground">{note}</p>
    </section>
  );
}

function Parties({
  parties,
  base,
}: {
  parties: readonly { id: string; name: string; balance: string }[];
  base: string;
}) {
  if (parties.length === 0) return <p className="text-sm text-muted-foreground">Nothing is owed.</p>;
  return (
    <Rows>
      {parties.map((p) => (
        <Row
          key={p.id}
          label={
            <Link to={`${base}/${p.id}`} className={linkClass}>
              {p.name}
            </Link>
          }
        >
          <Money paisa={toPaisa(p.balance)} />
        </Row>
      ))}
    </Rows>
  );
}

/** One ruled block: its name, the way to the list behind it, and its figures. */
function Block({
  title,
  to,
  link,
  className,
  children,
}: {
  title: string;
  to?: string;
  link?: string;
  className?: string;
  children: ReactNode;
}) {
  const id = `dash-${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="section-title">
          {title}
        </h2>
        {to ? (
          <Link to={to} className={cn(linkClass, 'shrink-0 text-sm')}>
            {link}
          </Link>
        ) : null}
      </div>
      <div className="panel flex-1 py-4">{children}</div>
    </section>
  );
}

/** Rows of a name and its figure. `share` draws the row's part of the largest one. */
function Rows({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-3 text-sm">{children}</dl>;
}
function Row({
  label,
  share,
  tone,
  children,
}: {
  label: ReactNode;
  share?: number;
  tone?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="min-w-0">{label}</dt>
        <dd className="shrink-0 tabular-nums">{children}</dd>
      </div>
      {share === undefined ? null : <ShareBar share={share} tone={tone} />}
    </div>
  );
}

/** Profit and loss as a statement: what came in, what went out, what is left. */
function Statement({ lines }: { lines: readonly { label: string; paisa: number; total?: boolean }[] }) {
  return (
    <dl className="flex flex-col text-sm">
      {lines.map((l) => (
        <div
          key={l.label}
          className={cn(
            'flex items-baseline justify-between gap-4 py-2',
            l.total && 'border-t border-border font-semibold',
          )}
        >
          <dt className={l.total ? undefined : 'text-muted-foreground'}>{l.label}</dt>
          <dd>
            <Money paisa={l.paisa} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A report that is still loading, or could not be read. The rest of the page doesn't wait for it. */
function Waiting({ failed }: { failed: boolean }) {
  return failed ? (
    <p className="text-sm text-muted-foreground">
      These figures could not be loaded. Refresh the page to try again.
    </p>
  ) : (
    <Skeleton className="h-56 w-full" />
  );
}
function ProductLink({ id, code, name }: { id: string; code: string; name: string }) {
  return (
    <Link to={`${AREAS.products.path}/${id}`} className={linkClass}>
      {code} · {name}
    </Link>
  );
}

const Whole = ({ paisa }: { paisa: number }) => <>{formatMoney(paisa).replace(/\.\d+/, '')}</>;

const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const dayMonth = (date: string) => dateText(date, { day: 'numeric', month: 'short' });
const longDay = (date: string) => dateText(date, { weekday: 'long', day: '2-digit', month: 'short' });
const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;
