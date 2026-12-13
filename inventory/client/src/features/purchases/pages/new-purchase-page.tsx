import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Control, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { lineValue, paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { CASH_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '@shared/enums';
import { createPurchaseSchema, type CreatePurchaseFormInput, type CreatePurchaseInput } from '@shared/schemas/purchases';
import { toMilli, toPaisa } from '@shared/units';
import {
  Button,
  Checkbox,
  DatePicker,
  Field,
  Input,
  LineItems,
  Money,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
  buttonVariants,
  toast,
  type LineColumn,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { SupplierPicker, type PickedSupplier } from '../../suppliers/components/supplier-picker';
import { newRequestKey } from '../api';
import { useCreatePurchase } from '../queries';

type FormInput = CreatePurchaseFormInput;
type Method = (typeof CASH_PAYMENT_METHODS)[number];
const METHOD_OPTIONS: SelectOption<Method>[] = CASH_PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));

/** A typed amount as paisa/milli, or 0 while it isn't a number yet (the preview only). */
function num(convert: (v: string) => number, value: string | undefined): number {
  try {
    return value ? convert(value) : 0;
  } catch {
    return 0;
  }
}

/** Live totals while typing (the server recalculates on save). Null while the discounts don't add up. */
function usePreview(control: Control<FormInput, unknown, CreatePurchaseInput>) {
  const [items, discount, vatAmount, otherCharges, paid] = useWatch({ control, name: ['items', 'discount', 'vatAmount', 'otherCharges', 'payment.amount'] });
  const lineTotals = items.map((i) => lineValue(Math.max(0, num(toMilli, i.qty)), num(toPaisa, i.unitCost)) - num(toPaisa, i.discount));
  const subtotal = lineTotals.reduce((s, v) => s + v, 0);
  const headerDiscount = num(toPaisa, discount);
  if (lineTotals.some((v) => v < 0) || headerDiscount > subtotal) return null;
  const total = subtotal - headerDiscount + num(toPaisa, vatAmount) + num(toPaisa, otherCharges);
  const paidNow = num(toPaisa, paid);
  return { lineTotals, subtotal, total, paid: paidNow, status: paymentStatus(total, paidNow) };
}

/** Record a purchase (app-flow.md §4.2): supplier, items, discount/VAT/charges, received now, paid now. */
export function NewPurchasePage() {
  const navigate = useNavigate();
  const create = useCreatePurchase();
  const [key] = useState(newRequestKey);
  const [supplier, setSupplier] = useState<PickedSupplier | null>(null);
  const [products, setProducts] = useState<ReadonlyMap<string, PickedProduct>>(new Map());
  const [picking, setPicking] = useState(true);

  const form = useForm<FormInput, unknown, CreatePurchaseInput>({
    resolver: zodResolver(createPurchaseSchema),
    defaultValues: {
      supplierId: '',
      date: todayBizDate(),
      supplierInvoiceNo: '',
      items: [],
      discount: '0',
      vatAmount: '0',
      otherCharges: '0',
      receiveNow: true,
      payment: { amount: '0', method: 'CASH', reference: '' },
      note: '',
    },
  });
  // The rows follow `products` (a Map keeps insertion order); form `items` holds the same order.
  // No useFieldArray: it would add ~2 KB gzip to the entry bundle (NFR-8).
  const rows = [...products.values()];
  const { errors, isSubmitting } = form.formState;
  const preview = usePreview(form.control);
  const receiveNow = useWatch({ control: form.control, name: 'receiveNow' });
  const method = useWatch({ control: form.control, name: 'payment.method' });
  const date = useWatch({ control: form.control, name: 'date' });

  const addProduct = (p: PickedProduct) => {
    if (products.has(p.id)) {
      toast.error(`${p.name} is already in the list`);
      return;
    }
    setProducts(new Map(products).set(p.id, p));
    form.setValue('items', [...form.getValues('items'), { productId: p.id, qty: '', unitCost: '', discount: '0' }]);
    setPicking(false);
  };

  const fields: Path<FormInput>[] = [
    'supplierId',
    'date',
    'supplierInvoiceNo',
    'discount',
    'vatAmount',
    'otherCharges',
    'payment.amount',
    'payment.reference',
    'note',
    ...rows.flatMap((_, i) => [`items.${i}.qty`, `items.${i}.unitCost`, `items.${i}.discount`] as const),
  ];

  const submit = form.handleSubmit(async () => {
    try {
      const saved = await create.mutateAsync({ input: form.getValues(), key });
      toast.success(`Purchase ${saved.purchaseNo} saved`);
      void navigate(`/purchases/${saved.id}`);
    } catch (err) {
      showError(err, { setError: form.setError, fields });
    }
  });

  const columns: LineColumn<PickedProduct>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (p) => (
        <span className="flex flex-col">
          <span className="font-semibold">{p.name}</span>
          <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
        </span>
      ),
    },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      className: 'w-32',
      render: (row, i) => {
        const error = errors.items?.[i]?.qty?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`Quantity, line ${String(i + 1)} (${row.unit.shortName})`}
              inputMode="decimal"
              className="text-right tabular-nums"
              aria-invalid={Boolean(error)}
              {...form.register(`items.${i}.qty`)}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'unitCost',
      header: 'Unit cost',
      align: 'right',
      className: 'w-32',
      render: (_row, i) => {
        const error = errors.items?.[i]?.unitCost?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input aria-label={`Unit cost, line ${String(i + 1)}`} inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(error)} {...form.register(`items.${i}.unitCost`)} />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      className: 'w-28',
      render: (_row, i) => {
        const error = errors.items?.[i]?.discount?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input aria-label={`Discount, line ${String(i + 1)}`} inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(error)} {...form.register(`items.${i}.discount`)} />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    { key: 'amount', header: 'Amount', align: 'right', className: 'w-32', render: (_row, i) => <Money paisa={preview?.lineTotals[i] ?? 0} /> },
  ];

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <PageHeader
        title="Record purchase"
        description="Goods bought from a supplier. Once saved it can't be edited, only voided."
        actions={
          <Link to="/purchases" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />

      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        {supplier ? (
          <Field label="Supplier" htmlFor="purchase-supplier">
            <div id="purchase-supplier" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
              <span className="flex flex-col">
                <span className="font-semibold">{supplier.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{supplier.code}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSupplier(null);
                  form.setValue('supplierId', '');
                }}
              >
                Change
              </Button>
            </div>
          </Field>
        ) : (
          <Field label="Supplier" htmlFor="purchase-supplier-search" error={errors.supplierId ? 'Pick a supplier' : undefined}>
            <SupplierPicker
              id="purchase-supplier-search"
              invalid={Boolean(errors.supplierId)}
              onPick={(s) => {
                setSupplier(s);
                form.setValue('supplierId', s.id, { shouldValidate: form.formState.isSubmitted });
              }}
            />
          </Field>
        )}
        <Field label="Date" htmlFor="purchase-date" error={errors.date?.message}>
          <DatePicker id="purchase-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <Field label="Supplier's bill number" htmlFor="purchase-bill" error={errors.supplierInvoiceNo?.message} hint="Optional">
          <Input id="purchase-bill" {...form.register('supplierInvoiceNo')} />
        </Field>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Items</h2>
        {rows.length ? (
          <LineItems
            columns={columns}
            rows={rows}
            rowKey={(p) => p.id}
            minRows={0}
            addLabel="Add product"
            onAdd={() => setPicking(true)}
            onRemove={(i) => {
              const id = rows[i]?.id;
              form.setValue('items', form.getValues('items').filter((_, j) => j !== i));
              if (id) {
                const next = new Map(products);
                next.delete(id);
                setProducts(next);
              }
            }}
          />
        ) : null}
        {picking || rows.length === 0 ? (
          <Field label="Add a product" htmlFor="purchase-product" error={errors.items?.message ?? errors.items?.root?.message}>
            <ProductPicker id="purchase-product" invalid={Boolean(errors.items?.message ?? errors.items?.root)} onPick={addProduct} />
          </Field>
        ) : null}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Discount" htmlFor="purchase-discount" error={errors.discount?.message}>
              <Input id="purchase-discount" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.discount)} {...form.register('discount')} />
            </Field>
            <Field label="VAT" htmlFor="purchase-vat" error={errors.vatAmount?.message}>
              <Input id="purchase-vat" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.vatAmount)} {...form.register('vatAmount')} />
            </Field>
            <Field label="Other charges" htmlFor="purchase-charges" error={errors.otherCharges?.message} hint="Transport, labour">
              <Input id="purchase-charges" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.otherCharges)} {...form.register('otherCharges')} />
            </Field>
          </div>
          <label htmlFor="purchase-receive-now" className="flex items-center gap-2 text-sm">
            <Checkbox id="purchase-receive-now" checked={receiveNow} onCheckedChange={(v) => form.setValue('receiveNow', v)} />
            Received now
          </label>
          <p className="text-xs text-muted-foreground">
            {receiveNow ? 'Stock goes up when you save.' : 'Pending: receive the goods later from Pending products.'}
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Paid now" htmlFor="purchase-paid" error={errors.payment?.amount?.message}>
              <Input id="purchase-paid" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.payment?.amount)} {...form.register('payment.amount')} />
            </Field>
            <Field label="Method" htmlFor="purchase-method">
              <Select id="purchase-method" aria-label="Payment method" value={method ?? 'CASH'} options={METHOD_OPTIONS} onValueChange={(v) => form.setValue('payment.method', v)} />
            </Field>
            <Field label="Reference" htmlFor="purchase-reference" hint="Cheque or transaction no.">
              <Input id="purchase-reference" {...form.register('payment.reference')} />
            </Field>
          </div>
          <Field label="Note" htmlFor="purchase-note" hint="Optional">
            <Textarea id="purchase-note" {...form.register('note')} />
          </Field>
        </div>

        <dl className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm" aria-label="Totals">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>
              <Money paisa={preview?.subtotal ?? 0} />
            </dd>
          </div>
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{preview ? <Money paisa={preview.total} /> : '—'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Paid now</dt>
            <dd>
              <Money paisa={preview?.paid ?? 0} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Due</dt>
            <dd>
              <Money paisa={preview ? Math.max(0, preview.total - preview.paid) : 0} />
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Payment</dt>
            <dd>{preview && preview.total > 0 ? <StatusBadge status={preview.status} /> : '—'}</dd>
          </div>
          <div className="pt-4">
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save purchase'}
            </Button>
          </div>
        </dl>
      </section>
    </form>
  );
}
