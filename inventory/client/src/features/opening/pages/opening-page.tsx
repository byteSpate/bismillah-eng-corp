import { RiAddLine, RiDownload2Line, RiInboxArchiveLine, RiLockLine, RiMore2Line, RiUpload2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { divRoundHalfUp } from '@shared/calc';
import { formatBizDate } from '@shared/dates';
import type { OpeningLineView } from '@shared/schemas/opening';
import { COST_PER_PAISA, toCost, toMilli, toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Facts,
  ImportDialog,
  Money,
  PageHeader,
  Skeleton,
  StatusBadge,
  formatQty,
  linkClass,
  toast,
  type Column,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { openingApi } from '../api';
import { OpeningLineDialog } from '../components/opening-line-dialog';
import { useImportOpening, useLockOpening, useOpening, useOpeningLines, usePutOpeningLines, useSetOpeningDate } from '../queries';

const PAGE_SIZE = 25;
const costPaisa = (cost: string) => divRoundHalfUp(BigInt(toCost(cost)), BigInt(COST_PER_PAISA));
type Open = { kind: 'line'; line: OpeningLineView | null } | { kind: 'remove'; line: OpeningLineView } | { kind: 'import' } | { kind: 'lock' } | null;

/**
 * Stock → Opening balance (app-flow.md §4.1 step 6, FR-A2-01…03). Admin only.
 * Draft: enter or import lines, review totals, Lock. Locked: changes need a reason and are logged.
 */
export function OpeningPage() {
  const params = useListParams<'q'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const opening = useOpening();
  const list = useOpeningLines({ page: params.page, limit: PAGE_SIZE, q });
  const setDate = useSetOpeningDate();
  const put = usePutOpeningLines();
  const lock = useLockOpening();
  const importRun = useImportOpening();
  const o = opening.data;
  const locked = o?.status === 'LOCKED';

  const columns: Column<OpeningLineView>[] = [
    { key: 'code', header: 'Code', className: 'whitespace-nowrap', cell: (l) => <span className="font-mono text-xs">{l.product.code}</span> },
    {
      key: 'name',
      header: 'Product',
      cell: (l) => (
        <Link to={`/products/${l.product.id}`} className={linkClass}>
          {l.product.name}
        </Link>
      ),
    },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      cell: (l) => (
        <span className="tabular-nums">
          {formatQty(toMilli(l.qty))} {l.product.unit.shortName}
        </span>
      ),
    },
    { key: 'cost', header: 'Unit cost', align: 'right', cell: (l) => <Money paisa={costPaisa(l.unitCost)} /> },
    { key: 'value', header: 'Value', align: 'right', cell: (l) => <Money paisa={toPaisa(l.value)} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (l) =>
        locked ? (
          <Button variant="ghost" size="sm" onClick={() => setOpen({ kind: 'line', line: l })}>
            Change
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon" aria-label={`Actions for ${l.product.name}`}>
                  <RiMore2Line size={16} />
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setOpen({ kind: 'line', line: l })}>Edit</DropdownMenuItem>
              <DropdownMenuItem destructive onClick={() => setOpen({ kind: 'remove', line: l })}>
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
    },
  ];

  if (!o) return <Skeleton className="h-64 w-full" />;
  const removing = open?.kind === 'remove' ? open.line : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Opening balance"
        meta={<StatusBadge status={o.status} />}
        description={
          locked
            ? 'Posted to stock and the ledgers. A change needs a reason and is logged.'
            : 'The stock on the shelf and the dues on the day the system starts. Review the totals, then Lock.'
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                openingApi.exportFile().catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Export
            </Button>
            {locked ? (
              <Button onClick={() => setOpen({ kind: 'line', line: null })}>
                <RiAddLine size={18} />
                Change a product
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setOpen({ kind: 'import' })}>
                  <RiUpload2Line size={18} />
                  Import
                </Button>
                <Button variant="outline" onClick={() => setOpen({ kind: 'line', line: null })}>
                  <RiAddLine size={18} />
                  Add line
                </Button>
                <Button onClick={() => setOpen({ kind: 'lock' })}>
                  <RiLockLine size={18} />
                  Lock
                </Button>
              </>
            )}
          </>
        }
      />
      <Facts
        items={[
          {
            label: 'Opening date',
            value: locked ? (
              formatBizDate(o.asOfDate)
            ) : (
              <DatePicker
                aria-label="Opening date"
                className="w-40"
                value={o.asOfDate}
                disabled={setDate.isPending}
                onValueChange={(value) => {
                  if (value) setDate.mutate(value, { onError: (err) => showError(err) });
                }}
              />
            ),
          },
          { label: `Stock (${String(o.stockLines)} ${o.stockLines === 1 ? 'line' : 'lines'})`, value: <Money paisa={toPaisa(o.stockValue)} /> },
          { label: `Customer dues (${String(o.customersWithDue)})`, value: <Money paisa={toPaisa(o.customerDues)} /> },
          { label: `Supplier payables (${String(o.suppliersWithPayable)})`, value: <Money paisa={toPaisa(o.supplierPayables)} /> },
          ...(locked && o.lockedAt ? [{ label: 'Locked', value: `${formatDateTime(o.lockedAt)}${o.lockedBy ? ` by ${o.lockedBy.name}` : ''}` }] : []),
        ]}
      />
      <p className="text-sm text-muted-foreground">
        {locked ? 'To change a due, open the ' : 'Dues are entered on each '}
        <Link to="/customers" className={linkClass}>
          customer
        </Link>
        {' or '}
        <Link to="/suppliers" className={linkClass}>
          supplier
        </Link>
        {locked ? ' and choose Change opening due (or payable).' : ', by hand or by import.'}
      </p>

      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(l) => l.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search code or name' }}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiInboxArchiveLine size={32} />}
            title={q ? 'No lines match' : 'No opening stock yet'}
            message={q ? 'Try another search.' : 'Add the stock on the shelf line by line, or import it from Excel.'}
          />
        }
      />

      {open?.kind === 'line' ? <OpeningLineDialog line={open.line} locked={locked} onClose={close} /> : null}
      {open?.kind === 'import' ? (
        <ImportDialog
          title="Import opening stock from Excel"
          description="One row per product: code, quantity and unit cost. A row replaces that product's line; quantity 0 removes it. We check every row first; nothing is saved until you import."
          noun="lines"
          run={(file, commit) => importRun.mutateAsync({ file, commit })}
          onDownloadTemplate={() => {
            openingApi.template().catch((err: unknown) => showError(err));
          }}
          onImported={(r) => {
            toast.success(`Imported ${String(r.toCreate)} new and ${String(r.toUpdate)} updated lines`);
            close();
          }}
          onError={(err) => showError(err)}
          onClose={close}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={`Remove ${removing?.product.name ?? 'this line'}?`}
        description="The product's opening stock line is deleted. Nothing has been posted yet."
        confirmLabel="Remove"
        destructive
        pending={put.isPending}
        onConfirm={() => {
          if (!removing) return;
          put.mutate([{ productId: removing.product.id, qty: '0', unitCost: '0' }], {
            onSuccess: () => {
              close();
              toast.success('Line removed');
            },
            onError: (err) => showError(err),
          });
        }}
      />
      <ConfirmDialog
        open={open?.kind === 'lock'}
        onOpenChange={(isOpen) => !isOpen && close()}
        title="Lock the opening balance?"
        description={`This posts ${String(o.stockLines)} stock ${o.stockLines === 1 ? 'line' : 'lines'} and the dues as of ${formatBizDate(o.asOfDate)}. After locking, changes need a reason and are logged.`}
        confirmLabel="Lock"
        pending={lock.isPending}
        onConfirm={() => {
          lock.mutate(undefined, {
            onSuccess: () => {
              close();
              toast.success('Opening balance locked');
            },
            onError: (err) => showError(err),
          });
        }}
      />
    </div>
  );
}
