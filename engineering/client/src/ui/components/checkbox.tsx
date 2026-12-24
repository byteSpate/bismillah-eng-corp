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
        'flex size-5 shrink-0 items-center justify-center rounded-sm border border-input bg-field transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:opacity-50 motion-reduce:transition-none',
        className,
      )}
    >
      <BaseCheckbox.Indicator>
        <RiCheckLine size={16} />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
