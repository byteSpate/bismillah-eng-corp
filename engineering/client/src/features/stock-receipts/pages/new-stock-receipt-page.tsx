import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import {
  MAX_RECEIPT_LINES,
  createStockReceiptSchema,
  type CreateStockReceiptFormInput,
  type CreateStockReceiptInput,
} from '@shared/schemas/stock-receipts';
import type { VendorOrderView } from '@shared/schemas/vendor-orders';
import { fromMilli, toCost, toMilli } from '@shared/units';
import { Button, DatePicker, Facts, Field, Input, LineItems, Money, PageHeader, Skeleton, Textarea, buttonVariants, linkClass, toast, type LineColumn } from '@ui';
import { showError } from '../../../lib/errors';
import { newRequestKey } from '../../../lib/request-key';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { useVendorOrder } from '../../vendor-orders/queries';
import { useCreateStockReceipt } from '../queries';

type FormInput = CreateStockReceiptFormInput;

/** qty × unit cost in paisa, or null while either isn't a number yet. */
function lineValue(qty: string | undefined, unitCost: string | undefined): number | null {
  if (!qty || !unitCost) return null;
  try {
    return costValue(toMilli(qty), toCost(unitCost));
  } catch {
    return null;
  }
}

/** What is left to receive on each stocked goods line of a PO issued, as receipt rows. */
function fromPo(po: VendorOrderView): { products: Map<string, PickedProduct>; lines: FormInput['lines'] } {
  const products = new Map<string, PickedProduct>();
  const lines: FormInput['lines'] = [];
  for (const l of po.lines) {
    if (!l.product || products.has(l.product.id)) continue;
    const left = toMilli(l.qty) - toMilli(l.receivedQty);
    if (left <= 0) continue;
    products.set(l.product.id, { id: l.product.id, code: l.product.code, name: l.product.name, unit: { shortName: l.unitLabel, allowDecimals: l.product.allowDecimals } });
    lines.push({ productId: l.product.id, qty: fromMilli(left), unitCost: l.rate });
  }
  return { products, lines };
}

/**
 * New stock receipt (app-flow.md §5.2 step 4): standalone, or from a PO issued (`?vendorOrderId=`),
 * which fills in what is left to receive of its products at the PO rate.
 */
export function NewStockReceiptPage() {
  const vendorOrderId = useSearchParams()[0].get('vendorOrderId') ?? '';
  const po = useVendorOrder(vendorOrderId);
  if (vendorOrderId && !po.data) return <Skeleton className="h-64 w-full" />;
  return <ReceiptForm key={po.data?.id ?? 'standalone'} po={po.data ?? null} />;
}

