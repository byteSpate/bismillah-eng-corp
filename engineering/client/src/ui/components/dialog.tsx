import { AlertDialog as BaseAlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { RiCloseLine } from '@remixicon/react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

const backdropClass =
  'fixed inset-0 z-40 bg-overlay transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none';
const popupClass =
  'fixed top-1/2 left-1/2 z-50 flex max-h-dvh w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-popover p-6 text-foreground shadow-lg outline-none transition duration-200 data-starting-style:scale-97 data-starting-style:opacity-0 data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-150 motion-reduce:transition-none';

export const Dialog = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

export function DialogContent({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className={backdropClass} />
      <BaseDialog.Popup className={cn(popupClass, className)}>
        {children}
        <BaseDialog.Close
          aria-label="Close"
          className="absolute top-4 right-4 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
        >
          <RiCloseLine size={18} />
        </BaseDialog.Close>
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  );
}

export function DialogTitle({ children }: { children: ReactNode }) {
  return <BaseDialog.Title className="pr-8 text-base font-semibold">{children}</BaseDialog.Title>;
}
export function DialogDescription({ children }: { children: ReactNode }) {
  return <BaseDialog.Description className="text-sm text-muted-foreground">{children}</BaseDialog.Description>;
}
export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">{children}</div>;
}

export const AlertDialog = BaseAlertDialog.Root;
export const AlertDialogTrigger = BaseAlertDialog.Trigger;
export const AlertDialogClose = BaseAlertDialog.Close;

export function AlertDialogContent({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <BaseAlertDialog.Portal>
      <BaseAlertDialog.Backdrop className={backdropClass} />
      <BaseAlertDialog.Popup className={cn(popupClass, 'max-w-md', className)}>{children}</BaseAlertDialog.Popup>
    </BaseAlertDialog.Portal>
  );
}
export function AlertDialogTitle({ children }: { children: ReactNode }) {
  return <BaseAlertDialog.Title className="text-base font-semibold">{children}</BaseAlertDialog.Title>;
}
export function AlertDialogDescription({ children }: { children: ReactNode }) {
  return (
    <BaseAlertDialog.Description className="text-sm text-muted-foreground">{children}</BaseAlertDialog.Description>
  );
}
