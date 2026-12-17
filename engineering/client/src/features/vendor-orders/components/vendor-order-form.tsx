import { zodResolver } from '@hookform/resolvers/zod';
import { RiAddLine } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { lineValue } from '@shared/calc';
import type { OrderLineType } from '@shared/enums';
import {
  MAX_VENDOR_ORDER_LINES,
  createVendorOrderSchema,
  type CreateVendorOrderFormInput,
  type CreateVendorOrderInput,
  type VendorOrderView,
} from '@shared/schemas/vendor-orders';
import { toMilli, toPaisa } from '@shared/units';
import { Button, DatePicker, Field, Input, LineItems, Money, Textarea, toast, type LineColumn } from '@ui';
import { showError } from '../../../lib/errors';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { JobPicker, type PickedJob } from '../../customer-orders/components/job-picker';
import { SupplierPicker } from '../../suppliers/components/supplier-picker';

type FormInput = CreateVendorOrderFormInput;
interface Row {
  key: string;
  lineType: OrderLineType;
  product: PickedProduct | null;
}
interface PickedSupplier {
  id: string;
  code: string;
  name: string;
}

let rowSeq = 0;
const nextKey = () => `po-row-${String(++rowSeq)}`;
const paisaOf = (s: string | undefined): number | null => {
  if (!s) return null;
  try {
    return toPaisa(s);
  } catch {
    return null;
  }
};
function amountOf(qty: string | undefined, rate: string | undefined): number | null {
  const r = paisaOf(rate);
  if (!qty || r === null) return null;
  try {
    return lineValue(toMilli(qty), r);
  } catch {
    return null;
  }
}

function defaults(po: VendorOrderView | undefined, job: PickedJob | null, today: string): FormInput {
  return {
    supplierId: po?.supplier.id ?? '',
    orderId: po?.order?.id ?? job?.id ?? null,
    date: po?.date ?? today,
    expectedDate: po?.expectedDate ?? null,
    vatAmount: po?.vatAmount ?? '0',
    terms: po?.terms ?? '',
    lines: (po?.lines ?? []).map((l) => ({ lineType: l.lineType, productId: l.product?.id ?? null, description: l.description, unitLabel: l.unitLabel, qty: l.qty, rate: l.rate })),
  };
}

/**
 * The PO issued form (app-flow.md §5.2 step 1), for a new PO and for editing a draft. Goods lines pick
 * an Engineering product (received into stock later) or are site material in free text; service lines
 * are free text. Rows follow `rows`; the form's `lines` holds the same order (no useFieldArray, NFR-8).
 */
