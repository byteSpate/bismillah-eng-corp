import { useEffect, useRef, useState, type ReactNode } from 'react';
import { axisTicks, shortTaka } from '../lib/chart';
import { cn } from '../lib/cn';
import { formatMoney } from '../lib/format';

/** Counts up to `value` when it first shows, and on to a new value when it changes. */
export function CountUp({ value, format }: { value: number; format: (value: number) => ReactNode }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    const began = performance.now();
    const length = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700;
    let frame = 0;
    const step = (now: number) => {
      const t = length === 0 ? 1 : Math.min(1, Math.max(0, (now - began) / length));
      from.current = t === 1 ? value : Math.round(start + (value - start) * (1 - (1 - t) ** 4));
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}

/** A leading amount: the taka large, the paisa small beside it, so the eye lands on what matters. */
export function MoneyFigure({ paisa }: { paisa: number }) {
  return (
    <span className="text-3xl font-semibold whitespace-nowrap">
      <CountUp
        value={paisa}
        format={(v) => {
          const [taka, rest] = formatMoney(v).split('.');
          return (
            <>
              {taka}
              <span className="text-base text-muted-foreground">.{rest}</span>
            </>
          );
        }}
      />
    </span>
  );
}

export interface ColumnPoint {
  key: string;
  /** Under the column. */
  tick: string;
  /** Heads the tooltip and the table read out by screen readers. */
  title: string;
  /** One amount in paisa per series. */
  values: readonly number[];
  /** Drawn grey: context for the columns that matter. */
  quiet?: boolean;
}

/** Amounts over time as columns, one axis from 0. Hover shows the figures; screen readers get a table. */
export function ColumnChart({
  label,
  series,
  points,
}: {
  label: string;
  series: readonly { name: string; tone: string }[];
  points: readonly ColumnPoint[];
}) {
  const ticks = axisTicks(Math.max(0, ...points.flatMap((p) => p.values)));
  const top = ticks[ticks.length - 1] ?? 1;
  const last = points.length - 1;
  const share = (v: number) => `${String((Math.max(0, v) / top) * 100)}%`;
  return (
    <div className="relative">
      <div aria-hidden className="relative ml-12 h-56 sm:h-64">
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 border-t border-border" style={{ bottom: share(t) }}>
            <span className="absolute -left-12 w-10 -translate-y-1/2 text-right text-xs text-muted-foreground tabular-nums">
              {shortTaka(t)}
            </span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {points.map((p, i) => (
            <div
              key={p.key}
              className="group relative flex h-full flex-1 items-end justify-center gap-0.5 px-0.5 hover:bg-muted/70"
            >
              {series.map((s, n) => (
                <div
                  key={s.name}
                  className={cn(
                    'grow-up relative w-full max-w-6 rounded-t-sm',
                    p.quiet ? 'bg-input' : s.tone,
                  )}
                  style={{ height: share(p.values[n] ?? 0), animationDelay: `${String(i * 25)}ms` }}
                />
              ))}
              <div
                className={cn(
                  'pointer-events-none absolute top-0 z-10 hidden flex-col gap-1 rounded-lg border border-border bg-popover px-3 py-2 text-xs whitespace-nowrap shadow-lg group-hover:flex',
                  i > last / 2 ? 'right-full' : 'left-full',
                )}
              >
                <span className="text-muted-foreground">{p.title}</span>
                {series.map((s, n) => (
                  <span key={s.name} className="flex items-center gap-2">
                    <span className={cn('size-2', p.quiet ? 'bg-input' : s.tone)} />
                    {series.length > 1 ? s.name : null}
                    <span className="ml-auto text-sm font-semibold tabular-nums">
                      {formatMoney(p.values[n] ?? 0)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="ml-12 flex pt-2">
        {points.map((p, i) => (
          <span
            key={p.key}
            className="flex w-0 flex-1 justify-center text-xs whitespace-nowrap text-muted-foreground tabular-nums"
          >
            <span
              className={cn(
                points.length > 8 && (last - i) % 4 !== 0 && 'max-sm:hidden',
                points.length > 8 && (last - i) % 2 !== 0 && 'max-xl:hidden',
              )}
            >
              {p.tick}
            </span>
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th>Period</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <th>{p.title}</th>
              {series.map((s, n) => (
                <td key={s.name}>{formatMoney(p.values[n] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A thin bar filled to `share` (0 to 1). The figure beside it says the same, so it is hidden from screen readers. */
export function ShareBar({ share, tone = 'bg-primary' }: { share: number; tone?: string }) {
  return (
    <span aria-hidden className="block h-1 bg-muted">
      <span
        className={cn('grow-right block h-full', tone)}
        style={{ width: `${String(Math.min(1, Math.max(0, share)) * 100)}%` }}
      />
    </span>
  );
}
