import { RiAddLine, RiArrowGoBackLine, RiCloseLine, RiExchangeLine, RiFilePdf2Line, RiInboxArchiveLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import {
  DAMAGE_TYPE_LABELS,
  SUPPLIER_RETURN_RESOLUTIONS,
  SUPPLIER_RETURN_RESOLUTION_LABELS,
  SUPPLIER_RETURN_STATES,
  type SupplierReturnResolution,
  type SupplierReturnState,
} from '@shared/enums';
import type { DamageListItem } from '@shared/schemas/damages';
import type { SupplierReturnLineView, SupplierReturnListItem, SupplierReturnView } from '@shared/schemas/supplier-returns';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Facts,
  Field,
  Input,
  Money,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  buttonVariants,
  linkClass,
  statusOf,
  toast,
  type Column,
  type SelectOption,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { useDamages } from '../../damage/queries';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { newRequestKey } from '../../purchases/api';
import { SupplierPicker, type PickedSupplier } from '../../suppliers/components/supplier-picker';
import { supplierReturnsApi, type SettleKind } from '../api';
import { useCreateSupplierReturn, useSettleSupplierReturn, useSupplierReturn, useSupplierReturns, useVoidSupplierReturn } from '../queries';

const money = (d: string) => <Money paisa={toPaisa(d)} />;
const RESOLUTION_OPTIONS: SelectOption<SupplierReturnResolution>[] = SUPPLIER_RETURN_RESOLUTIONS.map((r) => ({ value: r, label: SUPPLIER_RETURN_RESOLUTION_LABELS[r] }));
const isZero = (qty: string): boolean => !/[1-9]/.test(qty);

/** Puts API errors at `lines.<i>.<field>` on the row they came from; the rest go to a toast. */
function placeErrors(err: unknown, rowOf: (i: number) => string | undefined): Record<string, string> {
  if (!(err instanceof ApiError)) {
    showError(err);
    return {};
  }
  const placed: Record<string, string> = {};
  for (const d of err.details) {
    const m = /^lines\.(\d+)\.(qty|damageId)$/.exec(d.path);
    const row = m ? rowOf(Number(m[1])) : undefined;
    if (row) placed[row] = d.message;
    else if (d.path === 'date' || d.path === 'supplierId') placed[d.path] = d.message;
  }
  if (Object.keys(placed).length < err.details.length || err.details.length === 0) toast.error(err.message);
  return placed;
}

// ---------- new ----------
interface Pick {
  qty: string;
  resolution: SupplierReturnResolution;
}
type HeldRow = DamageListItem & { pick: Pick };

/** New supplier return (app-flow.md §4.7 step 2): supplier, held damage, qty and Replace or Credit per line. */
export function NewSupplierReturnPage() {
  const navigate = useNavigate();
  const create = useCreateSupplierReturn();
  const [key, setKey] = useState(newRequestKey);
  const [supplier, setSupplier] = useState<PickedSupplier | null>(null);
  const [date, setDate] = useState(todayBizDate());
  const [note, setNote] = useState('');
  const [picks, setPicks] = useState<Readonly<Record<string, Pick>>>({});
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const held = useDamages({ page: 1, limit: 100, q: '', type: undefined, state: 'HELD', from: undefined, to: undefined });
  const rows: HeldRow[] = (held.data?.rows ?? []).filter((d) => !isZero(d.heldQty)).map((d) => ({ ...d, pick: picks[d.id] ?? { qty: '', resolution: 'REPLACE' } }));
  const chosen = rows.filter((r) => r.pick.qty.trim() !== '');

  const edit = (id: string, change: Partial<Pick>) => {
    setPicks((cur) => ({ ...cur, [id]: { ...(cur[id] ?? { qty: '', resolution: 'REPLACE' }), ...change } }));
    setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id && k !== 'lines')));
  };

  const save = () => {
    if (!supplier) {
      setErrors({ supplierId: 'Pick a supplier' });
      return;
    }
    if (chosen.length === 0) {
      setErrors({ lines: 'Enter how much of a damage record goes back' });
      return;
    }
    create.mutate(
      {
        input: { supplierId: supplier.id, date, note: note.trim() || null, lines: chosen.map((r) => ({ damageId: r.id, qty: r.pick.qty.trim(), resolution: r.pick.resolution })) },
        key,
      },
      {
        onSuccess: (r) => {
          setKey(newRequestKey());
          toast.success(`${r.returnNo} saved`);
          void navigate(`/stock/supplier-returns/${r.id}`);
        },
        onError: (err) => setErrors(placeErrors(err, (i) => chosen[i]?.id)),
      },
    );
  };

  const columns: Column<HeldRow>[] = [
    {
      key: 'damage',
      header: 'Damage',
      className: 'whitespace-nowrap',
      cell: (d) => (
        <span className="flex flex-col">
          <Link to={`/stock/damage/${d.id}`} className={linkClass}>
            {d.damageNo}
          </Link>
          <span className="text-xs text-muted-foreground">
            {formatBizDate(d.date)} · {DAMAGE_TYPE_LABELS[d.type]}
          </span>
        </span>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      cell: (d) => (
        <span className="flex flex-col">
          <span className="font-semibold">{d.product.name}</span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{d.product.code}</span> · {d.heldQty} {d.product.unit.shortName} held
          </span>
        </span>
      ),
    },
    { key: 'cost', header: 'Cost', align: 'right', cell: (d) => money(d.unitCost) },
    {
      key: 'qty',
      header: 'Sending back',
      align: 'right',
      className: 'w-28',
      cell: (d) => {
        const error = errors[d.id];
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`Sending back, ${d.damageNo} (${d.product.unit.shortName})`}
              inputMode="decimal"
              className="text-right tabular-nums"
              placeholder="0"
              aria-invalid={Boolean(error)}
              value={d.pick.qty}
              onChange={(e) => edit(d.id, { qty: e.target.value })}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'resolution',
      header: 'We ask for',
      className: 'w-36',
      cell: (d) => <Select aria-label={`We ask for, ${d.damageNo}`} value={d.pick.resolution} options={RESOLUTION_OPTIONS} onValueChange={(v) => edit(d.id, { resolution: v })} />,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New supplier return" description="Send held damage back. Replace: the goods come back into stock when they arrive. Credit: what we owe the supplier goes down now, at our cost." />
      <div className="grid max-w-3xl gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-2">
        <Field label="Supplier" htmlFor="return-supplier" error={errors.supplierId}>
          {supplier ? (
            <div id="return-supplier" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
              <span className="flex flex-col">
                <span className="font-semibold">{supplier.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{supplier.code}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => setSupplier(null)}>
                Change
              </Button>
            </div>
          ) : (
            <SupplierPicker
              id="return-supplier"
              invalid={Boolean(errors.supplierId)}
              onPick={(s) => {
                setSupplier(s);
                setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== 'supplierId')));
              }}
            />
          )}
        </Field>
        <Field label="Date" htmlFor="return-date" error={errors.date}>
          <DatePicker id="return-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={setDate} />
        </Field>
      </div>
      {errors.lines ? (
        <p role="alert" className="text-sm text-danger">
          {errors.lines}
        </p>
      ) : null}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(d) => d.id}
        loading={held.isPending}
        empty={<EmptyState icon={<RiInboxArchiveLine size={32} />} title="No held damage" message="Damage that is still held shows up here to send back." />}
      />
      <div className="flex max-w-3xl flex-col gap-4">
        <Field label="Note" htmlFor="return-note" hint="Optional, printed on the slip">
          <Textarea id="return-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div>
          <Button disabled={create.isPending} onClick={save}>
            {create.isPending ? 'Saving…' : 'Save return'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------- list ----------
const PAGE_SIZE = 25;
const ANY = 'ALL';
const STATE_OPTIONS: SelectOption<SupplierReturnState | typeof ANY>[] = [{ value: ANY, label: 'Any state' }, ...SUPPLIER_RETURN_STATES.map((s) => ({ value: s, label: statusOf(s).label }))];

const COLUMNS: Column<SupplierReturnListItem>[] = [
  {
    key: 'no',
    header: 'Return',
    className: 'whitespace-nowrap',
    cell: (r) => (
      <Link to={`/stock/supplier-returns/${r.id}`} className={linkClass}>
        {r.returnNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatBizDate(r.date) },
  {
    key: 'supplier',
    header: 'Supplier',
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-semibold">{r.supplier.name}</span>
        <span className="font-mono text-xs text-muted-foreground">{r.supplier.code}</span>
      </span>
    ),
  },
  { key: 'value', header: 'Value', align: 'right', cell: (r) => money(r.value) },
  { key: 'credit', header: 'Credit', align: 'right', cell: (r) => money(r.creditAmount) },
  { key: 'state', header: 'State', cell: (r) => <StatusBadge status={r.status === 'VOIDED' ? 'VOIDED' : r.state} /> },
];

/** Supplier returns, newest first (FR-A6-02). Admin and Manager. */
export function SupplierReturnsPage() {
  const params = useListParams<'q' | 'state'>();
  const dates = useDateRange();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const state = SUPPLIER_RETURN_STATES.find((s) => s === params.get('state'));
  const list = useSupplierReturns({ page: params.page, limit: PAGE_SIZE, q, state, ...dates.range });
  const filtered = q !== '' || state !== undefined || dates.range.from !== undefined || dates.range.to !== undefined;

  return (
    <>
      <PageHeader
        title="Supplier returns"
        description="Held damage sent back to suppliers, for a replacement or credit."
        actions={
          <Link to="/stock/supplier-returns/new" className={buttonVariants()}>
            <RiAddLine size={18} />
            New return
          </Link>
        }
      />
      <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search return no.' }}
        toolbar={<Select aria-label="Filter by state" className="w-48" value={state ?? ANY} options={STATE_OPTIONS} onValueChange={(v) => params.update({ state: v === ANY ? undefined : v })} />}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiArrowGoBackLine size={32} />}
            title={filtered ? 'No returns match' : 'No supplier returns yet'}
            message={filtered ? 'Try another search or filter.' : 'Send held damage back to a supplier from here.'}
          />
        }
      />
    </>
  );
}

