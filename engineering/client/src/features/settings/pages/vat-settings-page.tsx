import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import type { VatSetting } from '@shared/schemas/settings';
import { fromRate } from '@shared/units';
import { Button, Field, Input, PageHeader, Select, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { FormSkeleton } from '../components/form-skeleton';
import { useSaveSetting, useSetting } from '../queries';
import { ratesText, toVatFormInput, vatFormSchema, type VatFormInput } from '../vat-form';

const FIELDS = ['allowedRates', 'defaultRate'] as const;

export function VatSettingsPage() {
  const query = useSetting('vat');
  const save = useSaveSetting('vat');
  const form = useForm<VatFormInput, unknown, VatSetting>({ resolver: zodResolver(vatFormSchema) });
  const { errors, isSubmitting, isDirty } = form.formState;
  const allowedText = useWatch({ control: form.control, name: 'allowedRates' });
  const parsed = ratesText.safeParse(allowedText);
  const defaultOptions = (parsed.success ? parsed.data : []).map((rate) => ({
    value: fromRate(rate),
    label: `${fromRate(rate)}%`,
  }));

  useEffect(() => {
    if (query.data) form.reset(toVatFormInput(query.data));
  }, [query.data, form]);

  const onSubmit = form.handleSubmit(async (value) => {
    try {
      form.reset(toVatFormInput(await save.mutateAsync(value)));
      toast.success('Settings saved');
    } catch (err) {
      showError(err, { setError: form.setError, fields: FIELDS });
    }
  });

  return (
    <>
      <PageHeader title="VAT" description="Rates a sale or purchase may use, and the one picked by default." />
      {query.isPending ? (
        <FormSkeleton rows={2} />
      ) : (
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex max-w-xl flex-col gap-4 panel py-4">
          <Field
            label="Allowed rates (%)"
            htmlFor="vat-allowed"
            error={errors.allowedRates?.message}
            hint="Separate with commas, e.g. 0, 5, 7.5, 10, 15"
          >
            <Input id="vat-allowed" aria-invalid={Boolean(errors.allowedRates)} {...form.register('allowedRates')} />
          </Field>
          <Field label="Default rate" htmlFor="vat-default" error={errors.defaultRate?.message}>
            <Controller
              control={form.control}
              name="defaultRate"
              render={({ field }) => (
                <Select
                  id="vat-default"
                  aria-label="Default rate"
                  className="w-40"
                  value={defaultOptions.some((o) => o.value === field.value) ? field.value : null}
                  options={defaultOptions}
                  invalid={Boolean(errors.defaultRate)}
                  onValueChange={field.onChange}
                />
              )}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={isSubmitting || !isDirty}>
              {isSubmitting ? 'Saving…' : 'Save VAT'}
            </Button>
            <Button variant="outline" disabled={!isDirty || isSubmitting} onClick={() => form.reset()}>
              Discard changes
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
