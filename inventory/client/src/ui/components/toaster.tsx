import { Toaster as Sonner } from 'sonner';

/** Errors show as a toast; field errors show under the field (design-system.md §7). */
export function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="top-right"
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-full items-start gap-2 rounded-lg border border-border bg-popover p-4 text-sm text-foreground shadow-lg',
          title: 'font-semibold',
          description: 'text-muted-foreground',
          error: 'text-danger',
          success: 'text-success',
          warning: 'text-warning',
          info: 'text-info',
        },
      }}
    />
  );
}

export { toast } from 'sonner';
