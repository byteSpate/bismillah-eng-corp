import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { ROLES, ROLE_LABELS } from '@shared/enums';
import { emailSchema, phoneSchema } from '@shared/schemas/common';
import type { UserView, UserWithTempPassword } from '@shared/schemas/users';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Field, Input, Select } from '@ui';
import { showError } from '../../../lib/errors';
import { useCreateUser, useUpdateUser } from '../queries';

export const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }));

/** The API's createUserSchema, with an empty email allowed in the form (sent as absent). */
const userFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  phone: phoneSchema,
  email: z.union([z.literal(''), emailSchema]),
  role: z.enum(ROLES),
});
type UserFormInput = z.input<typeof userFormSchema>;
type UserFormValues = z.output<typeof userFormSchema>;
const FIELDS = ['name', 'phone', 'email', 'role'] as const;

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
  const form = useForm<UserFormInput, unknown, UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      name: user?.name ?? '',
      phone: user?.phone ?? '',
      email: user?.email ?? '',
      role: user?.role ?? 'SHOWROOM_STAFF',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (user) {
        await update.mutateAsync({ id: user.id, input: { name: values.name, ...(isSelf ? {} : { role: values.role }) } });
        onUpdated();
      } else {
        const { email, ...rest } = values;
        onCreated(await create.mutateAsync(email ? { ...rest, email } : rest));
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
