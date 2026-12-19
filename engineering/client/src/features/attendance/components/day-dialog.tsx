import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { formatBizDate, todayBizDate } from '@shared/dates';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABELS,
  type AttendanceStatus,
  type AttendanceView,
} from '@shared/schemas/attendance';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  Textarea,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { EmployeePicker } from '../../employees/components/employee-picker';
import { clockOf, instantOf } from '../format';
import { useSaveDay } from '../queries';

const AUTO = 'AUTO';
const STATUS_OPTIONS = [
  { value: AUTO, label: 'From the times' },
  ...ATTENDANCE_STATUSES.map((s) => ({ value: s, label: ATTENDANCE_STATUS_LABELS[s] })),
];
const clock = z.union([z.literal(''), z.string().regex(/^\d{2}:\d{2}$/, 'Enter a time')]);
const formSchema = z.object({
  date: z.string().min(1, 'Pick a date'),
  employeeId: z.string().min(1, 'Pick an employee'),
  checkInAt: clock,
  checkOutAt: clock,
  status: z.enum([AUTO, ...ATTENDANCE_STATUSES]),
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(300),
});
type FormValues = z.infer<typeof formSchema>;
const FIELDS = ['date', 'employeeId', 'checkInAt', 'checkOutAt', 'status', 'reason'] as const;

/**
 * Admin enters or corrects a day (FR-B4-04, app-flow.md §6.3). Times are Dhaka clock times on the
 * day; the reason is saved with the correction history.
 */
export function DayDialog({
  day,
  onClose,
}: {
  day: AttendanceView | { employee: AttendanceView['employee']; date: string } | null;
  onClose: () => void;
}) {
  const save = useSaveDay();
  const existing = day && 'id' in day && day.id ? day : null;
  const [employeeName, setEmployeeName] = useState(day?.employee.name ?? '');
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      date: day?.date ?? todayBizDate(),
      employeeId: day?.employee.id ?? '',
      checkInAt: clockOf(existing?.checkInAt ?? null),
      checkOutAt: clockOf(existing?.checkOutAt ?? null),
      status: AUTO,
      reason: '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    const at = (c: string): string | null => (c ? instantOf(v.date, c) : null);
    const status: AttendanceStatus | undefined = v.status === AUTO ? undefined : v.status;
    try {
      if (existing?.id) {
        const changedIn = v.checkInAt !== clockOf(existing.checkInAt);
        const changedOut = v.checkOutAt !== clockOf(existing.checkOutAt);
        await save.mutateAsync({
          id: existing.id,
          input: {
            ...(changedIn ? { checkInAt: at(v.checkInAt) } : {}),
            ...(changedOut ? { checkOutAt: at(v.checkOutAt) } : {}),
            ...(status || (!changedIn && !changedOut)
              ? { status: status ?? existing.status ?? 'ABSENT' }
              : {}),
            reason: v.reason,
          },
        });
      } else {
        await save.mutateAsync({
          id: null,
          input: {
            employeeId: v.employeeId,
            date: v.date,
            checkInAt: at(v.checkInAt),
            checkOutAt: at(v.checkOutAt),
            status,
            reason: v.reason,
          },
        });
      }
      toast.success('Day saved');
      onClose();
    } catch (err) {
      showError(err, {
        setError: form.setError,
        fields: FIELDS,
      });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>
          {existing ? `Correct ${existing.employee.name}, ${formatBizDate(existing.date)}` : 'Enter a day'}
        </DialogTitle>
        <DialogDescription>
          Times are office (Dhaka) time. The reason is kept with the day’s history.
        </DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          {!existing ? (
            <>
              <Field label="Employee" htmlFor="day-employee" error={errors.employeeId?.message}>
                {employeeName ? (
                  <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                    <span className="font-semibold">{employeeName}</span>
                    {!day ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEmployeeName('');
                          form.setValue('employeeId', '');
                        }}
                      >
                        Change
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <EmployeePicker
                    id="day-employee"
                    invalid={Boolean(errors.employeeId)}
                    onPick={(e) => {
                      setEmployeeName(e.name);
                      form.setValue('employeeId', e.id, { shouldValidate: true });
                    }}
                  />
                )}
              </Field>
              <Field label="Date" htmlFor="day-date" error={errors.date?.message}>
                <Controller
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <DatePicker id="day-date" value={field.value} onValueChange={field.onChange} />
                  )}
                />
              </Field>
            </>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Check-in" htmlFor="day-in" error={errors.checkInAt?.message}>
              <Input
                id="day-in"
                type="time"
                aria-invalid={Boolean(errors.checkInAt)}
                {...form.register('checkInAt')}
              />
            </Field>
            <Field label="Check-out" htmlFor="day-out" error={errors.checkOutAt?.message}>
              <Input
                id="day-out"
                type="time"
                aria-invalid={Boolean(errors.checkOutAt)}
                {...form.register('checkOutAt')}
              />
            </Field>
          </div>
          <Field
            label="Status"
            htmlFor="day-status"
            error={errors.status?.message}
            hint="From the times: Present or Late on a check-in, else Absent, Weekend or Holiday."
          >
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <Select
                  id="day-status"
                  value={field.value}
                  options={STATUS_OPTIONS}
                  onValueChange={field.onChange}
                />
              )}
            />
          </Field>
          <Field label="Reason" htmlFor="day-reason" error={errors.reason?.message}>
            <Textarea
              id="day-reason"
              rows={2}
              aria-invalid={Boolean(errors.reason)}
              {...form.register('reason')}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save day'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
