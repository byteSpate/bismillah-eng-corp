import { RiDownloadLine } from '@remixicon/react';
import { useState } from 'react';
import { ENG_REPORT_LABELS, ENG_REPORTS, type EngReport, type ReportRange } from '@shared/schemas/reports';
import { Button, PageHeader, Select, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams } from '../../../lib/use-list-params';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { reportsApi } from '../api';
import {
  ChallanCostView,
  ExpensesView,
  PartyDuesView,
  ProfitLossView,
  StockView,
} from '../components/report-views';
import { PRESETS, PRESET_LABELS, presetOf, presetRange } from '../range';

const REPORT_OPTIONS: SelectOption<EngReport>[] = ENG_REPORTS.map((r) => ({
  value: r,
  label: ENG_REPORT_LABELS[r],
}));
const DEFAULT_REPORT: EngReport = 'profit-loss';

function ReportBody({ name, range }: { name: EngReport; range: ReportRange }) {
  switch (name) {
    case 'receivables':
    case 'payables':
      return <PartyDuesView kind={name} range={range} />;
    case 'expenses':
      return <ExpensesView range={range} />;
    case 'challan-cost':
      return <ChallanCostView range={range} />;
    case 'stock':
      return <StockView range={range} />;
    case 'profit-loss':
      return <ProfitLossView range={range} />;
  }
}

/**
 * Reports (app-flow.md §4.9, §5.2a; FR-B7-03, FR-B8-05): pick a report and a date range (presets or
 * custom), view it, export it to Excel or PDF. The report and range live in the URL. Admin only.
 */
export function ReportsPage() {
  const params = useListParams<'report'>();
  const name = ENG_REPORTS.find((r) => r === params.get('report')) ?? DEFAULT_REPORT;
  const dates = useDateRange();
  const fallback = presetRange('thisMonth');
  const range: ReportRange = { from: dates.raw.from || fallback.from, to: dates.raw.to || fallback.to };
  const valid = !dates.error && range.from <= range.to;
  const active = presetOf(range);
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);

  const download = (format: 'xlsx' | 'pdf') => {
    setBusy(format);
    reportsApi
      .export(name, range, format)
      .catch((err: unknown) => showError(err))
      .finally(() => setBusy(null));
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reports"
        description="Pick a report and a date range, then export it to Excel or PDF."
        actions={
          <>
            <Button variant="outline" disabled={!valid || busy !== null} onClick={() => download('xlsx')}>
              <RiDownloadLine size={18} />
              Excel
            </Button>
            <Button variant="outline" disabled={!valid || busy !== null} onClick={() => download('pdf')}>
              <RiDownloadLine size={18} />
              PDF
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-end gap-4">
        <Select
          aria-label="Report"
          className="w-56"
          value={name}
          options={REPORT_OPTIONS}
          onValueChange={(value) => params.update({ report: value })}
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="Date presets">
          {PRESETS.map((p) => (
            <Button
              key={p}
              variant={active === p ? 'outline' : 'ghost'}
              aria-pressed={active === p}
              onClick={() => dates.set(presetRange(p))}
            >
              {PRESET_LABELS[p]}
            </Button>
          ))}
        </div>
        <DateRangeFilter from={range.from} to={range.to} error={dates.error} onChange={dates.set} />
      </div>
      {valid ? <ReportBody name={name} range={range} /> : null}
    </div>
  );
}
