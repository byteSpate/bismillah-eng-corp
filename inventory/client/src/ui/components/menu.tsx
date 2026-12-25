import { Menu } from '@base-ui/react/menu';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { popupClass } from './popup';

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;

export function DropdownMenuContent({
  children,
  align = 'end',
  className,
}: {
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  return (
    <Menu.Portal>
      <Menu.Positioner sideOffset={4} align={align} className="z-50 outline-none">
        <Menu.Popup className={cn(popupClass, 'min-w-44 p-1', className)}>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  );
}

export function DropdownMenuItem({
  children,
  onClick,
  destructive,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <Menu.Item
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-9 cursor-default items-center gap-2 rounded-sm px-2 text-sm outline-none select-none data-disabled:opacity-50 data-highlighted:bg-muted',
        destructive && 'text-danger',
      )}
    >
      {children}
    </Menu.Item>
  );
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2 py-2 text-xs text-muted-foreground">{children}</div>;
}

export function DropdownMenuSeparator() {
  return <Menu.Separator className="my-1 h-px bg-border" />;
}

export const Popover = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;
/** `label` names the popover for screen readers. */
export function PopoverContent({
  children,
  label,
  align = 'center',
  className,
}: {
  children: ReactNode;
  label: string;
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner sideOffset={4} align={align} className="z-50 outline-none">
        <BasePopover.Popup aria-label={label} className={cn(popupClass, 'w-72 p-4', className)}>
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

export const TooltipProvider = BaseTooltip.Provider;
/** Text-only hint on hover/focus. The trigger must already have an accessible name. */
export function Tooltip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={6} className="z-50">
          <BaseTooltip.Popup className={cn(popupClass, 'px-2 py-1 text-xs')}>{label}</BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
