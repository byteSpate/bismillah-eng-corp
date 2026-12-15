import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { CASH_PAYMENT_METHODS, type PaymentMethod } from '@shared/enums';
import { CUSTOMER_METHOD_LABELS, createReceiptSchema, type CreateReceiptFormInput, type CreateReceiptInput, type CustomerDues } from '@shared/schemas/payments';
import { fromPaisa, toPaisa } from '@shared/units';
import { Button, DataTable, DatePicker, Field, Input, Money, Select, Textarea, linkClass, toast, type Column, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../purchases/api';
import { useReceive } from '../queries';

type FormInput = CreateReceiptFormInput;

/** One thing the customer can pay against: the opening due, or a sale or exchange with something due. */
interface DueRow {
  docType: 'OPENING' | 'SALE' | 'EXCHANGE';
  docId: string;
  label: string;
  date: string | null;
  total: number;
  paid: number;
  due: number;
}

/** Opening due first, then sales and exchanges oldest first. */
function dueRows(dues: CustomerDues): DueRow[] {
  return [
    ...(dues.opening
      ? [{ docType: 'OPENING' as const, docId: dues.customer.id, label: 'Opening due', date: null, total: toPaisa(dues.opening.due), paid: toPaisa(dues.opening.paid), due: toPaisa(dues.opening.left) }]
      : []),
    ...[
      ...dues.sales.map((s) => ({ docType: 'SALE' as const, docId: s.id, label: s.saleNo, date: s.date, total: toPaisa(s.total), paid: toPaisa(s.paidAmount), due: toPaisa(s.due) })),
      ...dues.exchanges.map((x) => ({ docType: 'EXCHANGE' as const, docId: x.id, label: x.exchangeNo, date: x.date, total: toPaisa(x.total), paid: toPaisa(x.paidAmount), due: toPaisa(x.due) })),
    ].sort((a, b) => a.date.localeCompare(b.date)),
  ];
}

/** A typed amount as paisa, or 0 while it isn't a number yet (the preview only). */
function paisaOf(value: string | undefined): number {
  try {
    return value ? toPaisa(value) : 0;
  } catch {
    return 0;
  }
}

/** Spreads `total` over the rows in order, each up to its due. */
function oldestFirst(rows: readonly DueRow[], total: number): string[] {
  let left = total;
  return rows.map((r) => {
    const part = Math.min(left, r.due);
    left -= part;
    return fromPaisa(part);
  });
}

interface Props {
  dues: CustomerDues;
  /** Coming from a sale: its due is filled in. */
  presetSaleId: string;
  onChangeCustomer: () => void;
}

/**
 * Receive payment (app-flow.md §4.4, FR-A4-06) from one customer whose dues are loaded. The amount
 * is placed oldest due first as it is typed, until a row is edited by hand.
 */
export function ReceiptForm({ dues, presetSaleId, onChangeCustomer }: Props) {
  const navigate = useNavigate();
  const receive = useReceive();
  const [key] = useState(newRequestKey);
  const [rows] = useState(() => dueRows(dues));
  /** Set once a row is typed into by hand: the amount then stops re-placing itself. */
  const [edited, setEdited] = useState(false);
  const credit = toPaisa(dues.credit);
  const preset = rows.find((r) => r.docType === 'SALE' && r.docId === presetSaleId);
  const methods: PaymentMethod[] = credit > 0 ? [...CASH_PAYMENT_METHODS, 'CREDIT_BALANCE'] : [...CASH_PAYMENT_METHODS];
  const methodOptions: SelectOption<PaymentMethod>[] = methods.map((m) => ({ value: m, label: CUSTOMER_METHOD_LABELS[m] }));

  const form = useForm<FormInput, unknown, CreateReceiptInput>({
    resolver: zodResolver(createReceiptSchema),
    defaultValues: {
      direction: 'IN',
      customerId: dues.customer.id,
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
  const usingCredit = method === 'CREDIT_BALANCE';

  const fill = (paisa: number) => oldestFirst(rows, paisa).forEach((v, i) => form.setValue(`allocations.${i}.amount`, v));
  const amountField = form.register('amount', {
    onChange: (e: { target: { value: string } }) => {
      if (!edited && !preset) fill(paisaOf(e.target.value));
    },
  });

  const fields: Path<FormInput>[] = ['customerId', 'date', 'method', 'amount', 'reference', 'note', 'allocations', ...rows.flatMap((_, i) => [`allocations.${i}.amount`, `allocations.${i}.docId`] as const)];

  const submit = form.handleSubmit(async () => {
    // Send only the rows with an amount; the server reports errors by its own row index.
    const values = form.getValues();
    const sent = values.allocations.flatMap((a, i) => (paisaOf(a.amount) > 0 ? [{ a, i }] : []));
    try {
      const saved = await receive.mutateAsync({ input: { ...values, allocations: sent.map((s) => s.a) }, key });
      toast.success(`Money receipt ${saved.paymentNo} saved`);
      void navigate(`/customers/receipts/${saved.id}`);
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
      cell: (r) =>
        r.docType === 'OPENING' ? (
          <span className="font-semibold">{r.label}</span>
        ) : (
          <Link to={r.docType === 'EXCHANGE' ? `/sales/exchanges/${r.docId}` : `/sales/${r.docId}`} className={linkClass}>
            {r.label}
          </Link>
        ),
    },
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => (r.date ? formatBizDate(r.date) : '—') },
    { key: 'total', header: 'Total', align: 'right', cell: (r) => <Money paisa={r.total} /> },
    { key: 'paid', header: 'Paid', align: 'right', cell: (r) => <Money paisa={r.paid} /> },
    { key: 'due', header: 'Due', align: 'right', cell: (r) => <Money paisa={r.due} /> },
    {
      key: 'pay',
      header: 'Pay now',
      align: 'right',
      className: 'w-36',
      cell: (r) => {
        const i = rows.indexOf(r);
        const error = errors.allocations?.[i]?.amount?.message ?? errors.allocations?.[i]?.docId?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`Pay now: ${r.label}`}
              inputMode="decimal"
              className="text-right tabular-nums"
              aria-invalid={Boolean(error)}
              {...form.register(`allocations.${i}.amount`, { onChange: () => setEdited(true) })}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
  ];

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Customer" htmlFor="receipt-customer">
          <div id="receipt-customer" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span className="flex flex-col">
              <span className="font-semibold">{dues.customer.name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {dues.customer.code}
                {dues.customer.phone ? ` · ${dues.customer.phone}` : ''}
              </span>
            </span>
            <Button variant="ghost" size="sm" onClick={onChangeCustomer}>
              Change
            </Button>
          </div>
        </Field>
        <Field label="Date" htmlFor="receipt-date" error={errors.date?.message}>
          <DatePicker id="receipt-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <dl className="grid grid-cols-2 content-center gap-y-1 text-sm">
          <dt className="text-muted-foreground">Due now</dt>
          <dd className="text-right">
            <Money paisa={toPaisa(dues.balance)} />
          </dd>
          <dt className="text-muted-foreground">Credit</dt>
          <dd className="text-right">
            <Money paisa={credit} />
          </dd>
        </dl>
        <Field label="Method" htmlFor="receipt-method">
          <Select id="receipt-method" aria-label="Payment method" value={method} options={methodOptions} onValueChange={(v) => form.setValue('method', v)} />
        </Field>
        <Field label="Amount" htmlFor="receipt-amount" error={errors.amount?.message} hint={usingCredit ? `Up to ${fromPaisa(credit)} of credit` : undefined}>
          <Input id="receipt-amount" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.amount)} {...amountField} />
        </Field>
        <Field label="Reference" htmlFor="receipt-reference" error={errors.reference?.message} hint="Cheque or transaction no.">
          <Input id="receipt-reference" {...form.register('reference')} />
        </Field>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Pay against</h2>
          {rows.length ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEdited(false);
                fill(total);
              }}
              disabled={total === 0}
            >
              Fill oldest first
            </Button>
          ) : null}
        </div>
        {rows.length ? (
          <DataTable columns={columns} rows={rows} rowKey={(r) => `${r.docType}:${r.docId}`} empty={null} />
        ) : (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
            This customer owes nothing. The whole amount will be credit, used later against their sales.
          </p>
        )}
        {errors.allocations?.message ? <p className="text-xs text-danger">{errors.allocations.message}</p> : null}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <Field label="Note" htmlFor="receipt-note" hint="Optional">
          <Textarea id="receipt-note" {...form.register('note')} />
        </Field>
        <dl className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm" aria-label="Receipt summary">
          <div className="flex justify-between text-base font-semibold">
            <dt>Amount</dt>
            <dd>
              <Money paisa={total} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Against dues</dt>
            <dd>
              <Money paisa={allocated} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">{usingCredit ? 'Not placed yet' : 'Left as credit'}</dt>
            <dd>
              <Money paisa={Math.max(0, total - allocated)} />
            </dd>
          </div>
          <div className="pt-4">
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save receipt'}
            </Button>
          </div>
        </dl>
      </section>
    </form>
  );
}
