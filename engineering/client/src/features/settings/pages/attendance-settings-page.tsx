import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  attendanceSettingSchema,
  WEEK_DAY_LABELS,
  WEEK_DAYS,
  type AttendanceSetting,
} from '@shared/schemas/settings';
import { Button, Checkbox, Field, Input, Label, PageHeader, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { FormSkeleton } from '../components/form-skeleton';
import { useSaveSetting, useSetting } from '../queries';

/** The form holds grace as text; the API takes whole minutes. */
const formSchema = z
  .object({
    officeStart: z.string(),
    officeEnd: z.string(),
    graceMinutes: z.string().trim().regex(/^\d+$/, 'Enter whole minutes, e.g. 15'),
    weekendDays: z.array(z.number()),
    requireSelfApproval: z.boolean(),
  })
  .transform((v) => ({ ...v, graceMinutes: Number(v.graceMinutes) }))
  .pipe(attendanceSettingSchema);
type FormInput = z.input<typeof formSchema>;
const FIELDS = ['officeStart', 'officeEnd', 'graceMinutes', 'weekendDays'] as const;
const toForm = (s: AttendanceSetting): FormInput => ({ ...s, graceMinutes: String(s.graceMinutes) });

/** Settings → Attendance rules (FR-B4-03): office hours, grace and weekend days decide Late and Weekend. */
export function AttendanceSettingsPage() {
  const query = useSetting('attendance');
  return (
    <>
      <PageHeader
        title="Attendance rules"
        description="A check-in after office start plus grace is Late. Weekend days are not working days."
      />
      {query.data ? <AttendanceForm initial={query.data} /> : <FormSkeleton rows={4} />}
    </>
  );
}

/** Mounted once the rules have loaded, so every field starts with a value. */
function AttendanceForm({ initial }: { initial: AttendanceSetting }) {
  const save = useSaveSetting('attendance');
  const form = useForm<FormInput, unknown, AttendanceSetting>({
    resolver: zodResolver(formSchema),
    defaultValues: toForm(initial),
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const onSubmit = form.handleSubmit(async (value) => {
    try {
      form.reset(toForm(await save.mutateAsync(value)));
      toast.success('Settings saved');
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex max-w-xl flex-col gap-4 panel py-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Office starts" htmlFor="att-start" error={errors.officeStart?.message}>
          <Input
            id="att-start"
            type="time"
            aria-invalid={Boolean(errors.officeStart)}
            {...form.register('officeStart')}
          />
        </Field>
        <Field label="Office ends" htmlFor="att-end" error={errors.officeEnd?.message}>
          <Input
            id="att-end"
            type="time"
            aria-invalid={Boolean(errors.officeEnd)}
            {...form.register('officeEnd')}
          />
        </Field>
        <Field label="Grace (minutes)" htmlFor="att-grace" error={errors.graceMinutes?.message}>
          <Input
            id="att-grace"
            inputMode="numeric"
            className="text-right tabular-nums"
            aria-invalid={Boolean(errors.graceMinutes)}
            {...form.register('graceMinutes')}
          />
        </Field>
      </div>
      <Field label="Weekend days" htmlFor="att-weekend-5" error={errors.weekendDays?.message}>
        <Controller
          control={form.control}
          name="weekendDays"
          render={({ field }) => (
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEEK_DAYS.map((d) => (
                <div key={d} className="flex items-center gap-2">
                  <Checkbox
                    id={`att-weekend-${String(d)}`}
                    checked={field.value.includes(d)}
                    onCheckedChange={(on) =>
                      field.onChange(on ? [...field.value, d].sort() : field.value.filter((x) => x !== d))
                    }
                  />
                  <Label htmlFor={`att-weekend-${String(d)}`}>{WEEK_DAY_LABELS[d]}</Label>
                </div>
              ))}
            </div>
          )}
        />
      </Field>
      <div className="flex items-center gap-2">
        <Controller
          control={form.control}
          name="requireSelfApproval"
          render={({ field }) => (
            <Checkbox id="att-approval" checked={field.value} onCheckedChange={field.onChange} />
          )}
        />
        <Label htmlFor="att-approval">Self check-ins need the manager’s approval</Label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting || !isDirty}>
          {isSubmitting ? 'Saving…' : 'Save rules'}
        </Button>
        <Button variant="outline" disabled={!isDirty || isSubmitting} onClick={() => form.reset()}>
          Discard changes
        </Button>
      </div>
    </form>
  );
}
