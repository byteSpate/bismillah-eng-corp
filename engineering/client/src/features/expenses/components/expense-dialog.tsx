import { useState } from 'react';
import { todayBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import { EXPENSE_METHODS, expenseInputSchema, type ExpenseMethod } from '@shared/schemas/expenses';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  Textarea,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../../lib/request-key';
import { useCategories, useRecordExpense } from '../queries';

const METHOD_OPTIONS = EXPENSE_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
type Errors = Partial<Record<'date' | 'categoryId' | 'amount' | 'method' | 'note', string>>;

/** Expenses → New (app-flow.md §5.2a): category, amount, method. Salary comes from payroll, not here. */
export function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const categories = useCategories();
  const record = useRecordExpense();
  const [key] = useState(newRequestKey);
  const choices = (categories.data ?? []).filter((c) => c.isActive && !c.isSystem);
  const [date, setDate] = useState(todayBizDate());
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<ExpenseMethod>('CASH');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const submit = () => {
    const input = { date, categoryId, amount: amount.trim(), method, note: note.trim() || undefined };
    const parsed = expenseInputSchema.safeParse(input);
    if (!parsed.success || !categoryId) {
      const found: Errors = parsed.success
        ? {}
        : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
      setErrors({ ...found, ...(categoryId ? {} : { categoryId: 'Pick a category' }) });
      return;
    }
    setErrors({});
    record.mutate(
      { input, key },
      {
        onSuccess: (e) => {
          toast.success(`${e.expenseNo} saved`);
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError)
            setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
          showError(err);
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>New expense</DialogTitle>
        <DialogDescription>
          Office and job costs. Salary is posted by payroll when a month is marked paid.
        </DialogDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor="exp-date" error={errors.date}>
            <DatePicker id="exp-date" value={date} max={todayBizDate()} onValueChange={setDate} />
          </Field>
          <Field
            label="Category"
            htmlFor="exp-category"
            error={errors.categoryId}
            hint={choices.length ? undefined : 'Add a category first'}
          >
            <Select
              id="exp-category"
              value={categoryId || null}
              invalid={Boolean(errors.categoryId)}
              placeholder="Pick a category"
              options={choices.map((c) => ({ value: c.id, label: c.name }))}
              onValueChange={setCategoryId}
            />
          </Field>
          <Field label="Amount" htmlFor="exp-amount" error={errors.amount}>
            <Input
              id="exp-amount"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Paid by" htmlFor="exp-method" error={errors.method}>
            <Select id="exp-method" value={method} options={METHOD_OPTIONS} onValueChange={setMethod} />
          </Field>
        </div>
        <Field label="Note" htmlFor="exp-note" error={errors.note}>
          <Textarea id="exp-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={record.isPending} onClick={submit}>
            {record.isPending ? 'Saving…' : 'Save expense'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
