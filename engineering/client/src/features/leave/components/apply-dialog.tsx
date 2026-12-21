import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { todayBizDate } from '@shared/dates';
import {
  leaveRequestInputSchema,
  type LeaveRequestFormInput,
  type LeaveRequestInput,
  type Session,
} from '@shared/schemas/leave';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Select,
  Textarea,
  toast,
} from '@ui';
import { ApiError } from '../../../lib/http';
import { showError } from '../../../lib/errors';
import { daysText } from '../format';
import { useApplyLeave, useLeaveTypes, usePreview } from '../queries';

const FIELDS = ['leaveTypeId', 'startDate', 'endDate', 'startSession', 'endSession', 'reason'] as const;
const START_OPTIONS = [
  { value: 'FIRST_HALF', label: 'Full day' },
  { value: 'SECOND_HALF', label: 'From the afternoon' },
] as const;
const END_OPTIONS = [
  { value: 'SECOND_HALF', label: 'Full day' },
  { value: 'FIRST_HALF', label: 'Until noon' },
] as const;

/**
 * Apply for leave (app-flow.md §6.4): type, dates and half days if the type allows, then the charged
 * days and what is left appear before sending.
 */
export function ApplyDialog({ onClose }: { onClose: () => void }) {
  const types = useLeaveTypes();
  const apply = useApplyLeave();
  const form = useForm<LeaveRequestFormInput, unknown, LeaveRequestInput>({
    resolver: zodResolver(leaveRequestInputSchema),
    defaultValues: {
      leaveTypeId: '',
      startDate: todayBizDate(),
      endDate: todayBizDate(),
      startSession: 'FIRST_HALF',
      endSession: 'SECOND_HALF',
      reason: '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const [leaveTypeId, startDate, endDate, startSession, endSession] = useWatch({
    control: form.control,
    name: ['leaveTypeId', 'startDate', 'endDate', 'startSession', 'endSession'],
  });
  const active = (types.data ?? []).filter((t) => t.isActive);
  const type = active.find((t) => t.id === leaveTypeId);
  const halfDays = type?.allowsHalfDay ?? false;
  const ready = Boolean(type && startDate && endDate && endDate >= startDate);
  const preview = usePreview(
    ready
      ? {
          leaveTypeId,
          startDate,
          endDate,
          startSession: halfDays ? (startSession ?? 'FIRST_HALF') : 'FIRST_HALF',
          endSession: halfDays ? (endSession ?? 'SECOND_HALF') : 'SECOND_HALF',
        }
      : null,
  );

  const onSubmit = form.handleSubmit(async (value) => {
    const input = halfDays
      ? value
      : { ...value, startSession: 'FIRST_HALF' as Session, endSession: 'SECOND_HALF' as Session };
    try {
      const created = await apply.mutateAsync(input);
      toast.success(created.status === 'APPROVED' ? 'Leave recorded' : 'Leave request sent');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const previewError = preview.error instanceof ApiError ? preview.error.message : null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Apply for leave</DialogTitle>
        <DialogDescription>Your manager is told and approves or rejects it.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Type" htmlFor="leave-type" error={errors.leaveTypeId?.message}>
            <Controller
              control={form.control}
              name="leaveTypeId"
              render={({ field }) => (
                <Select
                  id="leave-type"
                  value={field.value || null}
                  onValueChange={field.onChange}
                  invalid={Boolean(errors.leaveTypeId)}
                  placeholder="Pick a type"
                  options={active.map((t) => ({ value: t.id, label: t.name }))}
                />
              )}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" htmlFor="leave-start" error={errors.startDate?.message}>
              <Controller
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <DatePicker
                    id="leave-start"
                    value={field.value}
                    aria-invalid={Boolean(errors.startDate)}
                    onValueChange={(v) => {
                      field.onChange(v);
                      if (v && v > form.getValues('endDate')) form.setValue('endDate', v);
                    }}
                  />
                )}
              />
            </Field>
            <Field label="To" htmlFor="leave-end" error={errors.endDate?.message}>
              <Controller
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <DatePicker
                    id="leave-end"
                    value={field.value}
                    min={startDate}
                    aria-invalid={Boolean(errors.endDate)}
                    onValueChange={field.onChange}
                  />
                )}
              />
            </Field>
            {halfDays ? (
              <>
                <Field label="First day" htmlFor="leave-start-session">
                  <Controller
                    control={form.control}
                    name="startSession"
                    render={({ field }) => (
                      <Select
                        id="leave-start-session"
                        value={field.value ?? 'FIRST_HALF'}
                        onValueChange={field.onChange}
                        options={START_OPTIONS}
                      />
                    )}
                  />
                </Field>
                <Field label="Last day" htmlFor="leave-end-session">
                  <Controller
                    control={form.control}
                    name="endSession"
                    render={({ field }) => (
                      <Select
                        id="leave-end-session"
                        value={field.value ?? 'SECOND_HALF'}
                        onValueChange={field.onChange}
                        options={END_OPTIONS}
                      />
                    )}
                  />
                </Field>
              </>
            ) : null}
          </div>
          <div aria-live="polite" className="min-h-6 text-sm">
            {preview.data ? (
              <p>
                <span className="font-semibold">{daysText(preview.data.chargedDays)}</span>
                {preview.data.available !== null ? (
                  <span className="text-muted-foreground">
                    {' '}
                    · {daysText(preview.data.available)} of {type?.name} left now
                  </span>
                ) : (
                  <span className="text-muted-foreground"> · unpaid</span>
                )}
              </p>
            ) : previewError ? (
              <p className="text-danger">{previewError}</p>
            ) : null}
          </div>
          <Field label="Reason (optional)" htmlFor="leave-reason" error={errors.reason?.message}>
            <Textarea id="leave-reason" rows={2} {...form.register('reason')} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Sending…' : 'Send request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
