import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { CASH_PAYMENT_METHODS, type PaymentMethod } from '@shared/enums';
import { SUPPLIER_METHOD_LABELS, createPaymentSchema, type CreatePaymentFormInput, type CreatePaymentInput, type SupplierDues } from '@shared/schemas/payments';
import { fromPaisa, toPaisa } from '@shared/units';
import { Button, DatePicker, Field, Input, Money, Select, Textarea, toast, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../purchases/api';
import { useCreatePayment } from '../queries';
import { AllocationTable, dueRows } from './allocation-table';

type FormInput = CreatePaymentFormInput;

/** A typed amount as paisa, or 0 while it isn't a number yet (the preview only). */
function paisaOf(value: string | undefined): number {
  try {
    return value ? toPaisa(value) : 0;
  } catch {
    return 0;
  }
}

interface Props {
  dues: SupplierDues;
  /** Coming from a purchase: its due is filled in. */
  presetPurchaseId: string;
  onChangeSupplier: () => void;
}

/** The payment itself (app-flow.md §4.2a), for one supplier whose dues are loaded. */
export function PaymentForm({ dues, presetPurchaseId, onChangeSupplier }: Props) {
  const navigate = useNavigate();
  const create = useCreatePayment();
  const [key] = useState(newRequestKey);
  const [rows] = useState(() => dueRows(dues));
  const advance = toPaisa(dues.advance);
  const preset = rows.find((r) => r.docType === 'PURCHASE' && r.docId === presetPurchaseId);
  const methods: PaymentMethod[] = advance > 0 ? [...CASH_PAYMENT_METHODS, 'CREDIT_BALANCE'] : [...CASH_PAYMENT_METHODS];
  const methodOptions: SelectOption<PaymentMethod>[] = methods.map((m) => ({ value: m, label: SUPPLIER_METHOD_LABELS[m] }));

  const form = useForm<FormInput, unknown, CreatePaymentInput>({
    resolver: zodResolver(createPaymentSchema),
    defaultValues: {
      direction: 'OUT',
      supplierId: dues.supplier.id,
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
  const usingAdvance = method === 'CREDIT_BALANCE';

  /** Spreads the amount over the rows in order: opening payable, then the oldest purchase. */
  const fillOldestFirst = () => {
    let left = total;
    rows.forEach((r, i) => {
      const part = Math.min(left, r.due);
      left -= part;
      form.setValue(`allocations.${i}.amount`, fromPaisa(part));
    });
  };

  const fields: Path<FormInput>[] = ['supplierId', 'date', 'method', 'amount', 'reference', 'note', 'allocations', ...rows.flatMap((_, i) => [`allocations.${i}.amount`, `allocations.${i}.docId`] as const)];

  const submit = form.handleSubmit(async () => {
    // Send only the rows with an amount; the server reports errors by its own row index.
    const values = form.getValues();
    const sent = values.allocations.flatMap((a, i) => (paisaOf(a.amount) > 0 ? [{ a, i }] : []));
    try {
      const saved = await create.mutateAsync({ input: { ...values, allocations: sent.map((s) => s.a) }, key });
      toast.success(`Payment ${saved.paymentNo} saved`);
      void navigate(`/purchases/payments/${saved.id}`);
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

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Supplier" htmlFor="payment-supplier">
          <div id="payment-supplier" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span className="flex flex-col">
              <span className="font-semibold">{dues.supplier.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{dues.supplier.code}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={onChangeSupplier}>
              Change
            </Button>
          </div>
        </Field>
        <Field label="Date" htmlFor="payment-date" error={errors.date?.message}>
          <DatePicker id="payment-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <dl className="grid grid-cols-2 content-center gap-y-1 text-sm">
          <dt className="text-muted-foreground">We owe now</dt>
          <dd className="text-right">
            <Money paisa={toPaisa(dues.balance)} />
          </dd>
          <dt className="text-muted-foreground">Advance</dt>
          <dd className="text-right">
            <Money paisa={advance} />
          </dd>
        </dl>
        <Field label="Method" htmlFor="payment-method">
          <Select id="payment-method" aria-label="Payment method" value={method} options={methodOptions} onValueChange={(v) => form.setValue('method', v)} />
        </Field>
        <Field label="Amount" htmlFor="payment-amount" error={errors.amount?.message} hint={usingAdvance ? `Up to ${fromPaisa(advance)} of advance` : undefined}>
          <Input id="payment-amount" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.amount)} {...form.register('amount')} />
        </Field>
        <Field label="Reference" htmlFor="payment-reference" error={errors.reference?.message} hint="Cheque or transaction no.">
          <Input id="payment-reference" {...form.register('reference')} />
        </Field>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Pay against</h2>
          {rows.length ? (
            <Button variant="outline" size="sm" onClick={fillOldestFirst} disabled={total === 0}>
              Fill oldest first
            </Button>
          ) : null}
        </div>
        {rows.length ? (
          <AllocationTable rows={rows} register={form.register} errors={errors.allocations} />
        ) : (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
            Nothing is owed to this supplier. The whole amount will be an advance, used later against their purchases.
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
            <dt className="text-muted-foreground">Against purchases</dt>
            <dd>
              <Money paisa={allocated} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">{usingAdvance ? 'Not placed yet' : 'Left as advance'}</dt>
            <dd>
              <Money paisa={Math.max(0, total - allocated)} />
            </dd>
          </div>
          <div className="pt-4">
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save payment'}
            </Button>
          </div>
        </dl>
      </section>
    </form>
  );
}
