import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { companySettingSchema, type CompanySetting } from '@shared/schemas/settings';
import { Button, Field, Input, PageHeader, Textarea, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { FormSkeleton } from '../components/form-skeleton';
import { LogoField } from '../components/logo-field';
import { useSaveSetting, useSetting } from '../queries';

const FIELDS = ['name', 'address', 'phone', 'email', 'binNo'] as const;
type CompanyInput = z.input<typeof companySettingSchema>;

export function CompanySettingsPage() {
  const query = useSetting('company');
  const save = useSaveSetting('company');
  const form = useForm<CompanyInput, unknown, CompanySetting>({ resolver: zodResolver(companySettingSchema) });
  const { errors, isSubmitting, isDirty } = form.formState;

  useEffect(() => {
    // A new logo refreshes the setting too: keep what is typed but not saved yet.
    if (query.data) form.reset(query.data, { keepDirtyValues: true });
  }, [query.data, form]);

  const onSubmit = form.handleSubmit(async (value) => {
    try {
      form.reset(await save.mutateAsync(value));
      toast.success('Settings saved');
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <>
      <PageHeader title="Company" description="Printed on every invoice, receipt and report." />
      {query.isPending ? (
        <FormSkeleton />
      ) : (
        <div className="flex max-w-xl flex-col gap-6 panel py-4">
        <LogoField fileId={query.data?.logoFile ?? null} />
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <Field label="Company name" htmlFor="company-name" error={errors.name?.message}>
            <Input id="company-name" aria-invalid={Boolean(errors.name)} {...form.register('name')} />
          </Field>
          <Field label="Address" htmlFor="company-address" error={errors.address?.message}>
            <Textarea id="company-address" aria-invalid={Boolean(errors.address)} {...form.register('address')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="company-phone" error={errors.phone?.message}>
              <Input id="company-phone" inputMode="tel" {...form.register('phone')} />
            </Field>
            <Field label="Email" htmlFor="company-email" error={errors.email?.message}>
              <Input id="company-email" type="email" aria-invalid={Boolean(errors.email)} {...form.register('email')} />
            </Field>
          </div>
          <Field label="BIN" htmlFor="company-bin" error={errors.binNo?.message} hint="VAT registration number (BIN).">
            <Input id="company-bin" {...form.register('binNo')} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={isSubmitting || !isDirty}>
              {isSubmitting ? 'Saving…' : 'Save company'}
            </Button>
            <Button variant="outline" disabled={!isDirty || isSubmitting} onClick={() => form.reset()}>
              Discard changes
            </Button>
          </div>
        </form>
        </div>
      )}
    </>
  );
}
