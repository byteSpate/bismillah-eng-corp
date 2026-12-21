import { useState } from 'react';
import { signedMoneySchema, type RunLineView } from '@shared/schemas/payroll';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Textarea,
  toast,
} from '@ui';
import { ApiError } from '../../../lib/http';
import { showError } from '../../../lib/errors';
import { useAdjustLine } from '../queries';

/** A ± adjustment on one line of a draft, with a note (app-flow.md §6.5 step 3). */
export function AdjustDialog({
  runId,
  line,
  onClose,
}: {
  runId: string;
  line: RunLineView;
  onClose: () => void;
}) {
  const adjust = useAdjustLine();
  const [amount, setAmount] = useState(line.adjustment === '0.00' ? '' : line.adjustment);
  const [note, setNote] = useState(line.adjustmentNote ?? '');
  const [errors, setErrors] = useState<{ adjustment?: string; adjustmentNote?: string }>({});
  const submit = () => {
    const value = amount.trim() === '' ? '0' : amount.trim();
    const parsed = signedMoneySchema.safeParse(value);
    if (!parsed.success) {
      setErrors({ adjustment: parsed.error.issues[0]?.message ?? 'Enter an amount' });
      return;
    }
    if (parsed.data !== 0 && note.trim().length < 3) {
      setErrors({ adjustmentNote: 'Say why (at least 3 characters)' });
      return;
    }
    setErrors({});
    adjust.mutate(
      { id: runId, employeeId: line.employee.id, adjustment: value, note: note.trim() },
      {
        onSuccess: () => {
          toast.success(`${line.employee.name} adjusted`);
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
      <DialogContent className="max-w-md">
        <DialogTitle>Adjust {line.employee.name}</DialogTitle>
        <DialogDescription>
          A plus or minus amount on this month&apos;s pay, e.g. overtime or an advance taken back.
        </DialogDescription>
        <Field
          label="Adjustment"
          htmlFor="adj-amount"
          error={errors.adjustment}
          hint="Use a minus sign to take money off, e.g. -500"
        >
          <Input
            id="adj-amount"
            inputMode="decimal"
            className="text-right tabular-nums"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Note" htmlFor="adj-note" error={errors.adjustmentNote}>
          <Textarea id="adj-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={adjust.isPending} onClick={submit}>
            {adjust.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
