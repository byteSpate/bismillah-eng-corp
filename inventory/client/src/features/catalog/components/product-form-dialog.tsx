import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  productInputSchema,
  type ProductFormInput,
  type ProductInput,
  type ProductView,
} from '@shared/schemas/catalog';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useCategories, useSaveProduct, useUnits } from '../queries';

const FIELDS = [
  'code',
  'name',
  'categoryId',
  'unitId',
  'buyPrice',
  'shopPrice',
  'wholesalePrice',
  'minStock',
] as const;

/** Active rows, plus the product's current one even if it was deactivated since. */
function optionsOf<T extends { id: string; isActive: boolean }>(
  rows: readonly T[] | undefined,
  current: string,
  label: (row: T) => string,
) {
  return (rows ?? [])
    .filter((r) => r.isActive || r.id === current)
    .map((r) => ({ value: r.id, label: label(r) }));
}

export function ProductFormDialog({
  product,
  onClose,
}: {
  product: ProductView | null;
  onClose: () => void;
}) {
  const save = useSaveProduct();
  const categories = useCategories();
  const units = useUnits();
  const form = useForm<ProductFormInput, unknown, ProductInput>({
    resolver: zodResolver(productInputSchema),
    defaultValues: {
      code: product?.code ?? '',
      name: product?.name ?? '',
      categoryId: product?.category.id ?? '',
      unitId: product?.unit.id ?? '',
      buyPrice: product?.buyPrice ?? '',
      shopPrice: product?.shopPrice ?? '',
      wholesalePrice: product?.wholesalePrice ?? '',
      minStock: product?.minStock ?? '0',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const unitId = useWatch({ control: form.control, name: 'unitId' });
  const unit = units.data?.find((u) => u.id === unitId);
  const hasStock = product !== null && product.stockQty !== '0.000';

  // The form validates with the API's schema; the API takes the same decimal strings the user typed.
  const onSubmit = form.handleSubmit(async () => {
    const input = form.getValues();
    try {
      await save.mutateAsync(product ? { id: product.id, input } : { id: null, input });
      toast.success(product ? 'Product saved' : 'Product added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const text = (
    name: 'code' | 'name' | 'buyPrice' | 'shopPrice' | 'wholesalePrice' | 'minStock',
    label: string,
    hint?: string,
  ) => (
    <Field label={label} htmlFor={`product-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`product-${name}`}
        inputMode={name === 'code' || name === 'name' ? undefined : 'decimal'}
        className={name === 'code' || name === 'name' ? undefined : 'text-right tabular-nums'}
        aria-invalid={Boolean(errors[name])}
        {...form.register(name)}
      />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{product ? `Edit ${product.code}` : 'Add product'}</DialogTitle>
        <DialogDescription>
          Prices in taka. Stock comes from the opening balance and purchases, not from here.
        </DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {text('code', 'Code', 'Letters, digits and . _ / -')}
            <div className="sm:col-span-2">{text('name', 'Name')}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="product-category" error={errors.categoryId?.message}>
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <Select
                    id="product-category"
                    value={field.value || null}
                    options={optionsOf(categories.data, product?.category.id ?? '', (c) => c.name)}
                    invalid={Boolean(errors.categoryId)}
                    onValueChange={field.onChange}
                  />
                )}
              />
            </Field>
            <Field
              label="Unit"
              htmlFor="product-unit"
              error={errors.unitId?.message}
              hint={hasStock ? 'This product has stock, so its unit is fixed.' : undefined}
            >
              <Controller
                control={form.control}
                name="unitId"
                render={({ field }) => (
                  <Select
                    id="product-unit"
                    value={field.value || null}
                    disabled={hasStock}
                    options={optionsOf(
                      units.data,
                      product?.unit.id ?? '',
                      (u) => `${u.name} (${u.shortName})`,
                    )}
                    invalid={Boolean(errors.unitId)}
                    onValueChange={field.onChange}
                  />
                )}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            {text('buyPrice', 'Buy price')}
            {text('shopPrice', 'Shop price')}
            {text('wholesalePrice', 'Wholesale price')}
            {text(
              'minStock',
              'Min stock',
              unit ? (unit.allowDecimals ? `In ${unit.shortName}` : `Whole ${unit.shortName}`) : undefined,
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : product ? 'Save product' : 'Add product'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
