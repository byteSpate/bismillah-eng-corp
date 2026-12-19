import { useState } from 'react';
import { formatBizDate } from '@shared/dates';
import type { AttendanceView } from '@shared/schemas/attendance';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Textarea,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useReject } from '../queries';

/** Reject with a note (app-flow.md §6.1). The day counts as Absent and the employee is told. */
export function RejectDialog({ day, onClose }: { day: AttendanceView; onClose: () => void }) {
  const reject = useReject();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = () => {
    if (note.trim().length < 3) {
      setError('Say why (at least 3 characters)');
      return;
    }
    if (!day.id) return;
    reject.mutate(
      { id: day.id, note: note.trim() },
      {
        onSuccess: () => {
          toast.success('Check-in rejected');
          onClose();
        },
        onError: (err) => showError(err),
      },
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>
          Reject {day.employee.name}, {formatBizDate(day.date)}?
        </DialogTitle>
        <DialogDescription>The day counts as Absent. {day.employee.name} sees your note.</DialogDescription>
        <Field label="Note" htmlFor="reject-note" error={error}>
          <Textarea
            id="reject-note"
            rows={2}
            value={note}
            aria-invalid={Boolean(error)}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={reject.isPending} onClick={submit}>
            {reject.isPending ? 'Rejecting…' : 'Reject'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
