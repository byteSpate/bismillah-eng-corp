import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { PAYMENT_METHODS, type PaymentDirection, type PaymentDocType, type PaymentMethod } from '@shared/enums';
import { CUSTOMER_METHOD_LABELS, SUPPLIER_METHOD_LABELS, paymentFormSchema, type PaymentFormInput, type PaymentFormValues } from '@shared/schemas/payments';
import { fromPaisa, toPaisa } from '@shared/units';
import { Button, DataTable, DatePicker, Field, Input, Money, Select, Textarea, linkClass, toast, type Column, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../../lib/request-key';
import { useRecordPayment } from '../queries';

/** One thing the party can pay or be paid against: the opening balance, an invoice or a bill. */
export interface DueRow {
  docType: PaymentDocType;
  docId: string;
  label: string;
  /** The job (invoice) or the supplier's own bill number. */
  sub: string | null;
  href: string | null;
  date: string | null;
  total: number;
  paid: number;
  due: number;
}

/** A typed amount as paisa, or 0 while it isn't a number yet (the preview only). */
function paisaOf(value: string | undefined): number {
  try {
    return value ? toPaisa(value) : 0;
  } catch {
    return 0;
  }
}

interface Props {
  direction: PaymentDirection;
  party: { id: string; code: string; name: string };
  /** Ledger balance: what they owe us (IN) or we owe them (OUT). */
  balance: string;
  /** Their credit (IN) or our advance with them (OUT), usable as CREDIT_BALANCE. */
  ahead: string;
  /** Opening balance first, then documents oldest first (the order the server sends them). */
  rows: DueRow[];
  /** Opened from an invoice or bill: its due is filled in. */
  presetDocId: string;
  onChangeParty: () => void;
}

/** A money receipt (IN, FR-B1-06) or a payment voucher (OUT, FR-B2-03) for one party whose dues are loaded. */
export function PaymentForm({ direction, party, balance, ahead, rows, presetDocId, onChangeParty }: Props) {
  const navigate = useNavigate();
  const record = useRecordPayment();
  const [key] = useState(newRequestKey);
  const out = direction === 'OUT';
  const labels = out ? SUPPLIER_METHOD_LABELS : CUSTOMER_METHOD_LABELS;
  const aheadPaisa = toPaisa(ahead);
  const aheadWord = out ? 'advance' : 'credit';
  const preset = rows.find((r) => r.docType !== 'OPENING' && r.docId === presetDocId);
  const methods = PAYMENT_METHODS.filter((m) => m !== 'CREDIT_BALANCE' || aheadPaisa > 0);
  const methodOptions: SelectOption<PaymentMethod>[] = methods.map((m) => ({ value: m, label: labels[m] }));

  const form = useForm<PaymentFormInput, unknown, PaymentFormValues>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      date: todayBizDate(),
      method: 'CASH',
      amount: preset ? fromPaisa(preset.due) : '',
      reference: '',
      note: '',
      allocations: rows.map((r) => ({ docType: r.docType, docId: r.docId, amount: r === preset ? fromPaisa(r.due) : '0' })),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const [date, method, amount, allocations] = useWatch({ control: form.control, name: ['date', 'method', 'amount', 'allocations'] });
  const total = paisaOf(amount);
  const allocated = allocations.reduce((s, a) => s + paisaOf(a.amount), 0);
  const usingAhead = method === 'CREDIT_BALANCE';

  /** Spreads the amount over the rows in order: opening balance, then the oldest document. */
  const fillOldestFirst = () => {
    let left = total;
    rows.forEach((r, i) => {
      const part = Math.min(left, r.due);
      left -= part;
      form.setValue(`allocations.${i}.amount`, fromPaisa(part));
    });
  };

  const fields: Path<PaymentFormInput>[] = ['date', 'method', 'amount', 'reference', 'note', 'allocations', ...rows.flatMap((_, i) => [`allocations.${i}.amount`, `allocations.${i}.docId`] as const)];

  const submit = form.handleSubmit(async () => {
    // Send only the rows with an amount; the server reports errors by its own row index.
    const values = form.getValues();
    const sent = values.allocations.flatMap((a, i) => (paisaOf(a.amount) > 0 ? [{ a, i }] : []));
    const body = { ...values, allocations: sent.map((s) => s.a) };
    try {
      const saved = await record.mutateAsync({
        input: out ? { ...body, direction: 'OUT', supplierId: party.id } : { ...body, direction: 'IN', customerId: party.id },
        key,
      });
      toast.success(`${out ? 'Payment' : 'Money receipt'} ${saved.paymentNo} saved`);
      void navigate(`/payments/${saved.id}`);
    } catch (err) {
      const mapped =
        err instanceof ApiError
          ? new ApiError(
              err.status,
              err.code,
              err.message,
              err.details.map((d) => ({ ...d, path: d.path.replace(/^allocations\.(\d+)\./, (_, n: string) => `allocations.${String(sent[Number(n)]?.i ?? n)}.`) })),
              err.requestId,
            )
          : err;
      showError(mapped, { setError: form.setError, fields });
    }
  });

  const columns: Column<DueRow>[] = [
    {
      key: 'doc',
      header: 'Against',
      className: 'whitespace-nowrap',
      cell: (r) => (
        <span className="flex flex-col">
          {r.href ? (
            <Link to={r.href} className={linkClass}>
              {r.label}
            </Link>
          ) : (
            <span className="font-semibold">{r.label}</span>
          )}
          {r.sub ? <span className="text-xs text-muted-foreground">{r.sub}</span> : null}
        </span>
      ),
    },
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => (r.date ? formatBizDate(r.date) : '—') },
    { key: 'total', header: 'Total', align: 'right', cell: (r) => <Money paisa={r.total} /> },
    { key: 'paid', header: 'Paid', align: 'right', cell: (r) => <Money paisa={r.paid} /> },
    { key: 'due', header: 'Due', align: 'right', cell: (r) => <Money paisa={r.due} /> },
    {
      key: 'pay',
      header: out ? 'Pay now' : 'Receive now',
      align: 'right',
      className: 'w-36',
      cell: (r) => {
        const i = rows.indexOf(r);
        const error = errors.allocations?.[i]?.amount?.message ?? errors.allocations?.[i]?.docId?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`${out ? 'Pay now' : 'Receive now'}: ${r.label}`}
              inputMode="decimal"
              className="text-right tabular-nums"
              aria-invalid={Boolean(error)}
              {...form.register(`allocations.${i}.amount`)}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
  ];

  const summary: [string, ReactNode][] = [
    [out ? 'We owe now' : 'They owe now', <Money key="b" paisa={toPaisa(balance)} />],
    [out ? 'Advance' : 'Credit', <Money key="a" paisa={aheadPaisa} />],
  ];

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label={out ? 'Supplier' : 'Customer'} htmlFor="payment-party">
          <div id="payment-party" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span className="flex flex-col">
              <span className="font-semibold">{party.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{party.code}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={onChangeParty}>
              Change
            </Button>
          </div>
        </Field>
        <Field label="Date" htmlFor="payment-date" error={errors.date?.message}>
          <DatePicker id="payment-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <dl className="grid grid-cols-2 content-center gap-y-1 text-sm">
          {summary.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
        <Field label="Method" htmlFor="payment-method">
          <Select id="payment-method" aria-label="Payment method" value={method} options={methodOptions} onValueChange={(v) => form.setValue('method', v)} />
        </Field>
        <Field label="Amount" htmlFor="payment-amount" error={errors.amount?.message} hint={usingAhead ? `Up to ${fromPaisa(aheadPaisa)} of ${aheadWord}` : undefined}>
          <Input id="payment-amount" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.amount)} {...form.register('amount')} />
        </Field>
        <Field label="Reference" htmlFor="payment-reference" error={errors.reference?.message} hint="Cheque or transaction no.">
          <Input id="payment-reference" {...form.register('reference')} />
        </Field>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{out ? 'Pay against' : 'Receive against'}</h2>
          {rows.length ? (
            <Button variant="outline" size="sm" onClick={fillOldestFirst} disabled={total === 0}>
              Fill oldest first
            </Button>
          ) : null}
        </div>
        {rows.length ? (
          <DataTable columns={columns} rows={rows} rowKey={(r) => `${r.docType}:${r.docId}`} empty={null} />
        ) : (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
            {out
              ? 'Nothing is owed to this supplier. The whole amount will be an advance, used later against their bills.'
              : 'This customer owes nothing. The whole amount will be their credit, used later against their invoices.'}
          </p>
        )}
        {errors.allocations?.message ? <p className="text-xs text-danger">{errors.allocations.message}</p> : null}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <Field label="Note" htmlFor="payment-note" hint="Optional">
          <Textarea id="payment-note" {...form.register('note')} />
        </Field>
        <dl className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm" aria-label="Payment summary">
          <div className="flex justify-between text-base font-semibold">
            <dt>Amount</dt>
            <dd>
              <Money paisa={total} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">{out ? 'Against bills' : 'Against invoices'}</dt>
            <dd>
              <Money paisa={allocated} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">{usingAhead ? 'Not placed yet' : `Left as ${aheadWord}`}</dt>
            <dd>
              <Money paisa={Math.max(0, total - allocated)} />
            </dd>
          </div>
          <div className="pt-4">
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : out ? 'Save payment' : 'Save receipt'}
            </Button>
          </div>
        </dl>
      </section>
    </form>
  );
}
