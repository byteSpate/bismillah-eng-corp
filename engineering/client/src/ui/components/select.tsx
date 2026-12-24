import { Select as BaseSelect } from '@base-ui/react/select';
import { RiArrowDownSLine, RiCheckLine } from '@remixicon/react';
import { cn } from '../lib/cn';
import { fieldClass } from './input';
import { popupClass } from './popup';

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

/** A single-choice select. `value` null shows the placeholder. */
export function Select<V extends string>({
  value,
  onValueChange,
  options,
  placeholder = 'Choose…',
  id,
  disabled,
  invalid,
  className,
  'aria-label': ariaLabel,
}: {
  value: V | null;
  onValueChange: (value: V) => void;
  options: readonly SelectOption<V>[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <BaseSelect.Root
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const match = options.find((o) => o.value === next);
        if (match) onValueChange(match.value);
      }}
    >
      <BaseSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        className={cn(fieldClass, 'flex h-9 items-center justify-between gap-2 text-left', className)}
      >
        <span className={cn('truncate', !selected && 'text-muted-foreground')}>{selected?.label ?? placeholder}</span>
        <BaseSelect.Icon className="text-muted-foreground">
          <RiArrowDownSLine size={16} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} align="start" alignItemWithTrigger={false} className="z-50 outline-none">
          <BaseSelect.Popup className={cn(popupClass, 'max-h-80 min-w-(--anchor-width) overflow-y-auto p-1')}>
            {options.map((o) => (
              <BaseSelect.Item
                key={o.value}
                value={o.value}
                className="flex h-9 cursor-default items-center justify-between gap-4 rounded-sm px-2 text-sm outline-none select-none data-highlighted:bg-muted data-selected:font-semibold"
              >
                <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
                <BaseSelect.ItemIndicator className="text-primary">
                  <RiCheckLine size={16} />
                </BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
