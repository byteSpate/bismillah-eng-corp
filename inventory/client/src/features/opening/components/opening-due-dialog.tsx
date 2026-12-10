import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { dueChangeFieldsSchema, type DueChangeFieldsInput } from '@shared/schemas/opening';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useOpeningChange } from '../queries';

const FIELDS = ['amount', 'reason'] as const;

/** FR-A2-03: after lock, a customer's opening due or a supplier's opening payable changes here, with a reason. */
export function OpeningDueDialog({
  party,
  onClose,
}: {
  party: { kind: 'CUSTOMER' | 'SUPPLIER'; id: string; name: string; opening: string };
  onClose: () => void;
}) {
  const change = useOpeningChange();
  const form = useForm<DueChangeFieldsInput, unknown, z.output<typeof dueChangeFieldsSchema>>({
    resolver: zodResolver(dueChangeFieldsSchema),
    defaultValues: { amount: party.opening, reason: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const label = party.kind === 'CUSTOMER' ? 'Opening due' : 'Opening payable';

  const onSubmit = form.handleSubmit(async () => {
    const { amount, reason } = form.getValues();
    try {
      await change.mutateAsync(
        party.kind === 'CUSTOMER' ? { target: 'CUSTOMER', customerId: party.id, amount, reason } : { target: 'SUPPLIER', supplierId: party.id, amount, reason },
      );
      toast.success(`${label} changed`);
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>Change {label.toLowerCase()}</DialogTitle>
        <DialogDescription>
          The opening balance is locked. The difference is posted to {party.name}&apos;s ledger today and logged with your reason.
        </DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label={label} htmlFor="due-amount" error={errors.amount?.message}>
            <Input id="due-amount" inputMode="decimal" className="text-right tabular-nums sm:w-48" aria-invalid={Boolean(errors.amount)} {...form.register('amount')} />
          </Field>
          <Field label="Reason" htmlFor="due-reason" error={errors.reason?.message}>
            <Textarea id="due-reason" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save change'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
