import { Button, DatePicker, Field } from '@ui';

/** From / To date pickers with a clear button, for ledgers and stock history. */
export function DateRangeFilter({
  from,
  to,
  error,
  onChange,
}: {
  from: string;
  to: string;
  error: string | null;
  onChange: (patch: Partial<{ from: string; to: string }>) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="From" htmlFor="range-from">
        <DatePicker id="range-from" className="w-40" value={from} onValueChange={(v) => onChange({ from: v })} />
      </Field>
      <Field label="To" htmlFor="range-to" error={error ?? undefined}>
        <DatePicker id="range-to" className="w-40" value={to} aria-invalid={Boolean(error)} onValueChange={(v) => onChange({ to: v })} />
      </Field>
      {from || to ? (
        <Button variant="ghost" onClick={() => onChange({ from: '', to: '' })}>
          Clear dates
        </Button>
      ) : null}
    </div>
  );
}
