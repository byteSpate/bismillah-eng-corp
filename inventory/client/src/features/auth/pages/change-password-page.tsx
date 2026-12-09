import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { passwordSchema } from '@shared/schemas/auth';
import { Button, Field, Input, buttonVariants, toast } from '@ui';
import { HOME } from '../../../app/areas';
import { useAuth } from '../auth-provider';
import { showError } from '../../../lib/errors';
import { AuthCard } from '../components/auth-card';

const formSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], error: "The passwords don't match" })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    error: 'Choose a password different from the current one',
  });
type FormValues = z.infer<typeof formSchema>;
const FIELDS = ['currentPassword', 'newPassword', 'confirmPassword'] as const;

export function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const navigate = useNavigate();
  const forced = user?.mustChangePassword ?? false;
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      const me = await changePassword({ currentPassword, newPassword });
      toast.success('Password changed');
      await navigate(HOME[me.role], { replace: true });
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <AuthCard
      title={forced ? 'Set your own password' : 'Change password'}
      description={forced ? 'You logged in with a temporary password. Choose a new one to continue.' : undefined}
    >
      <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
        <Field
          label={forced ? 'Temporary password' : 'Current password'}
          htmlFor="currentPassword"
          error={errors.currentPassword?.message}
        >
          <Input
            id="currentPassword"
            type="password"
            autoComplete="current-password"
            autoFocus
            aria-invalid={Boolean(errors.currentPassword)}
            {...form.register('currentPassword')}
          />
        </Field>
        <Field label="New password" htmlFor="newPassword" error={errors.newPassword?.message} hint="At least 8 characters.">
          <Input
            id="newPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.newPassword)}
            {...form.register('newPassword')}
          />
        </Field>
        <Field label="Repeat new password" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.confirmPassword)}
            {...form.register('confirmPassword')}
          />
        </Field>
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Save password'}
          </Button>
          {forced ? (
            <Button
              variant="ghost"
              onClick={() => {
                void logout().then(() => navigate('/login', { replace: true }));
              }}
            >
              Log out
            </Button>
          ) : (
            <Link to="/" className={buttonVariants({ variant: 'ghost' })}>
              Cancel
            </Link>
          )}
        </div>
      </form>
    </AuthCard>
  );
}
