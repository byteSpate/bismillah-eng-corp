import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import {
  RiArrowDownSLine,
  RiLockPasswordLine,
  RiLogoutBoxRLine,
  RiMenuLine,
  type RemixiconComponentType,
} from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '../lib/cn';
import { Button } from './button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './menu';

export interface NavItem {
  to: string;
  label: string;
  icon: RemixiconComponentType;
  end?: boolean;
}
export interface NavSection {
  label?: string;
  items: readonly NavItem[];
}

/* ---------- Sidebar ---------- */

export function Sidebar({
  appName,
  nav,
  onNavigate,
}: {
  appName: string;
  nav: readonly NavSection[];
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 overflow-y-auto bg-card p-4">
      <div className="px-2 py-1 text-base font-semibold">{appName}</div>
      {nav.map((section, i) => (
        <div key={section.label ?? `section-${i}`} className="flex flex-col gap-1">
          {section.label ? <div className="px-2 pb-1 text-xs text-muted-foreground">{section.label}</div> : null}
          {section.items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex h-9 items-center gap-2 rounded-md px-2 text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                  isActive ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground',
                )
              }
            >
              <Icon size={18} aria-hidden />
              {label}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

/* ---------- AppShell ---------- */

/** Sidebar + top bar (title, notification bell, user menu) + content. Sidebar is a drawer below lg. */
export function AppShell({
  appName,
  nav,
  title,
  user,
  onLogout,
  onChangePassword,
  notifications,
  children,
}: {
  appName: string;
  nav: readonly NavSection[];
  title: string;
  user: { name: string; roleLabel: string };
  onLogout: () => void;
  onChangePassword: () => void;
  notifications?: ReactNode;
  children: ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border lg:block">
        <Sidebar appName={appName} nav={nav} />
      </aside>

      <BaseDialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <BaseDialog.Portal>
          <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-background/80 transition-opacity duration-150 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none lg:hidden" />
          <BaseDialog.Popup className="fixed inset-y-0 left-0 z-50 w-64 max-w-full border-r border-border shadow-lg transition-transform duration-200 outline-none data-starting-style:-translate-x-full data-ending-style:-translate-x-full motion-reduce:transition-none lg:hidden">
            <BaseDialog.Title className="sr-only">Menu</BaseDialog.Title>
            <Sidebar appName={appName} nav={nav} onNavigate={() => setDrawerOpen(false)} />
          </BaseDialog.Popup>
        </BaseDialog.Portal>
      </BaseDialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background px-4 lg:px-6">
          <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden" onClick={() => setDrawerOpen(true)}>
            <RiMenuLine size={18} />
          </Button>
          <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{title}</div>
          {notifications}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" className="gap-2 px-2">
                  <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                    {initials(user.name)}
                  </span>
                  <span className="hidden max-w-40 truncate sm:inline">{user.name}</span>
                  <RiArrowDownSLine size={16} className="text-muted-foreground" />
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuLabel>
                <span className="block truncate text-sm text-foreground">{user.name}</span>
                {user.roleLabel}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onChangePassword}>
                <RiLockPasswordLine size={16} />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onLogout}>
                <RiLogoutBoxRLine size={16} />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return (first + last).toUpperCase() || '?';
}
