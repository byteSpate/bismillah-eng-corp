import { zodResolver } from '@hookform/resolvers/zod';
import { RiAddLine } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { lineValue } from '@shared/calc';
import { ORDER_KINDS, ORDER_KIND_LABELS, type OrderKind, type OrderLineType } from '@shared/enums';
import {
  MAX_ORDER_LINES,
  createCustomerOrderSchema,
  type CreateCustomerOrderFormInput,
  type CreateCustomerOrderInput,
  type CustomerOrderView,
} from '@shared/schemas/customer-orders';
import { toMilli, toPaisa } from '@shared/units';
import { Button, DatePicker, Field, Input, LineItems, Money, Select, Textarea, toast, type LineColumn } from '@ui';
import { showError } from '../../../lib/errors';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { CustomerPicker } from '../../customers/components/customer-picker';

type FormInput = CreateCustomerOrderFormInput;
interface Row {
  key: string;
  lineType: OrderLineType;
  product: PickedProduct | null;
}
interface PickedCustomer {
  id: string;
  code: string;
  name: string;
}

const KIND_OPTIONS = ORDER_KINDS.map((k) => ({ value: k, label: ORDER_KIND_LABELS[k] }));
let rowSeq = 0;
const nextKey = () => `row-${String(++rowSeq)}`;

/** qty × rate in paisa, or null while either isn't a number yet. */
function amountOf(qty: string | undefined, rate: string | undefined): number | null {
  if (!qty || !rate) return null;
  try {
    return lineValue(toMilli(qty), toPaisa(rate));
  } catch {
    return null;
  }
}

function defaults(order: CustomerOrderView | undefined): FormInput {
  return {
    kind: order?.kind ?? 'PO',
    customerPoNo: order?.customerPoNo ?? '',
    poDate: order?.poDate ?? null,
    customerId: order?.customer.id ?? '',
    title: order?.title ?? '',
    siteAddress: order?.siteAddress ?? '',
    deliveryDate: order?.deliveryDate ?? null,
    note: order?.note ?? '',
    lines: (order?.lines ?? []).map((l) => ({
      lineType: l.lineType,
      productId: l.product?.id ?? null,
      description: l.description,
      unitLabel: l.unitLabel,
      qty: l.qty,
      rate: l.rate,
    })),
  };
}

/**
 * The PO received / direct job form (app-flow.md §5.1 step 1), for a new order and for editing one
 * that has nothing delivered or invoiced yet. Goods lines pick an Engineering product; service lines
 * are free text. Rows follow `rows`; the form's `lines` holds the same order (no useFieldArray, NFR-8).
 */
