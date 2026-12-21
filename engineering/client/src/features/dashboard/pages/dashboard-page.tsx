import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ORDER_STATE_LABELS } from '@shared/enums';
import { OPEN_JOB_STATES, type DashboardView } from '@shared/schemas/dashboard';
import { toPaisa } from '@shared/units';
import { Money, PageHeader, Skeleton, linkClass } from '@ui';
import { AREAS } from '../../../app/areas';
import { dashboardApi, dashboardKeys } from '../api';

/**
 * /dashboard: the Engineering Admin landing page (app-flow.md §1.1; owner 2026-12-21): jobs,
 * receivables, payables and today's attendance. Each card opens the list behind its figures.
 */
export function DashboardPage() {
  const summary = useQuery({ queryKey: dashboardKeys.all, queryFn: dashboardApi.summary });
  return (
    <>
      <PageHeader title="Dashboard" description="Jobs, money owed and today's attendance." />
      {summary.data ? (
        <Board view={summary.data} />
      ) : summary.isError ? (
        <p role="alert" className="text-sm text-muted-foreground">
          The dashboard could not be loaded. Refresh the page to try again.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      )}
    </>
  );
}

function Board({ view }: { view: DashboardView }) {
  const { jobs, receivables, payables, attendance } = view;
  return (
    <div className="flex flex-col gap-4">
      {view.openingLocked ? null : (
        <p role="alert" className="rounded-lg border border-warning bg-warning/15 p-4 text-sm">
          Opening balance not locked.{' '}
          <Link to={AREAS.opening.path} className={linkClass}>
            Review and lock it
          </Link>
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Jobs" to={AREAS.customerOrders.path} link="See jobs">
          <Big label="open jobs">{String(jobs.open)}</Big>
          <Rows>
            {OPEN_JOB_STATES.map((s) => (
              <Row
                key={s}
                label={
                  <Link to={`${AREAS.customerOrders.path}?state=${s}`} className={linkClass}>
                    {ORDER_STATE_LABELS[s]}
                  </Link>
                }
              >
                {String(jobs.byState[s])}
              </Row>
            ))}
            <Row
              label={
                <Link to={AREAS.challans.path} className={linkClass}>
                  Challans not invoiced
                </Link>
              }
            >
              {String(jobs.uninvoicedChallans.count)} ·{' '}
              <Money paisa={toPaisa(jobs.uninvoicedChallans.value)} />
            </Row>
          </Rows>
        </Card>

        <Card title="Receivables" to={AREAS.customers.path} link="See customers">
          <Big label={`owed by ${plural(receivables.customers, 'customer')}`}>
            <Money paisa={toPaisa(receivables.total)} />
          </Big>
          <Rows>
            <Row
              label={
                <Link to={AREAS.invoices.path} className={linkClass}>
                  Overdue invoices
                </Link>
              }
            >
              {String(receivables.overdue.count)} · <Money paisa={toPaisa(receivables.overdue.amount)} />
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
        </Card>

        <Card title="Payables" to={AREAS.suppliers.path} link="See suppliers">
          <Big label={`owed to ${plural(payables.suppliers, 'supplier')}`}>
            <Money paisa={toPaisa(payables.total)} />
          </Big>
        </Card>

        <Card title="Today's attendance" to={AREAS.attendance.path} link="See attendance">
          <Big label={`of ${plural(attendance.employees, 'employee')} in`}>
            {String(attendance.present + attendance.late)}
          </Big>
          {attendance.dayKind === 'WORKDAY' ? null : (
            <p className="text-sm text-muted-foreground">
              {attendance.dayKind === 'HOLIDAY'
                ? `Holiday: ${attendance.holidayName ?? 'holiday'}`
                : 'Weekend'}
            </p>
          )}
          <Rows>
            <Row label="Present">{String(attendance.present)}</Row>
            <Row label="Late">{String(attendance.late)}</Row>
            <Row label="On leave">{String(attendance.onLeave)}</Row>
            <Row label="Absent">{String(attendance.absent)}</Row>
            <Row label="Not checked in">{String(attendance.notCheckedIn)}</Row>
            <Row
              label={
                <Link to={AREAS.attendance.path} className={linkClass}>
                  Check-ins to approve
                </Link>
              }
            >
              {String(attendance.pendingCheckIns)}
            </Row>
            <Row
              label={
                <Link to={AREAS.leave.path} className={linkClass}>
                  Leave to approve
                </Link>
              }
            >
              {String(attendance.pendingLeave)}
            </Row>
          </Rows>
        </Card>
      </div>
    </div>
  );
}

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

function Card({
  title,
  to,
  link,
  children,
}: {
  title: string;
  to: string;
  link: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <Link to={to} className={linkClass}>
          {link}
        </Link>
      </div>
      {children}
    </section>
  );
}

function Big({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex items-baseline gap-2">
      <span className="text-3xl font-semibold tabular-nums">{children}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </p>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col divide-y divide-border text-sm">{children}</dl>;
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <dt>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}
