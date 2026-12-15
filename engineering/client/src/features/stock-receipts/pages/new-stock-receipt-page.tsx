import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import {
  MAX_RECEIPT_LINES,
  createStockReceiptSchema,
  type CreateStockReceiptFormInput,
  type CreateStockReceiptInput,
} from '@shared/schemas/stock-receipts';
import { toCost, toMilli } from '@shared/units';
import { Button, DatePicker, Field, Input, LineItems, Money, PageHeader, Textarea, buttonVariants, toast, type LineColumn } from '@ui';
import { showError } from '../../../lib/errors';
import { newRequestKey } from '../../../lib/request-key';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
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

/** New stock receipt (app-flow.md §5.2 step 4, standalone): products, qty and unit cost. */
export function NewStockReceiptPage() {
  const navigate = useNavigate();
  const create = useCreateStockReceipt();
  const [key] = useState(newRequestKey);
  const [products, setProducts] = useState<ReadonlyMap<string, PickedProduct>>(new Map());
  const [picking, setPicking] = useState(true);

  const form = useForm<FormInput, unknown, CreateStockReceiptInput>({
    resolver: zodResolver(createStockReceiptSchema),
    defaultValues: { date: todayBizDate(), note: '', lines: [] },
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
          <Link to="/stock/receipts" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />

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
