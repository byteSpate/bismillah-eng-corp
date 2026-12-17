import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { todayBizDate } from '@shared/dates';
import { EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABELS, GENDERS, GENDER_LABELS, WORK_UNITS, WORK_UNIT_LABELS } from '@shared/enums';
import { employeeInputSchema, type EmployeeFormInput, type EmployeeInput, type EmployeeView } from '@shared/schemas/employees';
import { Button, Checkbox, DatePicker, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Label, Select, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useSaveEmployee } from '../queries';
import { EmployeePicker } from './employee-picker';

export const WORK_UNIT_OPTIONS = WORK_UNITS.map((u) => ({ value: u, label: WORK_UNIT_LABELS[u] }));
const TYPE_OPTIONS = EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_TYPE_LABELS[t] }));
const GENDER_OPTIONS = GENDERS.map((g) => ({ value: g, label: GENDER_LABELS[g] }));
const FIELDS = ['name', 'phone', 'email', 'designation', 'workUnit', 'managerId', 'employmentType', 'gender', 'joinDate', 'exitDate', 'deviceUserId'] as const;
type Ref = { id: string; name: string } | null;

/** Add or edit an employee (Admin, schema.md §10). Code is given by the server (EMP-000001). */
export function EmployeeFormDialog({ employee, onClose }: { employee: EmployeeView | null; onClose: () => void }) {
  const save = useSaveEmployee();
  const [manager, setManager] = useState<Ref>(employee?.manager ?? null);
  const form = useForm<EmployeeFormInput, unknown, EmployeeInput>({
    resolver: zodResolver(employeeInputSchema),
    defaultValues: {
      name: employee?.name ?? '',
      phone: employee?.phone ?? '',
      email: employee?.email ?? '',
      designation: employee?.designation ?? '',
      workUnit: employee?.workUnit ?? 'ENGINEERING',
      managerId: employee?.manager?.id ?? '',
      employmentType: employee?.employmentType ?? 'PERMANENT',
      gender: employee?.gender ?? 'MALE',
      joinDate: employee?.joinDate ?? todayBizDate(),
      exitDate: employee?.exitDate ?? '',
      selfCheckInAllowed: employee?.selfCheckInAllowed ?? true,
      deviceUserId: employee?.deviceUserId ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    const input = form.getValues();
    try {
      await save.mutateAsync(employee ? { id: employee.id, input } : { id: null, input });
      toast.success(employee ? 'Employee saved' : 'Employee added');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  const text = (name: 'name' | 'phone' | 'email' | 'designation' | 'deviceUserId', label: string, hint?: string) => (
    <Field label={label} htmlFor={`employee-${name}`} error={errors[name]?.message} hint={hint}>
      <Input
        id={`employee-${name}`}
        inputMode={name === 'phone' ? 'tel' : name === 'email' ? 'email' : undefined}
        aria-invalid={Boolean(errors[name])}
        {...form.register(name)}
      />
    </Field>
  );
  const pick = (name: 'workUnit' | 'employmentType' | 'gender', label: string, options: { value: string; label: string }[]) => (
    <Field label={label} htmlFor={`employee-${name}`} error={errors[name]?.message}>
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => <Select id={`employee-${name}`} value={field.value} options={options} onValueChange={field.onChange} />}
      />
    </Field>
  );
  const date = (name: 'joinDate' | 'exitDate', label: string) => (
    <Field label={label} htmlFor={`employee-${name}`} error={errors[name]?.message}>
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => (
          <DatePicker id={`employee-${name}`} value={field.value ?? ''} aria-invalid={Boolean(errors[name])} onValueChange={field.onChange} />
        )}
      />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{employee ? `Edit ${employee.name}` : 'Add employee'}</DialogTitle>
        <DialogDescription>Everyone on staff, showroom included. Salary comes with payroll.</DialogDescription>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('name', 'Name')}
            {text('phone', 'Mobile number', '11 digits, starting with 01.')}
            {text('designation', 'Designation')}
            {text('email', 'Email (optional)')}
            {pick('workUnit', 'Works in', WORK_UNIT_OPTIONS)}
            {pick('employmentType', 'Employment', TYPE_OPTIONS)}
            {pick('gender', 'Gender', GENDER_OPTIONS)}
            {date('joinDate', 'Joined on')}
          </div>
          <Field label="Manager (optional)" htmlFor="employee-manager" error={errors.managerId?.message}>
            {manager ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                <span className="font-semibold">{manager.name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setManager(null);
                    form.setValue('managerId', '');
                  }}
                >
                  Change
                </Button>
              </div>
            ) : (
              <EmployeePicker
                id="employee-manager"
                exclude={employee?.id}
                invalid={Boolean(errors.managerId)}
                onPick={(m) => {
                  setManager({ id: m.id, name: m.name });
                  form.setValue('managerId', m.id);
                }}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('deviceUserId', 'Machine PIN (optional)', 'Their user number on the attendance machine.')}
            {employee ? date('exitDate', 'Left on (optional)') : null}
          </div>
          <div className="flex items-center gap-2">
            <Controller
              control={form.control}
              name="selfCheckInAllowed"
              render={({ field }) => <Checkbox id="employee-self" checked={field.value ?? true} onCheckedChange={field.onChange} />}
            />
            <Label htmlFor="employee-self">Can check in from their phone</Label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : employee ? 'Save employee' : 'Add employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
