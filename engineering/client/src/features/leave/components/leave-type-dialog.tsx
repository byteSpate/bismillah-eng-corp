import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { GENDERS } from '@shared/enums';
import {
  ACCRUAL_BASES,
  ACCRUAL_LABELS,
  type LeaveTypeView,
  type UpdateLeaveTypeInput,
} from '@shared/schemas/leave';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Label,
  Select,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useUpdateLeaveType } from '../queries';

const days = z
  .string()
  .trim()
  .regex(/^\d+(\.5)?$/, 'Whole or half days, e.g. 10 or 2.5');
const whole = z.string().trim().regex(/^\d+$/, 'A whole number');
const optionalWhole = z.string().trim().regex(/^\d*$/, 'A whole number, or empty for no limit');
const optionalDays = z
  .string()
  .trim()
  .regex(/^(\d+(\.5)?)?$/, 'Whole or half days, or empty for no limit');
const nullable = (v: string): number | null => (v === '' ? null : Number(v));
const GENDER_OPTIONS = [
  { value: 'ANY', label: 'Everyone' },
  ...GENDERS.map((g) => ({
    value: g,
    label: g === 'MALE' ? 'Men only' : g === 'FEMALE' ? 'Women only' : 'Other only',
  })),
] as const;

const formSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60),
  isPaid: z.boolean(),
  annualQuota: days,
  carryForwardPct: whole,
  maxConsecutive: optionalWhole,
  maxAccrual: optionalDays,
  minServiceMonths: whole,
  accrualBasis: z.enum(ACCRUAL_BASES),
  genderRestriction: z.enum(['ANY', ...GENDERS]),
  allowsBackdating: z.boolean(),
  allowsHalfDay: z.boolean(),
  countsHolidays: z.boolean(),
  isActive: z.boolean(),
});
type FormInput = z.infer<typeof formSchema>;
const FIELDS = [
  'name',
  'annualQuota',
  'carryForwardPct',
  'maxConsecutive',
  'maxAccrual',
  'minServiceMonths',
] as const;

const toForm = (t: LeaveTypeView): FormInput => ({
  name: t.name,
  isPaid: t.isPaid,
  annualQuota: String(t.annualQuota),
  carryForwardPct: String(t.carryForwardPct),
  maxConsecutive: t.maxConsecutive === null ? '' : String(t.maxConsecutive),
  maxAccrual: t.maxAccrual === null ? '' : String(t.maxAccrual),
  minServiceMonths: String(t.minServiceMonths),
  accrualBasis: t.accrualBasis,
  genderRestriction: t.genderRestriction ?? 'ANY',
  allowsBackdating: t.allowsBackdating,
  allowsHalfDay: t.allowsHalfDay,
  countsHolidays: t.countsHolidays,
  isActive: t.isActive,
});
const toInput = (v: FormInput): UpdateLeaveTypeInput => ({
  ...v,
  annualQuota: Number(v.annualQuota),
  carryForwardPct: Number(v.carryForwardPct),
  maxConsecutive: nullable(v.maxConsecutive),
  maxAccrual: nullable(v.maxAccrual),
  minServiceMonths: Number(v.minServiceMonths),
  genderRestriction: v.genderRestriction === 'ANY' ? null : v.genderRestriction,
});

const FLAGS = [
  ['isPaid', 'Paid leave'],
  ['allowsHalfDay', 'Half days allowed'],
  ['allowsBackdating', 'Can start in the past'],
  ['countsHolidays', 'Weekends and holidays inside it count'],
  ['isActive', 'In use'],
] as const;

/** Settings → Leave types → Edit (FR-B5-01). The code stays; everything else is the owner's policy. */
export function LeaveTypeDialog({ type, onClose }: { type: LeaveTypeView; onClose: () => void }) {
  const update = useUpdateLeaveType();
  const form = useForm<FormInput>({ resolver: zodResolver(formSchema), defaultValues: toForm(type) });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (value) => {
    try {
      await update.mutateAsync({ id: type.id, input: toInput(value) });
      toast.success(`${value.name} saved`);
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });
  const text = (name: (typeof FIELDS)[number], label: string, hint?: string) => (
    <Field label={label} htmlFor={`lt-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`lt-${name}`}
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
        <DialogTitle>Edit {type.name} leave</DialogTitle>
        <DialogDescription>Changes apply to new requests and to this year&apos;s balances.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="lt-name" error={errors.name?.message}>
              <Input id="lt-name" aria-invalid={Boolean(errors.name)} {...form.register('name')} />
            </Field>
            <Field label="How it builds up" htmlFor="lt-accrual">
              <Controller
                control={form.control}
                name="accrualBasis"
                render={({ field }) => (
                  <Select
                    id="lt-accrual"
                    value={field.value}
                    onValueChange={field.onChange}
                    options={ACCRUAL_BASES.map((a) => ({ value: a, label: ACCRUAL_LABELS[a] }))}
                  />
                )}
              />
            </Field>
            {text('annualQuota', 'Days per year')}
            {text('carryForwardPct', 'Carried into next year (%)')}
            {text('maxConsecutive', 'Most days at a time', 'Empty: no limit')}
            {text('maxAccrual', 'Most days held', 'Empty: no limit')}
            {text('minServiceMonths', 'Months of service first')}
            <Field label="Who can take it" htmlFor="lt-gender">
              <Controller
                control={form.control}
                name="genderRestriction"
                render={({ field }) => (
                  <Select
                    id="lt-gender"
                    value={field.value}
                    onValueChange={field.onChange}
                    options={GENDER_OPTIONS}
                  />
                )}
              />
            </Field>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {FLAGS.map(([name, label]) => (
              <div key={name} className="flex items-center gap-2">
                <Controller
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <Checkbox id={`lt-${name}`} checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
                <Label htmlFor={`lt-${name}`}>{label}</Label>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
