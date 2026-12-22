import { RiBarChartBoxLine } from '@remixicon/react';
import type { ReactNode } from 'react';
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
} from '@ui';

export const money = (value: string) => <Money paisa={toPaisa(value)} />;
export const less = (value: string) => <Money paisa={-toPaisa(value)} />;
export const qty = (value: string, unit = '') => `${formatQty(toMilli(value))} ${unit}`.trim();

/** One column of a report: its header, its cell, and whether it is a number (right-aligned). */
export interface Column<R> {
  header: string;
  cell: (row: R) => ReactNode;
  num?: boolean;
}

/** Loading, error and empty states shared by every report. */
export function ReportFrame<T>({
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
  return <>{children(query.data)}</>;
}

/**
 * A report table: the rows, then a bold total row. `total` gives the total row's cell per column
 * (by index); the first column carries the label.
 */
export function ReportTable<R extends { id: string }>({
  columns,
  rows,
  total,
  caption,
}: {
  columns: Column<R>[];
  rows: R[];
  total?: (ReactNode | null)[];
  caption?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      {caption ? <h2 className="text-sm font-semibold text-muted-foreground">{caption}</h2> : null}
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((c) => (
                <TableHead key={c.header} className={cn(c.num && 'text-right')}>
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                {columns.map((c) => (
                  <TableCell key={c.header} className={cn(c.num && 'text-right tabular-nums')}>
                    {c.cell(r)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {total ? (
              <TableRow className="font-semibold">
                {columns.map((c, i) => (
                  <TableCell key={c.header} className={cn(c.num && 'text-right tabular-nums')}>
                    {i === 0 ? 'Total' : total[i]}
                  </TableCell>
                ))}
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