export function OrderForm({
  order,
  submitLabel,
  onSubmit,
  actions,
}: {
  order?: CustomerOrderView;
  submitLabel: string;
  onSubmit: (input: FormInput) => Promise<void>;
  actions?: ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    (order?.lines ?? []).map((l) => ({
      key: nextKey(),
      lineType: l.lineType,
      product: l.product ? { id: l.product.id, code: l.product.code, name: l.product.name, unit: { shortName: l.unitLabel, allowDecimals: l.product.allowDecimals } } : null,
    })),
  );
  const [customer, setCustomer] = useState<PickedCustomer | null>(order ? order.customer : null);
  const [pickingProduct, setPickingProduct] = useState(false);

  const form = useForm<FormInput, unknown, CreateCustomerOrderInput>({
    resolver: zodResolver(createCustomerOrderSchema),
    defaultValues: defaults(order),
  });
  const { errors, isSubmitting } = form.formState;
  const kind = useWatch({ control: form.control, name: 'kind' });
  const poDate = useWatch({ control: form.control, name: 'poDate' }) ?? '';
  const deliveryDate = useWatch({ control: form.control, name: 'deliveryDate' }) ?? '';
  const lines = useWatch({ control: form.control, name: 'lines' });
  const amounts = lines.map((l) => amountOf(l.qty, l.rate));
  const total = amounts.reduce<number | null>((sum, v) => (sum === null || v === null ? null : sum + v), 0);

  const addRow = (lineType: OrderLineType, product: PickedProduct | null) => {
    if (rows.length >= MAX_ORDER_LINES) {
      toast.error(`At most ${String(MAX_ORDER_LINES)} lines in one order`);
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
    'kind',
    'customerPoNo',
    'poDate',
    'customerId',
    'title',
    'siteAddress',
    'deliveryDate',
    'note',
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

  const lineError = (i: number, name: 'description' | 'unitLabel' | 'qty' | 'rate' | 'productId') => errors.lines?.[i]?.[name]?.message;
  const lineInput = (i: number, name: 'description' | 'unitLabel' | 'qty' | 'rate', label: string, opts: { numeric?: boolean; placeholder?: string } = {}) => {
    const error = lineError(i, name);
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

  const columns: LineColumn<Row>[] = [
    {
      key: 'item',
      header: 'Item',
      render: (r, i) =>
        r.product ? (
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs text-muted-foreground">
              Goods · {r.product.code}
              {r.product.stockQty !== undefined ? ` · ${r.product.stockQty} ${r.product.unit.shortName} in stock` : ''}
            </span>
            {lineInput(i, 'description', `Description: line ${String(i + 1)}`, { placeholder: r.product.name })}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Service</span>
            {lineInput(i, 'description', `Description: line ${String(i + 1)}`, { placeholder: 'e.g. Electrical wiring, 3rd floor' })}
          </div>
        ),
    },
    {
      key: 'unit',
      header: 'Unit',
      className: 'w-28',
      render: (r, i) => (r.product ? <span className="text-sm">{r.product.unit.shortName}</span> : lineInput(i, 'unitLabel', `Unit: line ${String(i + 1)}`, { placeholder: 'job' })),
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

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Kind" htmlFor="order-kind" error={errors.kind?.message}>
          <Select<OrderKind> id="order-kind" value={kind} options={KIND_OPTIONS} onValueChange={(v) => form.setValue('kind', v)} />
        </Field>
        {kind === 'PO' ? (
          <>
            <Field label="Customer PO number" htmlFor="order-po" error={errors.customerPoNo?.message}>
              <Input id="order-po" aria-invalid={Boolean(errors.customerPoNo)} {...form.register('customerPoNo')} />
            </Field>
            <Field label="PO date" htmlFor="order-po-date" error={errors.poDate?.message}>
              <DatePicker id="order-po-date" value={poDate} aria-invalid={Boolean(errors.poDate)} onValueChange={(v) => form.setValue('poDate', v === '' ? null : v)} />
            </Field>
          </>
        ) : (
          <p className="text-sm text-muted-foreground md:col-span-2 md:self-center">A direct job has no customer PO, e.g. a spoken order.</p>
        )}
        <div className="md:col-span-3">
          <Field label="Customer" htmlFor="order-customer" error={errors.customerId?.message}>
            {customer ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                <span className="flex flex-col">
                  <span className="font-semibold">{customer.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{customer.code}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCustomer(null);
                    form.setValue('customerId', '');
                  }}
                >
                  Change
                </Button>
              </div>
            ) : (
              <CustomerPicker
                id="order-customer"
                invalid={Boolean(errors.customerId)}
                onPick={(c) => {
                  setCustomer({ id: c.id, code: c.code, name: c.name });
                  form.setValue('customerId', c.id);
                  form.clearErrors('customerId');
                }}
              />
            )}
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Title" htmlFor="order-title" error={errors.title?.message} hint="The work or the site, e.g. Factory wiring, shed 3">
            <Input id="order-title" aria-invalid={Boolean(errors.title)} {...form.register('title')} />
          </Field>
        </div>
        <Field label="Delivery date (optional)" htmlFor="order-delivery" error={errors.deliveryDate?.message}>
          <DatePicker id="order-delivery" value={deliveryDate} onValueChange={(v) => form.setValue('deliveryDate', v === '' ? null : v)} />
        </Field>
        <div className="md:col-span-3 grid gap-4 md:grid-cols-2">
          <Field label="Site address (optional)" htmlFor="order-site" error={errors.siteAddress?.message}>
            <Textarea id="order-site" {...form.register('siteAddress')} />
          </Field>
          <Field label="Note (optional)" htmlFor="order-note" error={errors.note?.message}>
            <Textarea id="order-note" {...form.register('note')} />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Lines</h2>
        {rows.length ? (
          <LineItems
            columns={columns}
            rows={rows}
            rowKey={(r) => r.key}
            minRows={0}
            addLabel="Add goods"
            onAdd={() => setPickingProduct(true)}
            onRemove={removeRow}
            footer={
              <Button variant="outline" size="sm" onClick={() => addRow('SERVICE', null)}>
                <RiAddLine size={18} />
                Add service
              </Button>
            }
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setPickingProduct(true)}>
              <RiAddLine size={18} />
              Add goods
            </Button>
            <Button variant="outline" size="sm" onClick={() => addRow('SERVICE', null)}>
              <RiAddLine size={18} />
              Add service
            </Button>
          </div>
        )}
        {errors.lines?.message ?? errors.lines?.root?.message ? (
          <p role="alert" className="text-xs text-danger">
            {errors.lines.message ?? errors.lines.root?.message}
          </p>
        ) : null}
        {pickingProduct ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Add a product" htmlFor="order-product">
              <ProductPicker
                id="order-product"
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

      <div className="flex flex-wrap items-center justify-end gap-4">
        {rows.length ? (
          <span className="text-sm text-muted-foreground">
            Total before VAT {total === null ? '—' : <Money paisa={total} />}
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
