import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ComponentProps } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { QTY_SCALE } from '@shared/units';
import { openingLineFieldsSchema, openingReasonSchema, type OpeningLineView } from '@shared/schemas/opening';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { useOpeningChange, usePutOpeningLines } from '../queries';

/** The reason is checked on submit, and only after lock. */
const formSchema = openingLineFieldsSchema.extend({ reason: z.string() });
type FormInput = z.input<typeof formSchema>;
const FIELDS = ['qty', 'unitCost', 'reason'] as const;

/**
 * Add or edit an opening stock line. Draft: saved as it is (FR-A2-01). Locked: a change with a
 * reason (FR-A2-03); a lower cost or quantity re-values or takes out what is on hand.
 */
export function OpeningLineDialog({
  line,
  locked,
  onClose,
}: {
  line: OpeningLineView | null;
  locked: boolean;
  onClose: () => void;
}) {
  const [product, setProduct] = useState<PickedProduct | null>(line?.product ?? null);
  const [productError, setProductError] = useState<string>();
  const put = usePutOpeningLines();
  const change = useOpeningChange();
  const form = useForm<FormInput, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { qty: line?.qty ?? '', unitCost: line?.unitCost ?? '', reason: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    if (!product) return;
    if (!product.unit.allowDecimals && values.qty % QTY_SCALE !== 0) {
      form.setError('qty', { message: `${product.unit.shortName} is counted in whole numbers` });
      return;
    }
    const input = form.getValues();
    try {
      if (locked) {
        const reason = openingReasonSchema.safeParse(input.reason);
        if (!reason.success) {
          form.setError('reason', { message: reason.error.issues[0]?.message ?? 'Say why' });
          return;
        }
        await change.mutateAsync({ target: 'STOCK', productId: product.id, qty: input.qty, unitCost: input.unitCost, reason: input.reason });
        toast.success('Opening change saved');
      } else {
        await put.mutateAsync([{ productId: product.id, qty: input.qty, unitCost: input.unitCost }]);
        toast.success(line ? 'Line saved' : 'Line added');
      }
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  // The product isn't a form field: check it on every submit, so its error shows next to the others.
  const onSubmit: NonNullable<ComponentProps<'form'>['onSubmit']> = (e) => {
    if (!product) setProductError('Pick a product');
    void submit(e);
  };

  const title = locked ? `Change opening stock${product ? `: ${product.name}` : ''}` : line ? `Edit ${line.product.name}` : 'Add opening stock';
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {locked
            ? 'Enter what the opening line should have been. The difference is posted to stock today and logged with your reason.'
            : 'What was on the shelf on the opening date, and what one unit cost.'}
        </DialogDescription>
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {product ? (
            <Field label="Product" htmlFor="opening-product">
              <div id="opening-product" className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                <span className="flex flex-col">
                  <span className="font-semibold">{product.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{product.code}</span>
                </span>
                {line ? null : (
                  <Button variant="ghost" size="sm" onClick={() => setProduct(null)}>
                    Change
                  </Button>
                )}
              </div>
            </Field>
          ) : (
            <Field label="Product" htmlFor="opening-product-search" error={productError}>
              <ProductPicker
                id="opening-product-search"
                invalid={Boolean(productError)}
                onPick={(p) => {
                  setProduct(p);
                  setProductError(undefined);
                }}
              />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={`Quantity${product ? ` (${product.unit.shortName})` : ''}`}
              htmlFor="opening-qty"
              error={errors.qty?.message}
              hint={locked ? '0 takes the whole line out.' : undefined}
            >
              <Input id="opening-qty" inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(errors.qty)} {...form.register('qty')} />
            </Field>
            <Field label="Unit cost" htmlFor="opening-unitCost" error={errors.unitCost?.message}>
              <Input
                id="opening-unitCost"
                inputMode="decimal"
                className="text-right tabular-nums"
                aria-invalid={Boolean(errors.unitCost)}
                {...form.register('unitCost')}
              />
            </Field>
          </div>
          {locked ? (
            <Field label="Reason" htmlFor="opening-reason" error={errors.reason?.message}>
              <Textarea id="opening-reason" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
            </Field>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : locked ? 'Save change' : line ? 'Save line' : 'Add line'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
