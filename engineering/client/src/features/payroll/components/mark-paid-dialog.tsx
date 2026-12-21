import { useState } from 'react';
import { todayBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import { SALARY_METHODS, type RunView, type SalaryMethod } from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Money,
  Select,
  toast,
} from '@ui';
import { ApiError } from '../../../lib/http';
import { showError } from '../../../lib/errors';
import { monthText } from '../../attendance/format';
import { useMarkPaid } from '../queries';

const METHOD_OPTIONS = SALARY_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));

/** Mark paid (app-flow.md §6.5 step 5): posts one Salary expense for the month's net pay. */
export function MarkPaidDialog({ run, onClose }: { run: RunView; onClose: () => void }) {
  const markPaid = useMarkPaid();
  const [date, setDate] = useState(todayBizDate());
  const [method, setMethod] = useState<SalaryMethod>('BANK');
  const [error, setError] = useState<string | undefined>();
  const submit = () =>
    markPaid.mutate(
      { id: run.id, input: { date, method } },
      {
        onSuccess: (r) => {
          toast.success(`${monthText(r.month)} marked paid${r.expenseNo ? ` (${r.expenseNo})` : ''}`);
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError) setError(err.details.find((d) => d.path === 'date')?.message);
          showError(err);
        },
      },
    );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>Mark {monthText(run.month)} paid?</DialogTitle>
        <DialogDescription>
          A Salary expense of <Money paisa={toPaisa(run.totalNet.replace('-', ''))} /> is posted. This
          can&apos;t be undone here.
        </DialogDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid on" htmlFor="paid-date" error={error}>
            <DatePicker id="paid-date" value={date} max={todayBizDate()} onValueChange={setDate} />
          </Field>
          <Field label="Paid by" htmlFor="paid-method">
            <Select id="paid-method" value={method} options={METHOD_OPTIONS} onValueChange={setMethod} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={markPaid.isPending || !date} onClick={submit}>
            {markPaid.isPending ? 'Saving…' : 'Mark paid'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
