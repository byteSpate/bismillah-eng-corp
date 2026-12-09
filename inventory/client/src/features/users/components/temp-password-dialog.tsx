import { RiFileCopyLine } from '@remixicon/react';
import type { UserWithTempPassword } from '@shared/schemas/users';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, toast } from '@ui';

/** Shows a new temporary password once (after create or reset). */
export function TempPasswordDialog({ issued, onClose }: { issued: UserWithTempPassword | null; onClose: () => void }) {
  return (
    <Dialog open={issued !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>Temporary password for {issued?.user.name}</DialogTitle>
        <DialogDescription>
          Give this to them now. It is shown only once; they must change it when they log in with {issued?.user.phone}.
        </DialogDescription>
        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/50 px-3 py-2">
          <span className="font-mono text-base tracking-wide">{issued?.temporaryPassword}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (!issued) return;
              navigator.clipboard
                .writeText(issued.temporaryPassword)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error("Couldn't copy. Select the text instead."));
            }}
          >
            <RiFileCopyLine size={18} />
            Copy
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
