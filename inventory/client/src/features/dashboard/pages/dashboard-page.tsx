import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DashboardView } from '@shared/schemas/dashboard';
import { toMilli, toPaisa } from '@shared/units';
import { Money, PageHeader, Skeleton, formatQty, linkClass } from '@ui';
import { AREAS } from '../../../app/areas';
import { dashboardApi, dashboardKeys } from '../api';

/**
 * /dashboard: the Admin and Manager landing page in the Inventory app (FR-A8-02, app-flow.md §1.1):
 * today's sales and purchases, customer and supplier dues, low-stock items and this month's top
 * products. Each card opens the list behind its figures.
 */
export function DashboardPage() {
  const summary = useQuery({ queryKey: dashboardKeys.all, queryFn: dashboardApi.summary });
  return (
    <>
      <PageHeader title="Dashboard" description="Today's trading, money owed and stock to reorder." />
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
  const { today, full } = view;
  return (
    <div className="flex flex-col gap-4">
      {full && !full.openingLocked ? (
        <p role="alert" className="rounded-lg border border-warning bg-warning/15 p-4 text-sm">
          Opening balance not locked.{' '}
          <Link to={AREAS.opening.path} className={linkClass}>
            Review and lock it
          </Link>
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <Card
          title="Today's sales"
          to={`${AREAS.sales.path}?from=${view.date}&to=${view.date}`}
          link="See sales"
        >
          <Big label={plural(today.sales.count, 'sale')}>
            <Money paisa={toPaisa(today.sales.total)} />
          </Big>
        </Card>
        <Card title="Today's purchases" to={AREAS.purchases.path} link="See purchases">
          <Big label={plural(today.purchases.count, 'purchase')}>
            <Money paisa={toPaisa(today.purchases.total)} />
          </Big>
        </Card>

        {full ? (
          <>
            <Card title="Customer dues" to={AREAS.customers.path} link="See customers">
              <Big label={`owed by ${plural(full.customerDues.customers, 'customer')}`}>
                <Money paisa={toPaisa(full.customerDues.total)} />
              </Big>
              <PartyRows parties={full.customerDues.top} base={AREAS.customers.path} />
            </Card>
            <Card title="Supplier dues" to={AREAS.suppliers.path} link="See suppliers">
              <Big label={`owed to ${plural(full.supplierDues.suppliers, 'supplier')}`}>
                <Money paisa={toPaisa(full.supplierDues.total)} />
              </Big>
              <PartyRows parties={full.supplierDues.top} base={AREAS.suppliers.path} />
            </Card>

            <Card title="Low stock" to={AREAS.lowStock.path} link="See low stock">
              <Big
                label={
                  full.lowStock.count === 1
                    ? 'product at or below its minimum'
                    : 'products at or below their minimum'
                }
              >
                {String(full.lowStock.count)}
              </Big>
              <Rows>
                {full.lowStock.items.map((p) => (
                  <Row key={p.id} label={<ProductLink id={p.id} code={p.code} name={p.name} />}>
                    <span className="text-warning">{formatQty(toMilli(p.stockQty))}</span> /{' '}
                    {formatQty(toMilli(p.minStock))} {p.unit}
                  </Row>
                ))}
              </Rows>
            </Card>

            <Card title="Top products this month" to={AREAS.products.path} link="See products">
              {full.topProducts.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sales yet this month.</p>
              ) : (
                <Rows>
                  {full.topProducts.items.map((p) => (
                    <Row key={p.id} label={<ProductLink id={p.id} code={p.code} name={p.name} />}>
                      {formatQty(toMilli(p.qty))} {p.unit} · <Money paisa={toPaisa(p.amount)} />
                    </Row>
                  ))}
                </Rows>
              )}
            </Card>
          </>
        ) : null}
      </div>
    </div>
  );
}

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

function PartyRows({
  parties,
  base,
}: {
  parties: { id: string; name: string; balance: string }[];
  base: string;
}) {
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

function ProductLink({ id, code, name }: { id: string; code: string; name: string }) {
  return (
    <Link to={`${AREAS.products.path}/${id}`} className={linkClass}>
      {code} · {name}
    </Link>
  );
}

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
