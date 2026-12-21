import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { ROLES, ROLE_LABELS } from '@shared/enums';
import { emailSchema, phoneSchema } from '@shared/schemas/common';
import type { UserView, UserWithTempPassword } from '@shared/schemas/users';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Select } from '@ui';
import { showError } from '../../../lib/errors';
import { EmployeePicker } from '../../employees/components/employee-picker';
import { useCreateUser, useUpdateUser } from '../queries';

export const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }));

/** The API's createUserSchema, with an empty email allowed in the form (sent as absent). */
const userFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  phone: phoneSchema,
  email: z.union([z.literal(''), emailSchema]),
  role: z.enum(ROLES),
  /** Set by the picker; '' = none. */
  employeeId: z.string(),
});
type UserFormInput = z.input<typeof userFormSchema>;
type UserFormValues = z.output<typeof userFormSchema>;
const FIELDS = ['name', 'phone', 'email', 'role', 'employeeId'] as const;
type EmployeeRef = { id: string; code: string; name: string } | null;

export function UserFormDialog({
  user,
  isSelf,
  onClose,
  onCreated,
  onUpdated,
}: {
  user: UserView | null;
  isSelf: boolean;
  onClose: () => void;
  onCreated: (result: UserWithTempPassword) => void;
  onUpdated: () => void;
}) {
  const create = useCreateUser();
  const update = useUpdateUser();
  const [employee, setEmployee] = useState<EmployeeRef>(user?.employee ?? null);
  const form = useForm<UserFormInput, unknown, UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      name: user?.name ?? '',
      phone: user?.phone ?? '',
      email: user?.email ?? '',
      role: user?.role ?? 'EMPLOYEE',
      employeeId: user?.employee?.id ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (user) {
        const linkChanged = values.employeeId !== (user.employee?.id ?? '');
        await update.mutateAsync({
          id: user.id,
          input: { name: values.name, ...(isSelf ? {} : { role: values.role }), ...(linkChanged ? { employeeId: values.employeeId || null } : {}) },
        });
        onUpdated();
      } else {
        const { email, employeeId, ...rest } = values;
        onCreated(await create.mutateAsync({ ...rest, ...(email ? { email } : {}), employeeId: employeeId || null }));
      }
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>{user ? `Edit ${user.name}` : 'Add user'}</DialogTitle>
        {!user ? <DialogDescription>They get a temporary password and must change it at first login.</DialogDescription> : null}
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Name" htmlFor="user-name" error={errors.name?.message}>
            <Input id="user-name" autoFocus aria-invalid={Boolean(errors.name)} {...form.register('name')} />
          </Field>
          <Field
            label="Mobile number"
            htmlFor="user-phone"
            error={errors.phone?.message}
            hint={user ? 'The phone number is the login and can’t be changed.' : '11 digits, starting with 01. Used to log in.'}
          >
            <Input
              id="user-phone"
              inputMode="tel"
              disabled={Boolean(user)}
              aria-invalid={Boolean(errors.phone)}
              {...form.register('phone')}
            />
          </Field>
          {!user ? (
            <Field label="Email (optional)" htmlFor="user-email" error={errors.email?.message}>
              <Input id="user-email" type="email" aria-invalid={Boolean(errors.email)} {...form.register('email')} />
            </Field>
          ) : null}
          <Field
            label="Role"
            htmlFor="user-role"
            error={errors.role?.message}
            hint={isSelf ? 'You can’t change your own role.' : undefined}
          >
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <Select
                  id="user-role"
                  value={field.value}
                  options={ROLE_OPTIONS}
                  disabled={isSelf}
                  invalid={Boolean(errors.role)}
                  onValueChange={field.onChange}
                />
              )}
            />
          </Field>
          <Field
            label="Employee (optional)"
            htmlFor="user-employee"
            error={errors.employeeId?.message}
            hint="The staff member this login belongs to. Check-in, leave and the team view need it."
          >
            {employee ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                <span>
                  <span className="font-semibold">{employee.name}</span>{' '}
                  <span className="font-mono text-xs text-muted-foreground">{employee.code}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEmployee(null);
                    form.setValue('employeeId', '');
                  }}
                >
                  Remove
                </Button>
              </div>
            ) : (
              <EmployeePicker
                id="user-employee"
                invalid={Boolean(errors.employeeId)}
                onPick={(e) => {
                  setEmployee({ id: e.id, code: e.code, name: e.name });
                  form.setValue('employeeId', e.id);
                }}
              />
            )}
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : user ? 'Save user' : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
