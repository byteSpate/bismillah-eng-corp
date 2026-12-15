import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { CUSTOMER_TYPES, CUSTOMER_TYPE_LABELS } from '@shared/enums';
import { customerInputSchema, type CustomerFormInput, type CustomerInput, type CustomerView } from '@shared/schemas/parties';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Select, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { useOpening } from '../../opening/queries';
import { useSaveCustomer } from '../queries';

export const TYPE_OPTIONS = CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }));
const FIELDS = ['name', 'type', 'phone', 'email', 'address', 'binNo', 'creditLimit', 'openingDue'] as const;

/**
 * Add or edit a customer. Showroom staff get the POS quick-add (name, phone, type); the opening due
 * shows only for Admin (FR-A2-02).
 */
export function CustomerFormDialog({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerView | null;
  onClose: () => void;
  /** The POS quick-add picks the new customer at once. */
  onSaved?: (saved: CustomerView) => void;
}) {
  const { can } = useAuth();
  const full = can('customers.manage');
  const opening = can('opening.manage');
  // After lock an opening due changes only from the customer's page, with a reason (FR-A2-03).
  const openingEditable = useOpening(opening).data?.status === 'DRAFT';
  const save = useSaveCustomer();
  const form = useForm<CustomerFormInput, unknown, CustomerInput>({
    resolver: zodResolver(customerInputSchema),
    defaultValues: {
      name: customer?.name ?? '',
      type: customer?.type ?? 'RETAIL',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      address: customer?.address ?? '',
      binNo: customer?.binNo ?? '',
      creditLimit: customer?.creditLimit ?? '',
      ...(opening ? { openingDue: customer?.openingDue ?? '0' } : {}),
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    const values = form.getValues();
    const input: CustomerFormInput = full ? values : { name: values.name, phone: values.phone, type: values.type };
    try {
      const saved = await save.mutateAsync(customer ? { id: customer.id, input } : { id: null, input });
      toast.success(customer ? 'Customer saved' : 'Customer added');
      onSaved?.(saved);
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
  const money = (name: 'creditLimit' | 'openingDue', label: string, hint: string) => (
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
      <DialogContent className={full ? 'max-w-2xl' : 'max-w-md'}>
        <DialogTitle>{customer ? `Edit ${customer.name}` : 'Add customer'}</DialogTitle>
        <DialogDescription>
          {full ? 'The type sets the price at the POS: Retail pays the shop price, Distributor the wholesale price.' : 'Name, mobile number and type. Admin or Manager can add the rest later.'}
        </DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className={full ? 'grid gap-4 sm:grid-cols-2' : 'flex flex-col gap-4'}>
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
            {text('phone', full ? 'Mobile number (optional)' : 'Mobile number', '11 digits, starting with 01.')}
            {full ? text('email', 'Email (optional)') : null}
          </div>
          {full ? (
            <>
              <Field label="Address (optional)" htmlFor="customer-address" error={errors.address?.message}>
                <Textarea id="customer-address" {...form.register('address')} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                {text('binNo', 'BIN (optional)')}
                {money('creditLimit', 'Credit limit (optional)', 'A warning at the POS above this due.')}
                {openingEditable ? money('openingDue', 'Opening due', 'What they owed on day one.') : null}
              </div>
            </>
          ) : null}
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
