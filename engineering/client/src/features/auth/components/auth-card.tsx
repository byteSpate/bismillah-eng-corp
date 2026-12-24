import type { ReactNode } from 'react';
import { Brand, Circuit } from '@ui';

/** The login and change-password pages (no shell): whose app this is on the left, the form on the right. */
export function AuthCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <header className="flex flex-col justify-between bg-sidebar px-4 py-3 text-sidebar-foreground lg:h-screen lg:w-1/2 lg:p-10">
        <Brand appName="Bismillah Engineering" />
        <Circuit className="hidden min-h-0 w-full max-w-lg flex-1 py-8 lg:block" />
        <div className="hidden px-2 lg:block">
          <img src="/logo.svg" alt="" className="mb-6 w-64 bg-sidebar-strong p-3" />
          <p className="max-w-sm text-3xl font-semibold text-balance text-sidebar-strong">Bismillah Engineering Corporation</p>
          <p className="pt-2 text-base">Jobs, purchasing, attendance and payroll.</p>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-6 py-10 lg:items-center">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-semibold">{title}</h1>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
