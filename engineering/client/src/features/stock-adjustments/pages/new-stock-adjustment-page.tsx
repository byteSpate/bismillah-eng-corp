import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { MAX_ADJUSTMENT_LINES, createStockAdjustmentSchema, type CreateStockAdjustmentFormInput, type CreateStockAdjustmentInput } from '@shared/schemas/adjustments';
import { MAX_PAGE_SIZE } from '@shared/schemas/common';
import { fromMilli, toMilli } from '@shared/units';
import { Button, DatePicker, Field, Input, LineItems, PageHeader, Select, Textarea, buttonVariants, toast, type LineColumn, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { catalogApi } from '../../catalog/api';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { useCategories } from '../../catalog/queries';
import { newRequestKey } from '../../../lib/request-key';
import { useCreateStockAdjustment } from '../queries';

type FormInput = CreateStockAdjustmentFormInput;

/** counted − in stock, signed, or null while the count isn't a number yet. */
function difference(counted: string | undefined, stockQty: string | undefined): string | null {
  if (!counted || stockQty === undefined) return null;
  try {
    const diff = toMilli(counted) - toMilli(stockQty);
    return diff > 0 ? `+${fromMilli(diff)}` : diff < 0 ? `−${fromMilli(-diff)}` : fromMilli(0);
  } catch {
    return null;
  }
}

/** Every active product of a category, in pages (the list API caps a page at MAX_PAGE_SIZE). */
async function productsIn(categoryId: string): Promise<PickedProduct[]> {
  const out: PickedProduct[] = [];
  for (let page = 1; out.length < MAX_ADJUSTMENT_LINES; page++) {
    const { rows, meta } = await catalogApi.products({ page, limit: MAX_PAGE_SIZE, q: '', categoryId, lowStock: false, active: 'true' });
    out.push(...rows.map((p) => ({ id: p.id, code: p.code, name: p.name, unit: p.unit, stockQty: p.stockQty })));
    if (page * MAX_PAGE_SIZE >= meta.total) break;
  }
  return out;
}

/** Stock count adjustment (app-flow.md §4.8): pick products or a category, enter the counted qty, give a reason. */
export function NewStockAdjustmentPage() {
  const navigate = useNavigate();
  const create = useCreateStockAdjustment();
  const categories = useCategories();
  const [key] = useState(newRequestKey);
  const [products, setProducts] = useState<ReadonlyMap<string, PickedProduct>>(new Map());
  const [picking, setPicking] = useState(true);
  const [categoryId, setCategoryId] = useState('');
  const [loadingCategory, setLoadingCategory] = useState(false);

  const form = useForm<FormInput, unknown, CreateStockAdjustmentInput>({
    resolver: zodResolver(createStockAdjustmentSchema),
    defaultValues: { date: todayBizDate(), reason: '', lines: [] },
  });
  // Rows follow `products` (a Map keeps insertion order); form `lines` holds the same order (no useFieldArray, NFR-8).
  const rows = [...products.values()];
  const { errors, isSubmitting } = form.formState;
  const date = useWatch({ control: form.control, name: 'date' });
  const lines = useWatch({ control: form.control, name: 'lines' });

  const add = (picked: readonly PickedProduct[]) => {
    const fresh = picked.filter((p) => !products.has(p.id)).slice(0, MAX_ADJUSTMENT_LINES - products.size);
    if (fresh.length === 0) {
      toast.error(picked.length === 1 ? `${picked[0]?.name ?? 'That product'} is already in the list` : 'Those products are already in the list');
      return;
    }
    const next = new Map(products);
    for (const p of fresh) next.set(p.id, p);
    setProducts(next);
    form.setValue('lines', [...form.getValues('lines'), ...fresh.map((p) => ({ productId: p.id, countedQty: '' }))]);
    setPicking(false);
  };

  const addCategory = async () => {
    if (!categoryId) return;
    setLoadingCategory(true);
    try {
      const found = await productsIn(categoryId);
      if (found.length === 0) toast.error('No active products in that category');
      else add(found);
    } catch (err) {
      showError(err);
    } finally {
      setLoadingCategory(false);
    }
  };

  const fields: Path<FormInput>[] = ['date', 'reason', ...rows.map((_, i) => `lines.${i}.countedQty` as const)];
  const submit = form.handleSubmit(async () => {
    try {
      const saved = await create.mutateAsync({ input: form.getValues(), key });
      toast.success(`Count ${saved.adjNo} saved: ${String(saved.changedCount)} changed`);
      void navigate(`/stock/adjust/${saved.id}`);
    } catch (err) {
      showError(err, { setError: form.setError, fields });
    }
  });

  const categoryOptions: SelectOption<string>[] = [
    { value: '', label: 'Pick a category' },
    ...(categories.data ?? []).filter((c) => c.isActive && c.productCount > 0).map((c) => ({ value: c.id, label: `${c.name} (${String(c.productCount)})` })),
  ];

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
    { key: 'system', header: 'In stock', align: 'right', className: 'w-32', render: (p) => <span className="tabular-nums">{`${p.stockQty ?? '—'} ${p.unit.shortName}`}</span> },
    {
      key: 'counted',
      header: 'Counted',
      align: 'right',
      className: 'w-36',
      render: (p, i) => {
        const error = errors.lines?.[i]?.countedQty?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`Counted: ${p.code} (${p.unit.shortName})`}
              inputMode="decimal"
              className="text-right tabular-nums"
              aria-invalid={Boolean(error)}
              {...form.register(`lines.${i}.countedQty`)}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'diff',
      header: 'Difference',
      align: 'right',
      className: 'w-28',
      render: (p, i) => {
        const diff = difference(lines[i]?.countedQty, p.stockQty);
        const tone = diff?.startsWith('+') ? 'text-success' : diff?.startsWith('−') ? 'text-danger' : 'text-muted-foreground';
        return <span className={`tabular-nums ${tone}`}>{diff ?? '—'}</span>;
      },
    },
  ];

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <PageHeader
        title="New stock count"
        description="Enter what is really on the shelf. Each difference moves stock in or out at the average cost. Once saved it can't be edited."
        actions={
          <Link to="/stock/adjust" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />

      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Date" htmlFor="adj-date" error={errors.date?.message}>
          <DatePicker id="adj-date" value={date} aria-invalid={Boolean(errors.date)} onValueChange={(v) => form.setValue('date', v)} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Reason" htmlFor="adj-reason" error={errors.reason?.message} hint="Required, e.g. Monthly count, Broken in the store">
            <Textarea id="adj-reason" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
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
            <Field label="Add a product" htmlFor="adj-product" error={errors.lines?.message ?? errors.lines?.root?.message}>
              <ProductPicker id="adj-product" invalid={Boolean(errors.lines?.message ?? errors.lines?.root)} onPick={(p) => add([p])} />
            </Field>
            <Field label="Or a whole category" htmlFor="adj-category">
              <div className="flex gap-2">
                <Select id="adj-category" aria-label="Category to count" className="flex-1" value={categoryId} options={categoryOptions} onValueChange={setCategoryId} />
                <Button variant="outline" disabled={!categoryId || loadingCategory} onClick={() => void addCategory()}>
                  {loadingCategory ? 'Adding…' : 'Add all'}
                </Button>
              </div>
            </Field>
          </div>
        ) : null}
      </section>

      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Save count'}
        </Button>
      </div>
    </form>
  );
}
