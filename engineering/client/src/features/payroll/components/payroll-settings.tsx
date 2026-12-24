import { useState } from 'react';
import type { PayrollSetting } from '@shared/schemas/settings';
import { Button, Field, Select, Skeleton, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { useSaveSetting, useSetting } from '../../settings/queries';

const OPTIONS = [
  { value: 'PER_DAY_OF_GROSS', label: 'Deduct a day’s gross per absent or unpaid-leave day' },
  { value: 'NONE', label: 'No deduction' },
] as const;

function Form({ initial }: { initial: PayrollSetting }) {
  const save = useSaveSetting('payroll');
  const [value, setValue] = useState(initial.absenceDeduction);
  return (
    <div className="flex max-w-xl flex-col gap-4 panel py-4">
      <Field
        label="Absence"
        htmlFor="pay-absence"
        hint="Applies to months opened or regenerated after the change."
      >
        <Select id="pay-absence" value={value} options={OPTIONS} onValueChange={setValue} />
      </Field>
      <div>
        <Button
          disabled={save.isPending || value === initial.absenceDeduction}
          onClick={() =>
            save.mutate(
              { absenceDeduction: value },
              { onSuccess: () => toast.success('Settings saved'), onError: (err) => showError(err) },
            )
          }
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

/** Payroll → Settings: the absence deduction rule (trd.md §5.3). */
export function PayrollSettings() {
  const setting = useSetting('payroll');
  return setting.data ? (
    <Form key={setting.data.absenceDeduction} initial={setting.data} />
  ) : (
    <Skeleton className="h-24 w-full" />
  );
}
