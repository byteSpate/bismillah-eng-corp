import { createPortal } from 'react-dom';
import { Toaster as Sonner } from 'sonner';

/** From the top of the screen, so one or two lines fit in the top bar (56 px) and its bottom padding. */
const OFFSET = { top: 8 };

/**
 * Errors show as a toast; field errors show under the field (design-system.md §7).
 * Toasts sit over the middle of the sticky top bar, the one strip with no page, POS or dialog buttons.
 * On a phone they span the bar's menu and bell, so taps go through them.
 * Mounted on `body` like the dialogs: inside `#root` (its own stacking layer) a dialog would hide them.
 */
export function Toaster() {
  return createPortal(
    <Sonner
      theme="dark"
      position="top-center"
      offset={OFFSET}
      mobileOffset={OFFSET}
      gap={8}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-full items-start gap-2 rounded-lg border border-border bg-popover px-4 py-2 text-sm text-foreground shadow-lg max-sm:pointer-events-none',
          title: 'font-semibold',
          description: 'text-muted-foreground',
          error: 'text-danger',
          success: 'text-success',
          warning: 'text-warning',
          info: 'text-info',
        },
      }}
    />,
    document.body,
  );
}

export { toast } from 'sonner';
