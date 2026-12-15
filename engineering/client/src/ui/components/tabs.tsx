import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export const Tabs = BaseTabs.Root;

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <BaseTabs.List className={cn('inline-flex h-9 items-center gap-1 rounded-md bg-muted/50 p-1', className)}>
      {children}
    </BaseTabs.List>
  );
}
export function TabsTab({ value, children }: { value: string; children: ReactNode }) {
  return (
    <BaseTabs.Tab
      value={value}
      className="inline-flex h-7 items-center rounded-sm px-3 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:bg-background data-active:text-foreground motion-reduce:transition-none"
    >
      {children}
    </BaseTabs.Tab>
  );
}
export function TabsPanel({ value, children, className }: { value: string; children: ReactNode; className?: string }) {
  return (
    <BaseTabs.Panel value={value} className={cn('pt-4 outline-none', className)}>
      {children}
    </BaseTabs.Panel>
  );
}
