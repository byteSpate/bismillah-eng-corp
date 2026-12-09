import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { RiCheckLine } from '@remixicon/react';
import { cn } from '../lib/cn';

export function Checkbox({
  checked,
  onCheckedChange,
  className,
  id,
  disabled,
  'aria-label': ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  return (
    <BaseCheckbox.Root
      id={id}
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onCheckedChange={(value) => {
        onCheckedChange(value);
      }}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-sm border border-input bg-muted/50 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:opacity-50 motion-reduce:transition-none',
        className,
      )}
    >
      <BaseCheckbox.Indicator>
        <RiCheckLine size={14} />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