export function VendorOrderForm({
  po,
  job: startJob,
  today,
  submitLabel,
  onSubmit,
  actions,
}: {
  po?: VendorOrderView;
  job?: PickedJob | null;
  today: string;
  submitLabel: string;
  onSubmit: (input: FormInput) => Promise<void>;
  actions?: ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    (po?.lines ?? []).map((l) => ({
      key: nextKey(),
      lineType: l.lineType,
      product: l.product ? { id: l.product.id, code: l.product.code, name: l.product.name, unit: { shortName: l.unitLabel, allowDecimals: l.product.allowDecimals } } : null,
    })),
  );
  const [supplier, setSupplier] = useState<PickedSupplier | null>(po ? po.supplier : null);
  const [job, setJob] = useState<PickedJob | null>(po?.order ?? startJob ?? null);
  const [pickingProduct, setPickingProduct] = useState(false);

  const form = useForm<FormInput, unknown, CreateVendorOrderInput>({
    resolver: zodResolver(createVendorOrderSchema),
    defaultValues: defaults(po, startJob ?? null, today),
  });
  const { errors, isSubmitting } = form.formState;
  const date = useWatch({ control: form.control, name: 'date' });
  const expectedDate = useWatch({ control: form.control, name: 'expectedDate' }) ?? '';
  const vatAmount = useWatch({ control: form.control, name: 'vatAmount' });
  const lines = useWatch({ control: form.control, name: 'lines' });
  const amounts = lines.map((l) => amountOf(l.qty, l.rate));
  const subtotal = amounts.reduce<number | null>((sum, v) => (sum === null || v === null ? null : sum + v), 0);
  const vat = paisaOf(typeof vatAmount === 'string' ? vatAmount || '0' : '0');
  const total = subtotal === null || vat === null ? null : subtotal + vat;

  const addRow = (lineType: OrderLineType, product: PickedProduct | null) => {
    if (rows.length >= MAX_VENDOR_ORDER_LINES) {
      toast.error(`At most ${String(MAX_VENDOR_ORDER_LINES)} lines in one PO`);
      return;
    }
    setRows([...rows, { key: nextKey(), lineType, product }]);
    form.setValue('lines', [
      ...form.getValues('lines'),
      { lineType, productId: product?.id ?? null, description: '', unitLabel: product?.unit.shortName ?? '', qty: '', rate: '' },
    ]);
  };
  const removeRow = (i: number) => {
    setRows(rows.filter((_, j) => j !== i));
    form.setValue('lines', form.getValues('lines').filter((_, j) => j !== i));
  };

  const fields: Path<FormInput>[] = [
    'supplierId',
    'orderId',
    'date',
    'expectedDate',
    'vatAmount',
    'terms',
    'lines',
    ...rows.flatMap((_, i) => [`lines.${i}.productId`, `lines.${i}.description`, `lines.${i}.unitLabel`, `lines.${i}.qty`, `lines.${i}.rate`] as const),
  ];
  const submit = form.handleSubmit(async () => {
    try {
      await onSubmit(form.getValues());
    } catch (err) {
      showError(err, { setError: form.setError, fields });
    }
  });

  const lineInput = (i: number, name: 'description' | 'unitLabel' | 'qty' | 'rate', label: string, opts: { numeric?: boolean; placeholder?: string } = {}) => {
    const error = errors.lines?.[i]?.[name]?.message;
    return (
      <div className="flex flex-col gap-1">
        <Input
          aria-label={label}
          inputMode={opts.numeric ? 'decimal' : undefined}
          placeholder={opts.placeholder}
          className={opts.numeric ? 'text-right tabular-nums' : undefined}
          aria-invalid={Boolean(error)}
          {...form.register(`lines.${i}.${name}`)}
        />
        {error ? <span className="text-xs text-danger">{error}</span> : null}
      </div>
    );
  };
  const productError = (i: number) => errors.lines?.[i]?.productId?.message;
  const kindOf = (r: Row) => (r.product ? `Goods · ${r.product.code}` : r.lineType === 'GOODS' ? 'Site material (not stock)' : 'Service');

  const columns: LineColumn<Row>[] = [
    {
      key: 'item',
      header: 'Item',
      render: (r, i) => (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs text-muted-foreground">{kindOf(r)}</span>
          {lineInput(i, 'description', `Description: line ${String(i + 1)}`, { placeholder: r.product?.name ?? (r.lineType === 'GOODS' ? 'e.g. Sand' : 'e.g. Crane hire') })}
          {productError(i) ? <span className="text-xs text-danger">{productError(i)}</span> : null}
        </div>
      ),
    },
    {
      key: 'unit',
      header: 'Unit',
      className: 'w-28',
      render: (r, i) => (r.product ? <span className="text-sm">{r.product.unit.shortName}</span> : lineInput(i, 'unitLabel', `Unit: line ${String(i + 1)}`, { placeholder: r.lineType === 'GOODS' ? 'cft' : 'job' })),
    },
    { key: 'qty', header: 'Qty', align: 'right', className: 'w-32', render: (_, i) => lineInput(i, 'qty', `Quantity: line ${String(i + 1)}`, { numeric: true }) },
    { key: 'rate', header: 'Rate', align: 'right', className: 'w-36', render: (_, i) => lineInput(i, 'rate', `Rate: line ${String(i + 1)}`, { numeric: true }) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      className: 'w-32',
      render: (_, i) => {
        const v = amounts[i];
        return v === null || v === undefined ? <span className="text-muted-foreground">—</span> : <Money paisa={v} />;
      },
    },
  ];
  const addButtons = (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setPickingProduct(true)}>
        <RiAddLine size={18} />
        Add product
      </Button>
      <Button variant="outline" size="sm" onClick={() => addRow('GOODS', null)}>
        <RiAddLine size={18} />
        Add site material
      </Button>
      <Button variant="outline" size="sm" onClick={() => addRow('SERVICE', null)}>
        <RiAddLine size={18} />
        Add service
      </Button>
    </div>
  );

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-2">
        <Field label="Supplier or subcontractor" htmlFor="po-supplier" error={errors.supplierId?.message}>
          {supplier ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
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
          ) : (
            <SupplierPicker
              id="po-supplier"
              invalid={Boolean(errors.supplierId)}
              onPick={(s) => {
                setSupplier({ id: s.id, code: s.code, name: s.name });
                form.setValue('supplierId', s.id);
                form.clearErrors('supplierId');
              }}
            />
          )}
        </Field>
        <Field label="For job (optional)" htmlFor="po-job" error={errors.orderId?.message}>
          {job ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
              <span className="flex flex-col">
                <span className="font-semibold">{job.title}</span>
                <span className="font-mono text-xs text-muted-foreground">{job.orderNo}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setJob(null);
                  form.setValue('orderId', null);
                }}
              >
                Remove
              </Button>
            </div>
          ) : (
            <JobPicker
              id="po-job"
              onPick={(j) => {
                setJob(j);
                form.setValue('orderId', j.id);
              }}
            />
          )}
        </Field>
        <Field label="Date" htmlFor="po-date" error={errors.date?.message}>
          <DatePicker id="po-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <Field label="Needed by (optional)" htmlFor="po-expected" error={errors.expectedDate?.message}>
          <DatePicker id="po-expected" value={expectedDate} aria-invalid={Boolean(errors.expectedDate)} onValueChange={(v) => form.setValue('expectedDate', v === '' ? null : v)} />
        </Field>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Lines</h2>
        {rows.length ? (
          <LineItems columns={columns} rows={rows} rowKey={(r) => r.key} minRows={0} addLabel="Add product" onAdd={() => setPickingProduct(true)} onRemove={removeRow} footer={addButtons} />
        ) : (
          addButtons
        )}
        {errors.lines?.message ?? errors.lines?.root?.message ? (
          <p role="alert" className="text-xs text-danger">
            {errors.lines.message ?? errors.lines.root?.message}
          </p>
        ) : null}
        {pickingProduct ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Add a product" htmlFor="po-product">
              <ProductPicker
                id="po-product"
                autoFocus
                onPick={(p) => {
                  addRow('GOODS', p);
                  setPickingProduct(false);
                }}
              />
            </Field>
          </div>
        ) : null}
      </section>

      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="VAT amount" htmlFor="po-vat" error={errors.vatAmount?.message} hint="As the supplier charges it">
          <Input id="po-vat" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.vatAmount)} {...form.register('vatAmount')} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Terms (optional)" htmlFor="po-terms" error={errors.terms?.message} hint="Delivery, payment, anything the supplier should see">
            <Textarea id="po-terms" {...form.register('terms')} />
          </Field>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-4">
        {rows.length ? (
          <span className="text-sm text-muted-foreground">
            Total {total === null ? '—' : <Money paisa={total} />}
          </span>
        ) : null}
        {actions}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}
