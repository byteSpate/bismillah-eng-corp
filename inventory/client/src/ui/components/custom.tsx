import { RiAddLine, RiArrowLeftSLine, RiArrowRightSLine, RiDeleteBinLine, RiSearchLine } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { formatMoney } from '../lib/format';
import { statusOf } from '../status';
import { Badge } from './badge';
import { Button } from './button';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './dialog';
import { Field, Input, Textarea } from './input';
import { Skeleton } from './skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

/* ---------- Money ---------- */

/** ৳ 1,23,456.00; negative values in danger with parentheses. Always tabular. */
export function Money({ paisa, className }: { paisa: number; className?: string }) {
  return (
    <span className={cn('tabular-nums whitespace-nowrap', paisa < 0 && 'text-danger', className)}>
      {formatMoney(paisa)}
    </span>
  );
}

/* ---------- StatusBadge ---------- */

export function StatusBadge({ status }: { status: string }) {
  const { tone, label } = statusOf(status);
  return <Badge tone={tone}>{label}</Badge>;
}

/* ---------- PageHeader ---------- */

export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="page-header flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1">
        <div className="flex items-center gap-3">
          <h1 className="truncate text-xl font-semibold">{title}</h1>
          {meta}
        </div>
        {description ? <p className="text-sm text-pretty text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ---------- EmptyState ---------- */

export function EmptyState({
  icon,
  title,
  message,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  message?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
      {icon ? <div className="mb-1 text-muted-foreground">{icon}</div> : null}
      <p className="section-title">{title}</p>
      {message ? <p className="max-w-sm text-sm text-muted-foreground">{message}</p> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

/* ---------- ConfirmDialog ---------- */

/**
 * Confirm a risky action. With `requireReason`, the user must type a reason (void, unlock …),
 * and `onConfirm` gets it. The dialog stays open while `pending`.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  requireReason = false,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  pending?: boolean;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const blocked = pending || (requireReason && reason.trim().length < 3);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setReason('');
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        {requireReason ? (
          <Field label="Reason" htmlFor="confirm-reason" hint="At least 3 characters. Saved in the audit log.">
            <Textarea
              id="confirm-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </Field>
        ) : null}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</AlertDialogClose>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={blocked}
            onClick={() => {
              onConfirm(reason.trim());
            }}
          >
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------- DataTable ---------- */

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

/** Table with search, pagination and empty/loading states built in. Paging is server-side. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  search,
  pagination,
  empty,
  onRowClick,
  toolbar,
}: {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  search?: { value: string; onChange: (value: string) => void; placeholder?: string };
  pagination?: { page: number; limit: number; total: number; onPageChange: (page: number) => void };
  empty: ReactNode;
  onRowClick?: (row: T) => void;
  toolbar?: ReactNode;
}) {
  const pages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.limit)) : 1;
  return (
    <div className="flex flex-col gap-4">
      {search || toolbar ? (
        <div className="flex flex-wrap items-end gap-2">
          {search ? (
            <div className="relative w-full max-w-xs">
              <RiSearchLine
                size={16}
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={search.placeholder ?? 'Search'}
                placeholder={search.placeholder ?? 'Search'}
                value={search.value}
                onChange={(e) => {
                  search.onChange(e.target.value);
                }}
                className="pl-9"
              />
            </div>
          ) : null}
          {toolbar}
        </div>
      ) : null}
      <div className="panel overflow-hidden">
        {/* A wide table scrolls sideways on a phone rather than squeezing names to one word a line. */}
        <Table className={cn(columns.length > 6 ? 'min-w-4xl' : columns.length > 4 && 'min-w-xl')}>
          <TableHeader>
            <TableRow>
              {columns.map((c) => (
                <TableHead key={c.key} className={cn(c.align === 'right' && 'text-right', c.className)}>
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading
              ? Array.from({ length: 5 }, (_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    {columns.map((c) => (
                      <TableCell key={c.key}>
                        <Skeleton className="h-4 w-full max-w-32" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              : rows.map((row) => (
                  <TableRow
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn('transition-colors hover:bg-muted motion-reduce:transition-none', onRowClick && 'cursor-pointer')}
                  >
                    {columns.map((c) => (
                      <TableCell
                        key={c.key}
                        className={cn(c.align === 'right' && 'text-right tabular-nums', c.className)}
                      >
                        {c.cell(row)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
          </TableBody>
        </Table>
        {!loading && rows.length === 0 ? empty : null}
      {pagination && pagination.total > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-border py-1.5 pl-2 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {(pagination.page - 1) * pagination.limit + 1}–{Math.min(pagination.page * pagination.limit, pagination.total)}{' '}
            of {pagination.total}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              <RiArrowLeftSLine size={18} />
            </Button>
            <span className="tabular-nums">
              {pagination.page} / {pages}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next page"
              disabled={pagination.page >= pages}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              <RiArrowRightSLine size={18} />
            </Button>
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}

/* ---------- LineItems ---------- */

export interface LineColumn<T> {
  key: string;
  header: string;
  render: (row: T, index: number) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

/**
 * Editable item rows for sale, purchase, PO, challan and invoice. The form owns the rows
 * (react-hook-form useFieldArray); this only lays them out with add/remove.
 */
export function LineItems<T>({
  columns,
  rows,
  rowKey,
  onAdd,
  onRemove,
  addLabel = 'Add item',
  footer,
  minRows = 1,
}: {
  columns: readonly LineColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  onAdd: () => void;
  onRemove: (index: number) => void;
  addLabel?: string;
  footer?: ReactNode;
  minRows?: number;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="panel overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              {columns.map((c) => (
                <TableHead key={c.key} className={cn(c.align === 'right' && 'text-right', c.className)}>
                  {c.header}
                </TableHead>
              ))}
              <TableHead className="w-12">
                <span className="sr-only">Remove</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={rowKey(row, index)}>
                <TableCell className="text-muted-foreground tabular-nums">{index + 1}</TableCell>
                {columns.map((c) => (
                  <TableCell key={c.key} className={cn('py-2', c.align === 'right' && 'text-right', c.className)}>
                    {c.render(row, index)}
                  </TableCell>
                ))}
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove line ${index + 1}`}
                    disabled={rows.length <= minRows}
                    onClick={() => onRemove(index)}
                  >
                    <RiDeleteBinLine size={16} />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Button variant="outline" size="sm" onClick={onAdd}>
          <RiAddLine size={18} />
          {addLabel}
        </Button>
        {footer}
      </div>
    </div>
  );
}

/* ---------- Facts ---------- */

/** The facts grid of a detail page: label over value, 2–4 columns by width. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 panel py-4 md:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="wrap-break-word text-sm font-semibold">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A text link inside a table or text (e.g. a name that opens its detail page). */
export const linkClass =
  'font-semibold text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring';
