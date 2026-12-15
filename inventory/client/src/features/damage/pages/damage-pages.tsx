import { zodResolver } from '@hookform/resolvers/zod';
import { RiAddLine, RiArrowGoBackLine, RiDeleteBin6Line, RiErrorWarningLine, RiFilePdf2Line } from '@remixicon/react';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { DAMAGE_STATES, DAMAGE_TYPES, DAMAGE_TYPE_LABELS, type DamageState, type DamageType } from '@shared/enums';
import { createDamageSchema, type CreateDamageFormInput, type CreateDamageInput, type DamageListItem } from '@shared/schemas/damages';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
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
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { newRequestKey } from '../../purchases/api';
import { damagesApi, type DamageFilters } from '../api';
import { useDamage, useDamages, useReportDamage, useRestoreDamage, useWriteOffDamage } from '../queries';

const money = (d: string) => <Money paisa={toPaisa(d)} />;
const qtyOf = (d: { qty: string; product: { unit: { shortName: string } } }) => `${d.qty} ${d.product.unit.shortName}`;
const TYPE_OPTIONS: SelectOption<DamageType>[] = DAMAGE_TYPES.map((t) => ({ value: t, label: DAMAGE_TYPE_LABELS[t] }));

// ---------- report ----------
/** Report damage (app-flow.md §4.7 step 1): product, qty, type, reason. Staff, Manager, Admin. */
export function ReportDamagePage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const report = useReportDamage();
  const [key, setKey] = useState(newRequestKey);
  const [product, setProduct] = useState<PickedProduct | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const form = useForm<CreateDamageFormInput, unknown, CreateDamageInput>({
    resolver: zodResolver(createDamageSchema),
    defaultValues: { date: todayBizDate(), productId: '', qty: '', type: 'BROKEN', reason: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const [date, type] = useWatch({ control: form.control, name: ['date', 'type'] });
  const fields: Path<CreateDamageFormInput>[] = ['date', 'productId', 'qty', 'type', 'reason'];

  const submit = form.handleSubmit(async () => {
    try {
      const saved = await report.mutateAsync({ input: form.getValues(), key });
      toast.success(`${saved.damageNo} reported`);
      if (can('damage.manage')) {
        void navigate(`/stock/damage/${saved.id}`);
        return;
      }
      setLast(`${saved.damageNo}: ${qtyOf(saved)} ${saved.product.name}`);
      setProduct(null);
      setKey(newRequestKey());
      form.reset({ date: todayBizDate(), productId: '', qty: '', type: 'BROKEN', reason: '' });
    } catch (err) {
      showError(err, { setError: form.setError, fields });
    }
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Report damage" description="Broken, faulty, expired or lost goods leave saleable stock and are held until Admin decides what happens to them." />
      {last ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Reported {last}.
        </p>
      ) : null}
      <form noValidate onSubmit={(e) => void submit(e)} className="flex max-w-2xl flex-col gap-4 rounded-lg border border-border bg-card p-4">
        <Field label="Product" htmlFor="damage-product" error={errors.productId?.message}>
          {product ? (
            <div id="damage-product" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
              <span className="flex flex-col">
                <span className="font-semibold">{product.name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {product.code}
                  {product.stockQty ? ` · ${product.stockQty} ${product.unit.shortName} in stock` : ''}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setProduct(null);
                  form.setValue('productId', '');
                }}
              >
                Change
              </Button>
            </div>
          ) : (
            <ProductPicker
              id="damage-product"
              invalid={Boolean(errors.productId)}
              onPick={(p) => {
                setProduct(p);
                form.setValue('productId', p.id, { shouldValidate: true });
              }}
            />
          )}
        </Field>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Quantity" htmlFor="damage-qty" error={errors.qty?.message} hint={product?.unit.shortName}>
            <Input id="damage-qty" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.qty)} {...form.register('qty')} />
          </Field>
          <Field label="Type" htmlFor="damage-type">
            <Select id="damage-type" aria-label="Damage type" value={type} options={TYPE_OPTIONS} onValueChange={(v) => form.setValue('type', v)} />
          </Field>
          <Field label="Date" htmlFor="damage-date" error={errors.date?.message}>
            <DatePicker id="damage-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
          </Field>
        </div>
        <Field label="Reason" htmlFor="damage-reason" error={errors.reason?.message}>
          <Textarea id="damage-reason" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
        </Field>
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Report damage'}
          </Button>
        </div>
      </form>
    </div>
  );
}

// ---------- list ----------
const PAGE_SIZE = 25;
const ANY = 'ALL';
const STATE_OPTIONS: SelectOption<DamageState | typeof ANY>[] = [{ value: ANY, label: 'Any state' }, ...DAMAGE_STATES.map((s) => ({ value: s, label: statusOf(s).label }))];
const TYPE_FILTER: SelectOption<DamageType | typeof ANY>[] = [{ value: ANY, label: 'Any type' }, ...TYPE_OPTIONS];

