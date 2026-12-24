import { RiAddLine, RiDeleteBinLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { lineValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { createBillSchema, type CreateBillFormInput } from '@shared/schemas/bills';
import type { VendorOrderView } from '@shared/schemas/vendor-orders';
import { fromMilli, toMilli, toPaisa } from '@shared/units';
import { Button, DatePicker, Facts, Field, Input, Money, PageHeader, Skeleton, buttonVariants, linkClass, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../../lib/request-key';
import { JobPicker, type PickedJob } from '../../customer-orders/components/job-picker';
import { SupplierPicker } from '../../suppliers/components/supplier-picker';
import { useVendorOrder } from '../../vendor-orders/queries';
import { useCreateBill } from '../queries';

interface Row {
  key: string;
  vendorOrderLineId: string | null;
  description: string;
  qty: string;
  rate: string;
  /** For a PO line: what is left to bill, with its unit. */
  left: string | null;
}
interface PickedSupplier {
  id: string;
  code: string;
  name: string;
}

let rowSeq = 0;
const nextKey = () => `bill-row-${String(++rowSeq)}`;
const blankRow = (): Row => ({ key: nextKey(), vendorOrderLineId: null, description: '', qty: '1', rate: '', left: null });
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

/** New supplier bill (app-flow.md §5.2 step 2): from a PO issued (`?vendorOrderId=`, lines pre-filled) or standalone. */
export function NewBillPage() {
  const vendorOrderId = useSearchParams()[0].get('vendorOrderId') ?? '';
  const po = useVendorOrder(vendorOrderId);
  if (vendorOrderId && !po.data) return <Skeleton className="h-64 w-full" />;
  return <BillForm key={po.data?.id ?? 'standalone'} po={po.data ?? null} />;
}

function BillForm({ po }: { po: VendorOrderView | null }) {
  const navigate = useNavigate();
  const create = useCreateBill();
  const [key] = useState(newRequestKey);
  const [supplier, setSupplier] = useState<PickedSupplier | null>(po ? po.supplier : null);
  const [job, setJob] = useState<PickedJob | null>(po?.order ?? null);
  const [rows, setRows] = useState<Row[]>(() =>
    po
      ? po.lines
          .map((l) => ({ l, left: (milliOf(l.qty) ?? 0) - (milliOf(l.billedQty) ?? 0) }))
          .filter(({ left }) => left > 0)
          .map(({ l, left }) => ({ key: nextKey(), vendorOrderLineId: l.id, description: l.description, qty: fromMilli(left), rate: l.rate, left: `${fromMilli(left)} ${l.unitLabel}` }))
      : [blankRow()],
  );
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [date, setDate] = useState(todayBizDate());
  const [dueDate, setDueDate] = useState('');
  const [vatAmount, setVatAmount] = useState('0');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const amounts = rows.map((r) => {
    const q = milliOf(r.qty);
    const p = paisaOf(r.rate);
    return q === null || p === null ? null : lineValue(q, p);
  });
  const subtotal = amounts.reduce<number | null>((sum, v) => (sum === null || v === null ? null : sum + v), 0);
  const vat = paisaOf(vatAmount || '0');
  const total = subtotal === null || vat === null ? null : subtotal + vat;
  const setRow = (k: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === k ? { ...r, ...patch } : r)));

  const submit = async () => {
    const input: CreateBillFormInput = {
      supplierId: supplier?.id ?? '',
      vendorOrderId: po?.id ?? null,
      orderId: job?.id ?? null,
      supplierBillNo,
      date,
      dueDate: dueDate || null,
      lines: rows.map((r) => ({ vendorOrderLineId: r.vendorOrderLineId, description: r.description, qty: r.qty, rate: r.rate })),
      vatAmount: vatAmount || '0',
    };
    const toKey = (path: readonly PropertyKey[]): string => {
      const [head, index, field] = path;
      if (head === 'lines' && typeof index === 'number') return `${rows[index]?.key ?? 'lines'}.${String(field ?? '')}`;
      return String(head ?? 'form');
    };
    const parsed = createBillSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [toKey(i.path), i.message])));
      return;
    }
    setErrors({});
    try {
      const saved = await create.mutateAsync({ input, key });
      toast.success(`Bill ${saved.billNo} saved`);
      void navigate(`/purchasing/bills/${saved.id}`);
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
  const cell = (r: Row, i: number, name: 'description' | 'qty' | 'rate', label: string, numeric = false) => (
    <div className="flex flex-col gap-1">
      <Input
        aria-label={`Line ${String(i + 1)}: ${label}`}
        placeholder={label.charAt(0).toUpperCase() + label.slice(1)}
        inputMode={numeric ? 'decimal' : undefined}
        className={numeric ? 'text-right tabular-nums' : undefined}
        aria-invalid={Boolean(err(`${r.key}.${name}`))}
        value={r[name]}
        onChange={(e) => setRow(r.key, { [name]: e.target.value })}
      />
      {err(`${r.key}.${name}`) ? <span className="text-xs text-danger">{err(`${r.key}.${name}`)}</span> : null}
    </div>
  );

  return (
    <>
      <PageHeader title="New bill" description="Saving adds the total to what we owe the supplier. Attach their bill file on the next page." />
      <div className="flex flex-col gap-6">
        {po ? (
          <Facts
            items={[
              {
                label: 'PO issued',
                value: (
                  <Link to={`/purchasing/orders/${po.id}`} className={linkClass}>
                    {po.poNo}
                  </Link>
                ),
              },
              { label: 'Supplier', value: po.supplier.name },
              { label: 'For job', value: po.order ? `${po.order.orderNo}, ${po.order.title}` : '—' },
            ]}
          />
        ) : null}

        <section className="grid gap-4 panel py-4 md:grid-cols-2">
          {po ? null : (
            <>
              <Field label="Supplier or subcontractor" htmlFor="bill-supplier" error={err('supplierId')}>
                {supplier ? (
                  <div className="flex items-center justify-between gap-3 picked px-3 py-1.5">
                    <span className="flex flex-col">
                      <span className="font-semibold">{supplier.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{supplier.code}</span>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => setSupplier(null)}>
                      Change
                    </Button>
                  </div>
                ) : (
                  <SupplierPicker id="bill-supplier" invalid={Boolean(err('supplierId'))} onPick={(s) => setSupplier({ id: s.id, code: s.code, name: s.name })} />
                )}
              </Field>
              <Field label="For job (optional)" htmlFor="bill-job" error={err('orderId')}>
                {job ? (
                  <div className="flex items-center justify-between gap-3 picked px-3 py-1.5">
                    <span className="flex flex-col">
                      <span className="font-semibold">{job.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{job.orderNo}</span>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => setJob(null)}>
                      Remove
                    </Button>
                  </div>
                ) : (
                  <JobPicker id="bill-job" onPick={setJob} />
                )}
              </Field>
            </>
          )}
          <Field label="Supplier's bill number (optional)" htmlFor="bill-their-no" error={err('supplierBillNo')}>
            <Input id="bill-their-no" value={supplierBillNo} onChange={(e) => setSupplierBillNo(e.target.value)} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Date" htmlFor="bill-date" error={err('date')}>
              <DatePicker id="bill-date" value={date} onValueChange={setDate} />
            </Field>
            <Field label="Due date (optional)" htmlFor="bill-due" error={err('dueDate')}>
              <DatePicker id="bill-due" value={dueDate} onValueChange={setDueDate} />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="section-title">Lines</h2>
          <div className="panel divide-y divide-border">
            <div aria-hidden className="hidden gap-2 px-3 py-2 text-xs text-muted-foreground md:grid md:grid-cols-12">
              <span className="md:col-span-6">Description</span>
              <span className="text-right md:col-span-2">Quantity</span>
              <span className="text-right md:col-span-2">Rate</span>
              <span className="text-right md:col-span-2">Amount</span>
            </div>
            {rows.map((r, i) => (
              <div key={r.key} className="grid items-start gap-2 p-3 md:grid-cols-12">
                <div className="flex flex-col gap-1 md:col-span-6">
                  {cell(r, i, 'description', 'description')}
                  <span className="text-xs text-muted-foreground">{r.left ? `On the PO: ${r.left} left to bill` : 'Not on a PO'}</span>
                  {err(`${r.key}.vendorOrderLineId`) ? <span className="text-xs text-danger">{err(`${r.key}.vendorOrderLineId`)}</span> : null}
                </div>
                <div className="md:col-span-2">{cell(r, i, 'qty', 'quantity', true)}</div>
                <div className="md:col-span-2">{cell(r, i, 'rate', 'rate', true)}</div>
                <div className="flex items-center justify-end gap-2 md:col-span-2">
                  {amounts[i] === null || amounts[i] === undefined ? <span className="text-muted-foreground">—</span> : <Money paisa={amounts[i]} />}
                  <Button variant="ghost" size="icon" aria-label={`Remove line ${String(i + 1)}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                    <RiDeleteBinLine size={16} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {err('lines') ? (
            <p role="alert" className="text-xs text-danger">
              {err('lines')}
            </p>
          ) : null}
          <div>
            <Button variant="outline" size="sm" onClick={() => setRows([...rows, blankRow()])}>
              <RiAddLine size={18} />
              {po ? 'Add a line not on the PO' : 'Add line'}
            </Button>
          </div>
        </section>

        <section className="grid gap-4 panel py-4 md:grid-cols-3">
          <Field label="VAT amount" htmlFor="bill-vat" error={err('vatAmount')} hint="As on the supplier's bill">
            <Input id="bill-vat" inputMode="decimal" className="text-right tabular-nums" value={vatAmount} onChange={(e) => setVatAmount(e.target.value)} />
          </Field>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-4">
          <span className="text-base font-semibold">
            Total {total === null ? '—' : <Money paisa={total} />}
          </span>
          <Link to={po ? `/purchasing/orders/${po.id}` : '/purchasing/bills'} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
          <Button disabled={create.isPending} onClick={() => void submit()}>
            {create.isPending ? 'Saving…' : 'Save bill'}
          </Button>
        </div>
      </div>
    </>
  );
}