// ---------- one return ----------
const qtyOf = (q: string, l: SupplierReturnLineView) => `${q} ${l.product.unit.shortName}`;

const LINE_COLUMNS: Column<SupplierReturnLineView>[] = [
  {
    key: 'product',
    header: 'Product',
    cell: (l) => (
      <span className="flex flex-col">
        <span className="font-semibold">{l.product.name}</span>
        <span className="text-xs text-muted-foreground">
          <span className="font-mono">{l.product.code}</span> ·{' '}
          <Link to={`/stock/damage/${l.damage.id}`} className={linkClass}>
            {l.damage.damageNo}
          </Link>{' '}
          {DAMAGE_TYPE_LABELS[l.damage.type]}
        </span>
      </span>
    ),
  },
  { key: 'qty', header: 'Quantity', align: 'right', className: 'tabular-nums', cell: (l) => qtyOf(l.qty, l) },
  { key: 'cost', header: 'Cost', align: 'right', cell: (l) => money(l.unitCost) },
  { key: 'value', header: 'Value', align: 'right', cell: (l) => money(l.value) },
  { key: 'resolution', header: 'We ask for', cell: (l) => SUPPLIER_RETURN_RESOLUTION_LABELS[l.resolution] },
  { key: 'replaced', header: 'Replaced', align: 'right', className: 'tabular-nums', cell: (l) => (l.resolution === 'REPLACE' ? qtyOf(l.replacedQty, l) : '—') },
  { key: 'open', header: 'Still to come', align: 'right', className: 'tabular-nums', cell: (l) => (l.resolution === 'REPLACE' ? qtyOf(l.openQty, l) : '—') },
  { key: 'credit', header: 'Credit', align: 'right', cell: (l) => money(l.creditAmount) },
];

