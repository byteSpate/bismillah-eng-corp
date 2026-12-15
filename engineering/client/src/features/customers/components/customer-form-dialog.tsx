import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { CUSTOMER_TYPES, CUSTOMER_TYPE_LABELS } from '@shared/enums';
import { customerInputSchema, type CustomerFormInput, type CustomerInput, type CustomerView } from '@shared/schemas/parties';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Select, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useOpening } from '../../opening/queries';
import { useSaveCustomer } from '../queries';

export const TYPE_OPTIONS = CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }));
const FIELDS = ['name', 'type', 'phone', 'email', 'address', 'binNo', 'openingDue'] as const;

/**
 * Add or edit an Engineering customer (Admin only, FR-B7-01). The opening due shows while the
 * opening balance is a draft (FR-B8-02).
 */
export function CustomerFormDialog({
  customer,
  onClose,
}: {
  customer: CustomerView | null;
  onClose: () => void;
}) {
  // After lock an opening due changes only from the customer's page, with a reason (FR-B8-02).
  const openingEditable = useOpening(true).data?.status === 'DRAFT';
  const save = useSaveCustomer();
  const form = useForm<CustomerFormInput, unknown, CustomerInput>({
    resolver: zodResolver(customerInputSchema),
    defaultValues: {
      name: customer?.name ?? '',
      type: customer?.type ?? 'CORPORATE',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      address: customer?.address ?? '',
      binNo: customer?.binNo ?? '',
      openingDue: customer?.openingDue ?? '0',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    const { openingDue, ...rest } = form.getValues();
    const input: CustomerFormInput = openingEditable ? { ...rest, openingDue } : rest;
    try {
      await save.mutateAsync(customer ? { id: customer.id, input } : { id: null, input });
      toast.success(customer ? 'Customer saved' : 'Customer added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const text = (name: 'name' | 'phone' | 'email' | 'binNo', label: string, hint?: string) => (
    <Field label={label} htmlFor={`customer-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`customer-${name}`}
        inputMode={name === 'phone' ? 'tel' : name === 'email' ? 'email' : undefined}
        aria-invalid={Boolean(errors[name])}
        {...form.register(name)}
      />
    </Field>
  );
  const money = (name: 'openingDue', label: string, hint: string) => (
    <Field label={label} htmlFor={`customer-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`customer-${name}`}
        inputMode="decimal"
        className="text-right tabular-nums"
        aria-invalid={Boolean(errors[name])}
        {...form.register(name)}
      />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{customer ? `Edit ${customer.name}` : 'Add customer'}</DialogTitle>
        <DialogDescription>Mostly companies. What they owe comes from invoices and payments.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('name', 'Name')}
            <Field label="Type" htmlFor="customer-type" error={errors.type?.message}>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <Select id="customer-type" value={field.value} options={TYPE_OPTIONS} onValueChange={field.onChange} />
                )}
              />
            </Field>
            {text('phone', 'Mobile number (optional)', '11 digits, starting with 01.')}
            {text('email', 'Email (optional)')}
          </div>
          <Field label="Address (optional)" htmlFor="customer-address" error={errors.address?.message}>
            <Textarea id="customer-address" {...form.register('address')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('binNo', 'BIN (optional)')}
            {openingEditable ? money('openingDue', 'Opening due', 'What they owed on day one.') : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : customer ? 'Save customer' : 'Add customer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
