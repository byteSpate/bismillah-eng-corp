import { useQueries, useQuery } from '@tanstack/react-query';
import { RiAddLine } from '@remixicon/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ORDER_STATE_LABELS } from '@shared/enums';
import { OPEN_JOB_STATES, type DashboardView } from '@shared/schemas/dashboard';
import { toPaisa } from '@shared/units';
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
  linkClass,
} from '@ui';
import { AREAS } from '../../../app/areas';
import { reportsApi } from '../../reports/api';
import { presetRange } from '../../reports/range';
import { dashboardApi, dashboardKeys } from '../api';
import { lastMonths } from '../months';

/**
 * /dashboard: the Engineering Admin landing page (app-flow.md §1.1; owner 2026-12-21): jobs by state,
 * revenue against costs, receivables, payables and today's attendance. Each block opens the list
 * behind its figures. The chart and the statement read the same reports as the Reports page.
 */
export function DashboardPage() {
  const summary = useQuery({ queryKey: dashboardKeys.all, queryFn: dashboardApi.summary });
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Jobs, money owed and today's attendance."
        actions={
          <Link to="/jobs/orders/new" className={buttonVariants()}>
            <RiAddLine size={18} />
            New order
          </Link>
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
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      )}
    </>
  );
}

function Board({ view }: { view: DashboardView }) {
  const { receivables } = view;
  return (
    <div className="flex flex-col gap-10">
      {view.openingLocked ? null : (
        <p role="alert" className="notice px-4 py-3 text-sm text-warning">
          Opening balance not locked.{' '}
          <Link to={AREAS.opening.path} className={linkClass}>
            Review and lock it
          </Link>
        </p>
      )}

      <Jobs jobs={view.jobs} />

      <div className="grid gap-10 xl:grid-cols-3">
        <MonthsChart today={view.date} />
        <MonthResult today={view.date} />
      </div>

      <div className="grid gap-10 lg:grid-cols-2 xl:grid-cols-3">
        <Block title="Receivables" to={AREAS.customers.path} link="See customers">
          <Lead note={`owed by ${plural(receivables.customers, 'customer')}`}>
            <MoneyFigure paisa={toPaisa(receivables.total)} />
          </Lead>
          <Rows>
            <Row
              label={
                <Link to={AREAS.invoices.path} className={linkClass}>
                  Overdue invoices
                </Link>
              }
            >
              <span className={receivables.overdue.count > 0 ? 'font-semibold text-danger' : undefined}>
                {String(receivables.overdue.count)} · <Money paisa={toPaisa(receivables.overdue.amount)} />
              </span>
            </Row>
            {receivables.top.map((c) => (
              <Row
                key={c.id}
                label={
                  <Link to={`${AREAS.customers.path}/${c.id}`} className={linkClass}>
                    {c.name}
                  </Link>
                }
              >
                <Money paisa={toPaisa(c.balance)} />
              </Row>
            ))}
          </Rows>
        </Block>
        <Payables view={view} />
        <Attendance attendance={view.attendance} />
      </div>
    </div>
  );
}

