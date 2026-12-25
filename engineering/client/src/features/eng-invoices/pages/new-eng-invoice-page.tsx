import { RiAddLine, RiDeleteBinLine } from '@remixicon/react';
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { documentTotals } from '@shared/calc';
import { formatBizDate, todayBizDate } from '@shared/dates';
import type { CustomerOrderView } from '@shared/schemas/customer-orders';
import { createEngInvoiceSchema, type CreateEngInvoiceFormInput } from '@shared/schemas/eng-invoices';
import { fromMilli, fromRate, toMilli, toPaisa, toRate } from '@shared/units';
import {
  Button,
  Checkbox,
  DatePicker,
  EmptyState,
  Facts,
  Field,
  Input,
  Money,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  buttonVariants,
  linkClass,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../../lib/request-key';
import { challansApi } from '../../challans/api';
import { challanKeys, useChallans } from '../../challans/queries';
import { useCustomerOrder } from '../../customer-orders/queries';
import { useSetting } from '../../settings/queries';
import { useCreateEngInvoice } from '../queries';

interface ServiceRow {
  key: string;
  orderLineId: string | null;
  include: boolean;
  description: string;
  unitLabel: string;
  qty: string;
  rate: string;
  /** For an order line: what is left to invoice. */
  left: string | null;
}

let rowSeq = 0;
const nextKey = () => `svc-${String(++rowSeq)}`;
const milliOf = (s: string) => {
  try {
    return toMilli(s);
  } catch {
    return null;
  }
};
const paisaOf = (s: string) => {
  try {
    return toPaisa(s);
  } catch {
    return null;
  }
};

/**
 * Make an invoice from an order (app-flow.md §5.1 step 4, FR-B1-05): pick un-invoiced challans
 * (billed at the order's rates) and service lines, then discount and VAT. The total is a preview;
 * the server works it out the same way (`documentTotals`).
 */
export function NewEngInvoicePage() {
  const orderId = useSearchParams()[0].get('orderId') ?? '';
  const found = useCustomerOrder(orderId);
  const vat = useSetting('vat');
  const challans = useChallans({ page: 1, limit: 100, q: '', orderId, status: 'ACTIVE', invoiced: 'false' }, orderId !== '');
  if (!orderId) {
    return (
      <>
        <PageHeader title="New invoice" />
        <EmptyState
          title="Make an invoice from an order"
          message="Open the order to bill and choose Make invoice."
          action={
            <Link to="/jobs/orders" className={buttonVariants()}>
              Go to orders
            </Link>
          }
        />
      </>
    );
  }
  if (!found.data || !vat.data || !challans.data) return <Skeleton className="h-64 w-full" />;
  return <InvoiceForm key={found.data.id} order={found.data} vat={vat.data} challanIds={challans.data.rows.map((c) => c.id)} />;
}

function InvoiceForm({ order, vat, challanIds }: { order: CustomerOrderView; vat: { defaultRate: number; allowedRates: number[] }; challanIds: string[] }) {
  const navigate = useNavigate();
  const create = useCreateEngInvoice();
  const [key] = useState(newRequestKey);
  const challanViews = useQueries({ queries: challanIds.map((id) => ({ queryKey: challanKeys.one(id), queryFn: () => challansApi.get(id) })) });
  const [picked, setPicked] = useState<Set<string>>(() => new Set(challanIds));
  const [services, setServices] = useState<ServiceRow[]>(() =>
    order.lines
      .filter((l) => l.lineType === 'SERVICE')
      .map((l) => ({ l, left: (milliOf(l.qty) ?? 0) - (milliOf(l.invoicedQty) ?? 0) }))
      .filter(({ left }) => left > 0)
      .map(({ l, left }) => ({
        key: nextKey(),
        orderLineId: l.id,
        include: true,
        description: l.description,
        unitLabel: l.unitLabel,
        qty: fromMilli(left),
        rate: l.rate,
        left: fromMilli(left),
      })),
  );
  const [date, setDate] = useState(todayBizDate());
  const [dueDate, setDueDate] = useState('');
  const [discount, setDiscount] = useState('0');
  const [vatRate, setVatRate] = useState(fromRate(vat.defaultRate));
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const rateOf = new Map(order.lines.map((l) => [l.id, l.rate]));
  const goods = challanViews.flatMap((q) => (q.data && picked.has(q.data.id) ? q.data.lines.map((l) => ({ qty: l.qty, rate: rateOf.get(l.orderLineId) ?? '0' })) : []));
  const included = services.filter((s) => s.include);
  const priced = [...goods, ...included.map((s) => ({ qty: s.qty, rate: s.rate }))].map((l) => ({ qty: milliOf(l.qty), unitPrice: paisaOf(l.rate) }));
  let totals: ReturnType<typeof documentTotals> | null = null;
  if (priced.every((l) => l.qty !== null && l.unitPrice !== null)) {
    try {
      totals = documentTotals({
        lines: priced.map((l) => ({ qty: l.qty ?? 0, unitPrice: l.unitPrice ?? 0, discount: 0 })),
        discount: paisaOf(discount || '0') ?? 0,
        vatRate: toRate(vatRate),
        extraCharges: 0,
      });
    } catch {
      totals = null;
    }
  }

  const setService = (key: string, patch: Partial<ServiceRow>) => setServices(services.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const submit = async () => {
    const input: CreateEngInvoiceFormInput = {
      orderId: order.id,
      date,
      dueDate: dueDate || null,
      challanIds: challanIds.filter((id) => picked.has(id)),
      serviceLines: included.map((s) => ({ orderLineId: s.orderLineId, description: s.description, unitLabel: s.unitLabel, qty: s.qty, rate: s.rate })),
      discount: discount || '0',
      vatRate,
      note,
    };
    const toKey = (path: readonly PropertyKey[]): string => {
      const [head, index, field] = path;
      if (head === 'serviceLines' && typeof index === 'number') return `${included[index]?.key ?? 'serviceLines'}.${String(field ?? '')}`;
      return String(head ?? 'form');
    };
    const parsed = createEngInvoiceSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [toKey(i.path), i.message])));
      return;
    }
    setErrors({});
    try {
      const saved = await create.mutateAsync({ input, key });
      toast.success(`Invoice ${saved.invoiceNo} saved`);
      void navigate(`/jobs/invoices/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VALIDATION_FAILED' && err.details.length) {
        setErrors(Object.fromEntries(err.details.map((d) => [toKey(d.path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p))), d.message])));
        toast.error(err.message);
        return;
      }
      showError(err);
    }
  };

  const err = (k: string) => errors[k];
  const nothing = challanIds.length === 0 && services.length === 0;
  return (
    <>
      <PageHeader title="New invoice" description="Bill delivered challans and services. Saving adds the total to what the customer owes." />
      <div className="flex flex-col gap-6">
        <Facts
          items={[
            {
              label: 'Order',
              value: (
                <Link to={`/jobs/orders/${order.id}`} className={linkClass}>
                  {order.orderNo}
                </Link>
              ),
            },
            { label: 'Customer', value: order.customer.name },
            { label: 'Job', value: order.title },
          ]}
        />

        <section className="flex flex-col gap-2">
          <h2 className="section-title">Challans to bill</h2>
          {challanIds.length ? (
            <ul className="flex flex-col divide-y divide-border panel">
              {challanViews.map((q, i) => {
                const c = q.data;
                const id = challanIds[i] ?? '';
                return (
                  <li key={id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                    <Checkbox
                      aria-label={`Bill ${c?.challanNo ?? 'challan'}`}
                      checked={picked.has(id)}
                      onCheckedChange={(on) => {
                        const next = new Set(picked);
                        if (on) next.add(id);
                        else next.delete(id);
                        setPicked(next);
                      }}
                    />
                    <span className="font-semibold">{c?.challanNo ?? '…'}</span>
                    {c ? <span className="text-muted-foreground tabular-nums">{formatBizDate(c.date)}</span> : null}
                    {c ? <span className="text-muted-foreground">{c.lines.map((l) => `${l.description} ${l.qty} ${l.unitLabel}`).join(' · ')}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No delivered challan is waiting to be billed.</p>
          )}
          {err('challanIds') ? (
            <p role="alert" className="text-xs text-danger">
              {err('challanIds')}
            </p>
          ) : null}
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="section-title">Services</h2>
          {services.length > 0 ? (
            <div className="panel divide-y divide-border">
              <div aria-hidden className="hidden gap-2 px-3 py-2 text-xs text-muted-foreground md:grid md:grid-cols-12">
                <span className="md:col-span-5">Description</span>
                <span className="md:col-span-2">Unit</span>
                <span className="text-right md:col-span-2">Quantity</span>
                <span className="text-right md:col-span-2">Rate</span>
              </div>
              {services.map((s, i) => (
                <div key={s.key} className="grid items-start gap-2 p-3 md:grid-cols-12">
                  <div className="flex items-center gap-2 md:col-span-5">
                    {s.orderLineId ? <Checkbox aria-label={`Bill service ${String(i + 1)}`} checked={s.include} onCheckedChange={(on) => setService(s.key, { include: on })} /> : null}
                    <div className="flex w-full flex-col gap-1">
                      <Input aria-label={`Service ${String(i + 1)}: description`} value={s.description} disabled={!s.include} onChange={(e) => setService(s.key, { description: e.target.value })} />
                      {err(`${s.key}.description`) ? <span className="text-xs text-danger">{err(`${s.key}.description`)}</span> : null}
                      <span className="text-xs text-muted-foreground">{s.left ? `On the order: ${s.left} ${s.unitLabel} left to bill` : 'Extra service, not on the order'}</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 md:col-span-2">
                    <Input aria-label={`Service ${String(i + 1)}: unit`} value={s.unitLabel} disabled={!s.include || s.orderLineId !== null} onChange={(e) => setService(s.key, { unitLabel: e.target.value })} />
                    {err(`${s.key}.unitLabel`) ? <span className="text-xs text-danger">{err(`${s.key}.unitLabel`)}</span> : null}
                  </div>
                  <div className="flex flex-col gap-1 md:col-span-2">
                    <Input aria-label={`Service ${String(i + 1)}: quantity`} inputMode="decimal" className="text-right tabular-nums" value={s.qty} disabled={!s.include} onChange={(e) => setService(s.key, { qty: e.target.value })} />
                    {err(`${s.key}.qty`) ? <span className="text-xs text-danger">{err(`${s.key}.qty`)}</span> : null}
                  </div>
                  <div className="flex flex-col gap-1 md:col-span-2">
                    <Input aria-label={`Service ${String(i + 1)}: rate`} inputMode="decimal" className="text-right tabular-nums" value={s.rate} disabled={!s.include} onChange={(e) => setService(s.key, { rate: e.target.value })} />
                    {err(`${s.key}.rate`) ? <span className="text-xs text-danger">{err(`${s.key}.rate`)}</span> : null}
                  </div>
                  <div className="md:col-span-1">
                    {s.orderLineId ? null : (
                      <Button variant="ghost" size="icon" aria-label={`Remove service ${String(i + 1)}`} onClick={() => setServices(services.filter((x) => x.key !== s.key))}>
                        <RiDeleteBinLine size={16} />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setServices([...services, { key: nextKey(), orderLineId: null, include: true, description: '', unitLabel: 'job', qty: '1', rate: '', left: null }])}
            >
              <RiAddLine size={18} />
              Add extra service
            </Button>
          </div>
        </section>

        <section className="grid gap-4 panel py-4 md:grid-cols-4">
          <Field label="Date" htmlFor="inv-date" error={err('date')}>
            <DatePicker id="inv-date" value={date} onValueChange={setDate} />
          </Field>
          <Field label="Due date (optional)" htmlFor="inv-due" error={err('dueDate')}>
            <DatePicker id="inv-due" value={dueDate} onValueChange={setDueDate} />
          </Field>
          <Field label="Discount" htmlFor="inv-discount" error={err('discount')}>
            <Input id="inv-discount" inputMode="decimal" className="text-right tabular-nums" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
          <Field label="VAT rate" htmlFor="inv-vat" error={err('vatRate')}>
            <Select id="inv-vat" value={vatRate} options={vat.allowedRates.map((r) => ({ value: fromRate(r), label: `${fromRate(r)}%` }))} onValueChange={setVatRate} />
          </Field>
          <div className="md:col-span-4">
            <Field label="Note (optional)" htmlFor="inv-note" error={err('note')}>
              <Textarea id="inv-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-6">
          {totals ? (
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <div className="flex gap-2">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>
                  <Money paisa={totals.subtotal} />
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-muted-foreground">VAT</dt>
                <dd>
                  <Money paisa={totals.vat} />
                </dd>
              </div>
              <div className="flex gap-2 font-semibold">
                <dt>Total</dt>
                <dd>
                  <Money paisa={totals.total} />
                </dd>
              </div>
            </dl>
          ) : null}
          <Link to={`/jobs/orders/${order.id}`} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
          <Button disabled={create.isPending || nothing} onClick={() => void submit()}>
            {create.isPending ? 'Saving…' : 'Save invoice'}
          </Button>
        </div>
      </div>
    </>
  );
}