/** One supplier return (app-flow.md §4.7 step 3): slip, replacements in, switch to credit, Admin void. */
export function SupplierReturnPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useSupplierReturn(id);
  const voidIt = useVoidSupplierReturn();
  const [open, setOpen] = useState<SettleKind | 'void' | null>(null);
  const r = found.data;
  if (!r) return <Skeleton className="h-64 w-full" />;

  const active = r.status === 'ACTIVE';
  const waiting = active && r.openLines > 0;
  const voidable = active && can('records.void') && r.lines.every((l) => isZero(l.replacedQty));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={r.returnNo}
        meta={<StatusBadge status={active ? r.state : 'VOIDED'} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                supplierReturnsApi.pdf(r.id, r.returnNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print slip
            </Button>
            {waiting ? (
              <>
                <Button variant="outline" onClick={() => setOpen('credit')}>
                  <RiExchangeLine size={18} />
                  Switch to credit
                </Button>
                <Button onClick={() => setOpen('replacements')}>
                  <RiInboxArchiveLine size={18} />
                  Receive replacement
                </Button>
              </>
            ) : null}
            {voidable ? (
              <Button variant="outline" onClick={() => setOpen('void')}>
                <RiCloseLine size={18} />
                Void
              </Button>
            ) : null}
          </>
        }
      />
      <Facts
        items={[
          {
            label: 'Supplier',
            value: (
              <Link to={`/suppliers/${r.supplier.id}`} className={linkClass}>
                {r.supplier.name} ({r.supplier.code})
              </Link>
            ),
          },
          { label: 'Date', value: formatBizDate(r.date) },
          { label: 'Value at cost', value: money(r.value) },
          { label: 'Credit', value: money(r.creditAmount) },
          { label: 'Prepared by', value: r.createdBy ?? '—' },
          ...(r.note ? [{ label: 'Note', value: r.note }] : []),
        ]}
      />
      {r.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {r.void.by} on {formatDateTime(r.void.at)}: {r.void.reason}
        </p>
      ) : null}
      <DataTable columns={LINE_COLUMNS} rows={r.lines} rowKey={(l) => l.damage.id} empty={<EmptyState title="No lines" />} />
      {r.settlements.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">History</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {r.settlements.map((s) => (
              <li key={s.at} className="rounded-lg border border-border bg-card p-3">
                <span className="font-semibold">{s.kind === 'REPLACEMENT' ? 'Replacement received' : 'Switched to credit'}</span> on {formatBizDate(s.date)}:{' '}
                {s.lines.map((x) => `${x.productCode} × ${x.qty}`).join(', ')}
                {s.kind === 'CREDIT' ? (
                  <>
                    {' '}
                    (<Money paisa={s.lines.reduce((sum, x) => sum + toPaisa(x.amount), 0)} />)
                  </>
                ) : null}
                <span className="text-muted-foreground">
                  {' '}
                  · {s.by ?? 'Unknown'}
                  {s.note ? ` · ${s.note}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open === 'replacements' || open === 'credit' ? <SettleDialog r={r} kind={open} onClose={() => setOpen(null)} /> : null}
      <ConfirmDialog
        open={open === 'void'}
        onOpenChange={(isOpen) => !isOpen && setOpen(null)}
        title={`Void ${r.returnNo}?`}
        description="The goods go back to held damage and any credit from this return is taken back. This can’t be undone."
        confirmLabel="Void"
        destructive
        requireReason
        pending={voidIt.isPending}
        onConfirm={(reason) =>
          voidIt.mutate(
            { id: r.id, reason },
            {
              onSuccess: () => {
                setOpen(null);
                toast.success(`${r.returnNo} voided`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}

/** Replacements that arrived, or open qty the supplier won't replace, per line. */
function SettleDialog({ r, kind, onClose }: { r: SupplierReturnView; kind: SettleKind; onClose: () => void }) {
  const settle = useSettleSupplierReturn();
  const [key] = useState(newRequestKey);
  const [date, setDate] = useState(todayBizDate());
  const [note, setNote] = useState('');
  const open = r.lines.filter((l) => !isZero(l.openQty));
  const [qty, setQty] = useState<Readonly<Record<string, string>>>({});
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const replacing = kind === 'replacements';

  const save = () => {
    const lines = open.map((l) => ({ damageId: l.damage.id, qty: (qty[l.damage.id] ?? '').trim() || '0' }));
    if (lines.every((l) => isZero(l.qty))) {
      setErrors({ lines: 'Enter a quantity on at least one line' });
      return;
    }
    settle.mutate(
      { id: r.id, kind, input: { date, note: note.trim() || null, lines }, key },
      {
        onSuccess: (saved) => {
          toast.success(replacing ? `Replacement received on ${saved.returnNo}` : `Credit recorded on ${saved.returnNo}`);
          onClose();
        },
        onError: (err) => setErrors(placeErrors(err, (i) => open[i]?.damage.id)),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>{replacing ? 'Receive replacement' : 'Switch to credit'}</DialogTitle>
        <DialogDescription>
          {replacing ? 'Replacements go into saleable stock at the cost of the goods sent back.' : 'The supplier won’t replace these: what we owe them goes down by their cost.'}
        </DialogDescription>
        <div className="flex flex-col gap-4">
          {open.map((l) => (
            <Field
              key={l.damage.id}
              label={`${l.product.name} (${l.damage.damageNo})`}
              htmlFor={`settle-${l.damage.id}`}
              hint={`${l.openQty} ${l.product.unit.shortName} still to come`}
              error={errors[l.damage.id]}
            >
              <Input
                id={`settle-${l.damage.id}`}
                inputMode="decimal"
                className="text-right tabular-nums"
                placeholder="0"
                aria-invalid={Boolean(errors[l.damage.id])}
                value={qty[l.damage.id] ?? ''}
                onChange={(e) => setQty((cur) => ({ ...cur, [l.damage.id]: e.target.value }))}
              />
            </Field>
          ))}
          {errors.lines ? (
            <p role="alert" className="text-sm text-danger">
              {errors.lines}
            </p>
          ) : null}
          <Field label="Date" htmlFor="settle-date" error={errors.date}>
            <DatePicker id="settle-date" value={date} onValueChange={setDate} />
          </Field>
          <Field label="Note" htmlFor="settle-note" hint="Optional">
            <Input id="settle-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={settle.isPending} onClick={save}>
            {settle.isPending ? 'Saving…' : replacing ? 'Receive' : 'Record credit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
