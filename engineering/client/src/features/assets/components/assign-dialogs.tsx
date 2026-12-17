import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { todayBizDate } from '@shared/dates';
import {
  assignAssetSchema,
  returnAssetSchema,
  type AssetView,
  type AssignAssetFormInput,
  type AssignAssetInput,
  type ReturnAssetFormInput,
  type ReturnAssetInput,
} from '@shared/schemas/assets';
import { Button, DatePicker, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Select, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { EmployeePicker } from '../../employees/components/employee-picker';
import { useAssignAsset, useReturnAsset } from '../queries';

/** Give an asset in the store to an active employee from a date (FR-B3-04). */
export function AssignDialog({ asset, onClose }: { asset: AssetView; onClose: () => void }) {
  const assign = useAssignAsset(asset.id);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const form = useForm<AssignAssetFormInput, unknown, AssignAssetInput>({
    resolver: zodResolver(assignAssetSchema),
    defaultValues: { employeeId: '', date: todayBizDate(), note: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async () => {
    try {
      await assign.mutateAsync(form.getValues());
      toast.success(`${asset.tagNo} given to ${picked?.name ?? 'them'}`);
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: ['employeeId', 'date', 'note'] });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Give {asset.tagNo} to someone</DialogTitle>
        <DialogDescription>{asset.name} moves to In use and shows on their record until it comes back.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Employee" htmlFor="assign-employee" error={errors.employeeId?.message ?? (errors.employeeId ? 'Pick an employee' : undefined)}>
            {picked ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                <span className="font-semibold">{picked.name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPicked(null);
                    form.setValue('employeeId', '');
                  }}
                >
                  Change
                </Button>
              </div>
            ) : (
              <EmployeePicker
                id="assign-employee"
                invalid={Boolean(errors.employeeId)}
                onPick={(e) => {
                  setPicked({ id: e.id, name: e.name });
                  form.setValue('employeeId', e.id, { shouldValidate: true });
                }}
              />
            )}
          </Field>
          <Field label="From" htmlFor="assign-date" error={errors.date?.message}>
            <Controller
              control={form.control}
              name="date"
              render={({ field }) => <DatePicker id="assign-date" value={field.value} aria-invalid={Boolean(errors.date)} onValueChange={field.onChange} />}
            />
          </Field>
          <Field label="Note (optional)" htmlFor="assign-note" error={errors.note?.message}>
            <Textarea id="assign-note" {...form.register('note')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Give asset'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const BACK_TO = [
  { value: 'IN_STORE', label: 'In store' },
  { value: 'IN_REPAIR', label: 'In repair' },
] as const;

/** Take an asset back on a date, into the store or into repair (FR-B3-04). */
export function ReturnDialog({ asset, onClose }: { asset: AssetView; onClose: () => void }) {
  const giveBack = useReturnAsset(asset.id);
  const form = useForm<ReturnAssetFormInput, unknown, ReturnAssetInput>({
    resolver: zodResolver(returnAssetSchema),
    defaultValues: { date: todayBizDate(), toStatus: 'IN_STORE', note: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async () => {
    try {
      await giveBack.mutateAsync(form.getValues());
      toast.success(`${asset.tagNo} returned`);
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: ['date', 'toStatus', 'note'] });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Take back {asset.tagNo}</DialogTitle>
        <DialogDescription>
          From {asset.holder?.name ?? 'its holder'}, who has had it since {asset.heldSince ?? '—'}.
        </DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Returned on" htmlFor="return-date" error={errors.date?.message}>
              <Controller
                control={form.control}
                name="date"
                render={({ field }) => <DatePicker id="return-date" value={field.value} aria-invalid={Boolean(errors.date)} onValueChange={field.onChange} />}
              />
            </Field>
            <Field label="Goes to" htmlFor="return-status" error={errors.toStatus?.message}>
              <Controller
                control={form.control}
                name="toStatus"
                render={({ field }) => <Select id="return-status" value={field.value} options={[...BACK_TO]} onValueChange={field.onChange} />}
              />
            </Field>
          </div>
          <Field label="Note (optional)" htmlFor="return-note" error={errors.note?.message}>
            <Textarea id="return-note" {...form.register('note')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Take back'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
