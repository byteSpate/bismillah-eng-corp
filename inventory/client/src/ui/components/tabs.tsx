import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export const Tabs = BaseTabs.Root;

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <BaseTabs.List className={cn('relative flex items-center gap-6 border-b border-border', className)}>
      {children}
      <BaseTabs.Indicator className="absolute bottom-0 left-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left) bg-primary transition duration-200 ease-out motion-reduce:transition-none" />
    </BaseTabs.List>
  );
}
export function TabsTab({ value, children }: { value: string; children: ReactNode }) {
  return (
    <BaseTabs.Tab
      value={value}
      className="inline-flex h-10 items-center text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:font-semibold data-active:text-foreground motion-reduce:transition-none"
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
