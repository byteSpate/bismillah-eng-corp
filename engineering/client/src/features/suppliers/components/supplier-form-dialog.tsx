import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { supplierInputSchema, type SupplierFormInput, type SupplierInput, type SupplierView } from '@shared/schemas/parties';
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Label, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useOpening } from '../../opening/queries';
import { useSaveSupplier } from '../queries';

const FIELDS = ['name', 'phone', 'email', 'address', 'isSubcontractor', 'openingPayable'] as const;

/**
 * Add or edit an Engineering supplier or subcontractor (Admin only, FR-B7-01). The opening payable
 * shows while the opening balance is a draft (FR-B8-02).
 */
export function SupplierFormDialog({ supplier, onClose }: { supplier: SupplierView | null; onClose: () => void }) {
  // After lock an opening payable changes only from the supplier's page, with a reason (FR-B8-02).
  const openingEditable = useOpening().data?.status === 'DRAFT';
  const save = useSaveSupplier();
  const form = useForm<SupplierFormInput, unknown, SupplierInput>({
    resolver: zodResolver(supplierInputSchema),
    defaultValues: {
      name: supplier?.name ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      address: supplier?.address ?? '',
      isSubcontractor: supplier?.isSubcontractor ?? false,
      openingPayable: supplier?.openingPayable ?? '0',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    const { openingPayable, ...rest } = form.getValues();
    const input: SupplierFormInput = openingEditable ? { ...rest, openingPayable } : rest;
    try {
      await save.mutateAsync(supplier ? { id: supplier.id, input } : { id: null, input });
      toast.success(supplier ? 'Supplier saved' : 'Supplier added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const text = (name: 'name' | 'phone' | 'email', label: string, hint?: string) => (
    <Field label={label} htmlFor={`supplier-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`supplier-${name}`}
        inputMode={name === 'phone' ? 'tel' : name === 'email' ? 'email' : undefined}
        aria-invalid={Boolean(errors[name])}
        {...form.register(name)}
      />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{supplier ? `Edit ${supplier.name}` : 'Add supplier'}</DialogTitle>
        <DialogDescription>What we owe them comes from bills and payments.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          {text('name', 'Name')}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('phone', 'Mobile number (optional)', '11 digits, starting with 01.')}
            {text('email', 'Email (optional)')}
          </div>
          <Field label="Address (optional)" htmlFor="supplier-address" error={errors.address?.message}>
            <Textarea id="supplier-address" {...form.register('address')} />
          </Field>
          <div className="flex items-start gap-2">
            <Controller
              control={form.control}
              name="isSubcontractor"
              render={({ field }) => (
                <Checkbox id="supplier-subcontractor" checked={field.value ?? false} onCheckedChange={field.onChange} className="mt-0.5" />
              )}
            />
            <Label htmlFor="supplier-subcontractor" className="flex flex-col gap-0.5">
              <span className="text-foreground">Subcontractor</span>
              <span className="text-xs">Does work on our jobs rather than selling us goods.</span>
            </Label>
          </div>
          {openingEditable ? (
            <Field
              label="Opening payable"
              htmlFor="supplier-openingPayable"
              error={errors.openingPayable?.message}
              hint="What we owed them on day one."
            >
              <Input
                id="supplier-openingPayable"
                inputMode="decimal"
                className="text-right tabular-nums sm:w-48"
                aria-invalid={Boolean(errors.openingPayable)}
                {...form.register('openingPayable')}
              />
            </Field>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : supplier ? 'Save supplier' : 'Add supplier'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
