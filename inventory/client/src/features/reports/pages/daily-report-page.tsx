import { RiDownloadLine } from '@remixicon/react';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { isBizDate, todayBizDate } from '@shared/dates';
import { Button, DatePicker, Field, PageHeader, linkClass } from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams } from '../../../lib/use-list-params';
import { reportKeys, reportsApi } from '../api';
import { ReportFrame, ReportTable, money } from '../components/report-table';
import { presetRange } from '../range';

function Figure({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1 py-4 lg:px-6 lg:first:pl-0 lg:last:pr-0">
      <h2 className="text-sm text-muted-foreground">{label}</h2>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-sm text-muted-foreground">{note}</p>
    </section>
  );
}

/**
 * The Daily report (app-flow.md §4.9; FR-A8-03; owner 2026-12-22): one day at the counter, the same
 * for every role. That day's sales, the money received by method, exchanges and refunds paid; no
 * costs or profit. The date lives in the URL.
 */
export function DailyReportPage() {
  const params = useListParams<'date'>();
  const raw = params.get('date');
  const date = isBizDate(raw) ? raw : todayBizDate();
  const query = useQuery({ queryKey: reportKeys.daily(date), queryFn: () => reportsApi.daily(date) });
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const today = todayBizDate();
  const yesterday = presetRange('yesterday').from;

  const download = (format: 'xlsx' | 'pdf') => {
    setBusy(format);
    reportsApi
      .exportDaily(date, format)
      .catch((err: unknown) => showError(err))
      .finally(() => setBusy(null));
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Daily report"
        description="One day at the counter: sales, money received, exchanges and refunds."
        actions={
          <>
            <Button variant="outline" disabled={busy !== null} onClick={() => download('xlsx')}>
              <RiDownloadLine size={18} />
              Excel
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => download('pdf')}>
              <RiDownloadLine size={18} />
              PDF
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Date presets">
          {[
            { label: 'Today', value: today },
            { label: 'Yesterday', value: yesterday },
          ].map((p) => (
            <Button
              key={p.label}
              variant={date === p.value ? 'outline' : 'ghost'}
              aria-pressed={date === p.value}
              onClick={() => params.update({ date: p.value })}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <Field label="Date" htmlFor="daily-date">
          <DatePicker
            id="daily-date"
            className="w-40"
            value={date}
            onValueChange={(v) => params.update({ date: v })}
          />
        </Field>
      </div>
      <ReportFrame query={query} isEmpty={() => false} emptyTitle="">
        {(r) => (
          <div className="flex flex-col gap-4">
            <div className="panel grid sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-border">
              <Figure
                label="Sales"
                value={money(r.sales.total)}
                note={`${r.sales.count} sales, VAT ${r.sales.vat}`}
              />
              <Figure
                label="Money received"
                value={money(r.received.total)}
                note="Sales, later payments and exchange top-ups"
              />
              <Figure
                label="Exchanges"
                value={money(r.exchanges.difference)}
                note={`${r.exchanges.count} exchanges, net difference`}
              />
              <Figure
                label="Refunds paid"
                value={money(r.refunds.amount)}
                note={`${r.refunds.count} refunds`}
              />
            </div>
            {r.sales.rows.length > 0 ? (
              <ReportTable
                caption="Sales"
                columns={[
                  {
                    header: 'No.',
                    cell: (x) => (
                      <Link to={`/sales/${x.id}`} className={linkClass}>
                        {x.saleNo}
                      </Link>
                    ),
                  },
                  { header: 'Customer', cell: (x) => x.customer.name },
                  { header: 'VAT', cell: (x) => money(x.vat), num: true },
                  { header: 'Total', cell: (x) => money(x.total), num: true },
                  { header: 'Paid', cell: (x) => money(x.paid), num: true },
                ]}
                rows={r.sales.rows}
                total={[null, null, money(r.sales.vat), money(r.sales.total), null]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">No sales on this day.</p>
            )}
            {r.received.byMethod.length > 0 ? (
              <ReportTable
                caption="Money received"
                columns={[
                  { header: 'Method', cell: (x) => x.method },
                  { header: 'Payments', cell: (x) => x.count, num: true },
                  { header: 'Amount', cell: (x) => money(x.amount), num: true },
                ]}
                rows={r.received.byMethod.map((m) => ({ ...m, id: m.method }))}
                total={[null, null, money(r.received.total)]}
              />
            ) : null}
          </div>
        )}
      </ReportFrame>
    </div>
  );
}