/** Open jobs along the way they go: received, partly delivered, delivered, invoiced. */
function Jobs({ jobs }: { jobs: DashboardView['jobs'] }) {
  return (
    <Block title="Jobs" to={AREAS.customerOrders.path} link="See jobs">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <p className="flex items-baseline gap-2 text-sm text-muted-foreground">
            <span className="text-5xl font-semibold text-foreground">
              <CountUp value={jobs.open} format={String} />
            </span>
            open jobs
          </p>
          <p className="text-sm text-muted-foreground">
            <Link to={AREAS.challans.path} className={linkClass}>
              Challans not invoiced
            </Link>{' '}
            <span className="text-foreground tabular-nums">
              {String(jobs.uninvoicedChallans.count)} ·{' '}
              <Money paisa={toPaisa(jobs.uninvoicedChallans.value)} />
            </span>
          </p>
        </div>
        <ol className="grid grid-cols-2 gap-x-1 gap-y-6 md:grid-cols-4">
          {OPEN_JOB_STATES.map((s) => (
            <li key={s} className="flex flex-col gap-2">
              <ShareBar share={jobs.open > 0 ? jobs.byState[s] / jobs.open : 0} />
              <span className="flex items-baseline gap-2">
                <span className="text-xl font-semibold">{String(jobs.byState[s])}</span>
                <Link to={`${AREAS.customerOrders.path}?state=${s}`} className={cn(linkClass, 'text-sm')}>
                  {ORDER_STATE_LABELS[s]}
                </Link>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Block>
  );
}

const SERIES = [
  { name: 'Revenue', tone: 'bg-primary' },
  { name: 'Costs', tone: 'bg-input' },
];

function MonthsChart({ today }: { today: string }) {
  const reports = useQueries({
    queries: lastMonths(today, 6).map((range) => ({
      queryKey: dashboardKeys.report('profit-loss', range),
      queryFn: () => reportsApi.profitLoss(range),
    })),
  });
  const months = reports.flatMap((r) => (r.data ? [r.data] : []));
  return (
    <Block
      title="Revenue and costs, last 6 months"
      to={AREAS.reports.path}
      link="See reports"
      className="xl:col-span-2"
    >
      {months.length === reports.length ? (
        <div className="flex flex-col gap-4">
          <ul className="flex gap-6 text-sm text-muted-foreground">
            {SERIES.map((s) => (
              <li key={s.name} className="flex items-center gap-2">
                <span aria-hidden className={cn('size-2.5', s.tone)} />
                {s.name}
              </li>
            ))}
          </ul>
          <ColumnChart
            label="Revenue and costs per month"
            series={SERIES}
            points={months.map((m) => ({
              key: m.from,
              tick: monthText(m.from, 'short'),
              title: `${monthText(m.from, 'long')} ${m.from.slice(0, 4)}`,
              values: [toPaisa(m.revenue.amount), costsOf(m)],
            }))}
          />
        </div>
      ) : (
        <Waiting failed={reports.some((r) => r.isError)} />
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
            { label: 'Revenue', paisa: toPaisa(r.revenue.amount) },
            { label: 'Cost of challan goods', paisa: toPaisa(r.challanCost.amount) },
            { label: 'Bills not into stock', paisa: toPaisa(r.billCost.amount) },
            { label: 'Gross profit', paisa: toPaisa(r.grossProfit), total: true },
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

function Payables({ view }: { view: DashboardView }) {
  const range = presetRange('thisMonth', view.date);
  const report = useQuery({
    queryKey: dashboardKeys.report('payables', range),
    queryFn: () => reportsApi.payables(range),
  });
  const top = (report.data?.rows ?? [])
    .map((s) => ({ id: s.id, name: s.name, paisa: toPaisa(s.closing) }))
    .filter((s) => s.paisa > 0)
    .sort((a, b) => b.paisa - a.paisa)
    .slice(0, 5);
  return (
    <Block title="Payables" to={AREAS.suppliers.path} link="See suppliers">
      <Lead note={`owed to ${plural(view.payables.suppliers, 'supplier')}`}>
        <MoneyFigure paisa={toPaisa(view.payables.total)} />
      </Lead>
      <Rows>
        {top.map((s) => (
          <Row
            key={s.id}
            label={
              <Link to={`${AREAS.suppliers.path}/${s.id}`} className={linkClass}>
                {s.name}
              </Link>
            }
          >
            <Money paisa={s.paisa} />
          </Row>
        ))}
      </Rows>
    </Block>
  );
}

function Attendance({ attendance: a }: { attendance: DashboardView['attendance'] }) {
  const people = [
    { name: 'Present', count: a.present, tone: 'bg-success' },
    { name: 'Late', count: a.late, tone: 'bg-warning' },
    { name: 'On leave', count: a.onLeave, tone: 'bg-info' },
    { name: 'Absent', count: a.absent, tone: 'bg-danger' },
    { name: 'Not checked in', count: a.notCheckedIn, tone: 'bg-input' },
  ];
  return (
    <Block title="Today's attendance" to={AREAS.attendance.path} link="See attendance">
      <Lead note={`of ${plural(a.employees, 'employee')} in`}>
        <span className="text-3xl font-semibold">
          <CountUp value={a.present + a.late} format={String} />
        </span>
      </Lead>
      {a.dayKind === 'WORKDAY' ? null : (
        <p className="pb-4 text-sm text-muted-foreground">
          {a.dayKind === 'HOLIDAY' ? `Holiday: ${a.holidayName ?? 'holiday'}` : 'Weekend'}
        </p>
      )}
      <span aria-hidden className="grow-right mb-4 flex h-2 gap-0.5">
        {people
          .filter((p) => p.count > 0)
          .map((p) => (
            <span key={p.name} className={cn('h-full', p.tone)} style={{ flexGrow: p.count }} />
          ))}
      </span>
      <Rows>
        {people.map((p) => (
          <Row
            key={p.name}
            label={
              <span className="flex items-center gap-2">
                <span aria-hidden className={cn('size-2.5 shrink-0', p.tone)} />
                {p.name}
              </span>
            }
          >
            {String(p.count)}
          </Row>
        ))}
        <Row
          label={
            <Link to={AREAS.attendance.path} className={linkClass}>
              Check-ins to approve
            </Link>
          }
        >
          {String(a.pendingCheckIns)}
        </Row>
        <Row
          label={
            <Link to={AREAS.leave.path} className={linkClass}>
              Leave to approve
            </Link>
          }
        >
          {String(a.pendingLeave)}
        </Row>
      </Rows>
    </Block>
  );
}

/** The figure a block opens with, and what it counts. */
function Lead({ note, children }: { note: string; children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 pb-4 text-sm text-muted-foreground">
      <span className="text-foreground">{children}</span>
      {note}
    </p>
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
const costsOf = (m: {
  challanCost: { amount: string };
  billCost: { amount: string };
  expensesTotal: string;
}) => toPaisa(m.challanCost.amount) + toPaisa(m.billCost.amount) + toPaisa(m.expensesTotal);
const monthText = (date: string, month: 'short' | 'long') =>
  new Intl.DateTimeFormat('en-GB', { month, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;
