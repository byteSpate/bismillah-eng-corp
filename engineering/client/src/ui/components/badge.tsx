import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

/** A mark in the status color before its word. Neutral says a kind, not a state, so it has no mark. */
const mark = 'before:size-2 before:shrink-0 before:rounded-full before:bg-current';

export const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1.5 text-sm font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'text-muted-foreground',
        success: ['text-success', mark],
        warning: ['text-warning', mark],
        danger: ['text-danger', mark],
        info: ['text-info', mark],
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

export function Badge({ className, tone, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
