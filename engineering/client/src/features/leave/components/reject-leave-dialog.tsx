import { useState } from 'react';
import type { LeaveRequestView } from '@shared/schemas/leave';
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
import { spanText } from '../format';
import { useDecideLeave } from '../queries';

/** Reject with a reason (app-flow.md §6.4); the employee sees it. */
export function RejectLeaveDialog({ request, onClose }: { request: LeaveRequestView; onClose: () => void }) {
  const decide = useDecideLeave();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = () => {
    if (note.trim().length < 3) {
      setError('Say why (at least 3 characters)');
      return;
    }
    decide.mutate(
      { id: request.id, action: 'reject', note: note.trim() },
      {
        onSuccess: () => {
          toast.success('Leave rejected');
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
          Reject {request.employee.name}&apos;s {request.leaveType.name} leave?
        </DialogTitle>
        <DialogDescription>
          {spanText(request)}. {request.employee.name} sees your reason.
        </DialogDescription>
        <Field label="Reason" htmlFor="leave-reject-note" error={error}>
          <Textarea
            id="leave-reject-note"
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
          <Button variant="destructive" disabled={decide.isPending} onClick={submit}>
            {decide.isPending ? 'Rejecting…' : 'Reject'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