function ReceiptForm({ po }: { po: VendorOrderView | null }) {
  const navigate = useNavigate();
  const create = useCreateStockReceipt();
  const [key] = useState(newRequestKey);
  const [start] = useState(() => (po ? fromPo(po) : { products: new Map<string, PickedProduct>(), lines: [] }));
  const [products, setProducts] = useState<ReadonlyMap<string, PickedProduct>>(start.products);
  const [picking, setPicking] = useState(start.lines.length === 0);

  const form = useForm<FormInput, unknown, CreateStockReceiptInput>({
    resolver: zodResolver(createStockReceiptSchema),
    defaultValues: { date: todayBizDate(), note: '', vendorOrderId: po?.id ?? null, lines: start.lines },
  });
  // Rows follow `products` (a Map keeps insertion order); form `lines` holds the same order (no useFieldArray, NFR-8).
  const rows = [...products.values()];
  const { errors, isSubmitting } = form.formState;
  const date = useWatch({ control: form.control, name: 'date' });
  const lines = useWatch({ control: form.control, name: 'lines' });
  const values = lines.map((l) => lineValue(l.qty, l.unitCost));
  const total = values.reduce<number | null>((sum, v) => (sum === null || v === null ? null : sum + v), 0);

  const add = (p: PickedProduct) => {
    if (products.has(p.id)) {
      toast.error(`${p.name} is already on the receipt`);
      return;
    }
    if (products.size >= MAX_RECEIPT_LINES) {
      toast.error(`At most ${String(MAX_RECEIPT_LINES)} products in one receipt`);
      return;
    }
    setProducts(new Map(products).set(p.id, p));
    form.setValue('lines', [...form.getValues('lines'), { productId: p.id, qty: '', unitCost: '' }]);
    setPicking(false);
  };

  const fields: Path<FormInput>[] = ['date', 'note', ...rows.flatMap((_, i) => [`lines.${i}.qty` as const, `lines.${i}.unitCost` as const])];
  const submit = form.handleSubmit(async () => {
    try {
      const saved = await create.mutateAsync({ input: form.getValues(), key });
      toast.success(`Receipt ${saved.receiptNo} saved`);
      void navigate(`/stock/receipts/${saved.id}`);
    } catch (err) {
      showError(err, { setError: form.setError, fields });
    }
  });

  const numberInput = (i: number, name: 'qty' | 'unitCost', label: string) => {
    const error = errors.lines?.[i]?.[name]?.message;
    return (
      <div className="flex flex-col gap-1">
        <Input aria-label={label} inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(error)} {...form.register(`lines.${i}.${name}`)} />
        {error ? <span className="text-xs text-danger">{error}</span> : null}
      </div>
    );
  };

  const columns: LineColumn<PickedProduct>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (p) => (
        <span className="flex flex-col">
          <span className="font-semibold">{p.name}</span>
          <span className="font-mono text-xs text-muted-foreground">
            {p.code} · {p.stockQty ?? '—'} {p.unit.shortName} in stock
          </span>
        </span>
      ),
    },
    { key: 'qty', header: 'Qty', align: 'right', className: 'w-36', render: (p, i) => numberInput(i, 'qty', `Quantity: ${p.code} (${p.unit.shortName})`) },
    { key: 'cost', header: 'Unit cost', align: 'right', className: 'w-36', render: (p, i) => numberInput(i, 'unitCost', `Unit cost: ${p.code}`) },
    {
      key: 'value',
      header: 'Value',
      align: 'right',
      className: 'w-32',
      render: (_, i) => {
        const v = values[i];
        return v === null || v === undefined ? <span className="text-muted-foreground">—</span> : <Money paisa={v} />;
      },
    },
  ];

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <PageHeader
        title="New stock receipt"
        description="Goods that arrived: each line adds stock at its unit cost and moves the average cost. A saved receipt is voided, never edited."
        actions={
          <Link to={po ? `/purchasing/orders/${po.id}` : '/stock/receipts'} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />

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
          ]}
        />
      ) : null}
      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Date" htmlFor="rcv-date" error={errors.date?.message}>
          <DatePicker id="rcv-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Note" htmlFor="rcv-note" error={errors.note?.message} hint="Optional, e.g. where the goods came from">
            <Textarea id="rcv-note" aria-invalid={Boolean(errors.note)} {...form.register('note')} />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Products</h2>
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
              form.setValue('lines', form.getValues('lines').filter((_, j) => j !== i));
              if (id) {
                const next = new Map(products);
                next.delete(id);
                setProducts(next);
              }
            }}
          />
        ) : null}
        {picking || rows.length === 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Add a product" htmlFor="rcv-product" error={errors.lines?.message ?? errors.lines?.root?.message}>
              <ProductPicker id="rcv-product" invalid={Boolean(errors.lines?.message ?? errors.lines?.root)} onPick={add} />
            </Field>
          </div>
        ) : null}
      </section>

      <div className="flex items-center justify-end gap-4">
        {rows.length ? (
          <span className="text-sm text-muted-foreground">
            Total {total === null ? '—' : <Money paisa={total} />}
          </span>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Save receipt'}
        </Button>
      </div>
    </form>
  );
}