const COLUMNS: Column<DamageListItem>[] = [
  {
    key: 'no',
    header: 'Damage',
    className: 'whitespace-nowrap',
    cell: (d) => (
      <Link to={`/stock/damage/${d.id}`} className={linkClass}>
        {d.damageNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (d) => formatBizDate(d.date) },
  {
    key: 'product',
    header: 'Product',
    cell: (d) => (
      <span className="flex flex-col">
        <span className="font-semibold">{d.product.name}</span>
        <span className="font-mono text-xs text-muted-foreground">{d.product.code}</span>
      </span>
    ),
  },
  { key: 'type', header: 'Type', cell: (d) => DAMAGE_TYPE_LABELS[d.type] },
  { key: 'qty', header: 'Quantity', align: 'right', className: 'tabular-nums', cell: qtyOf },
  { key: 'value', header: 'Value', align: 'right', cell: (d) => money(d.value) },
  { key: 'state', header: 'State', cell: (d) => <StatusBadge status={d.state} /> },
];

/** Damage records, newest first (FR-A6-01/03). Admin and Manager; print the filtered report. */
export function DamagesPage() {
  const params = useListParams<'q' | 'type' | 'state'>();
  const dates = useDateRange();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const type = DAMAGE_TYPES.find((t) => t === params.get('type'));
  const state = DAMAGE_STATES.find((s) => s === params.get('state'));
  const filters: DamageFilters = { q, type, state, ...dates.range };
  const list = useDamages({ page: params.page, limit: PAGE_SIZE, ...filters });
  const filtered = q !== '' || type !== undefined || state !== undefined || dates.range.from !== undefined || dates.range.to !== undefined;

  return (
    <>
      <PageHeader
        title="Damage"
        description="Damaged goods held out of saleable stock. Admin writes them off or restores them; supplier returns send them back."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                damagesApi.reportPdf(filters).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print report
            </Button>
            <Link to="/stock/damage/report" className={buttonVariants()}>
              <RiAddLine size={18} />
              Report damage
            </Link>
          </>
        }
      />
      <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(d) => d.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search damage no. or product code' }}
        toolbar={
          <>
            <Select aria-label="Filter by type" className="w-40" value={type ?? ANY} options={TYPE_FILTER} onValueChange={(v) => params.update({ type: v === ANY ? undefined : v })} />
            <Select aria-label="Filter by state" className="w-48" value={state ?? ANY} options={STATE_OPTIONS} onValueChange={(v) => params.update({ state: v === ANY ? undefined : v })} />
          </>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiErrorWarningLine size={32} />}
            title={filtered ? 'No damage matches' : 'No damage reported'}
            message={filtered ? 'Try another search or filter.' : 'Damage reported at the counter or found in stock shows up here.'}
          />
        }
      />
    </>
  );
}

// ---------- one record ----------
/** One damage record (app-flow.md §4.7): Admin writes off or restores all that is held. */
export function DamagePage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const damage = useDamage(id);
  const writeOff = useWriteOffDamage();
  const restore = useRestoreDamage();
  const [open, setOpen] = useState<'write-off' | 'restore' | null>(null);
  const d = damage.data;
  if (!d) return <Skeleton className="h-64 w-full" />;

  const decidable = d.state === 'HELD' && d.heldQty !== '0.000' && can('stock.adjust');
  const done = (message: string) => ({
    onSuccess: () => {
      setOpen(null);
      toast.success(message);
    },
    onError: (err: unknown) => showError(err),
  });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={d.damageNo}
        meta={<StatusBadge status={d.state} />}
        actions={
          decidable ? (
            <>
              <Button variant="outline" onClick={() => setOpen('restore')}>
                <RiArrowGoBackLine size={18} />
                Restore to stock
              </Button>
              <Button variant="outline" onClick={() => setOpen('write-off')}>
                <RiDeleteBin6Line size={18} />
                Write off
              </Button>
            </>
          ) : null
        }
      />
      <Facts
        items={[
          {
            label: 'Product',
            value: (
              <Link to={`/products/${d.product.id}`} className={linkClass}>
                {d.product.name} ({d.product.code})
              </Link>
            ),
          },
          { label: 'Date', value: formatBizDate(d.date) },
          { label: 'Type', value: DAMAGE_TYPE_LABELS[d.type] },
          { label: 'Quantity', value: qtyOf(d) },
          { label: 'Still held', value: `${d.heldQty} ${d.product.unit.shortName}` },
          { label: 'Returned to supplier', value: `${d.returnedQty} ${d.product.unit.shortName}` },
          { label: 'Cost per unit', value: money(d.unitCost) },
          { label: 'Value at cost', value: money(d.value) },
          { label: 'Reason', value: d.reason },
          { label: 'Reported by', value: d.createdBy ?? '—' },
        ]}
      />
      {d.decision ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          {statusOf(d.state).label} by {d.decision.by} on {formatDateTime(d.decision.at)}
          {d.decision.note ? `: ${d.decision.note}` : ''}
        </p>
      ) : null}

      <ConfirmDialog
        open={open === 'write-off'}
        onOpenChange={(isOpen) => !isOpen && setOpen(null)}
        title={`Write off ${d.damageNo}?`}
        description={`${d.heldQty} ${d.product.unit.shortName} of ${d.product.name} leave stock for good and count as a loss. This can’t be undone.`}
        confirmLabel="Write off"
        destructive
        requireReason
        pending={writeOff.isPending}
        onConfirm={(reason) => writeOff.mutate({ id: d.id, reason }, done(`${d.damageNo} written off`))}
      />
      <ConfirmDialog
        open={open === 'restore'}
        onOpenChange={(isOpen) => !isOpen && setOpen(null)}
        title={`Restore ${d.damageNo}?`}
        description={`${d.heldQty} ${d.product.unit.shortName} of ${d.product.name} go back into saleable stock at their cost. This can’t be undone.`}
        confirmLabel="Restore"
        pending={restore.isPending}
        onConfirm={(note) => restore.mutate({ id: d.id, note }, done(`${d.damageNo} restored to stock`))}
      />
    </div>
  );
}
