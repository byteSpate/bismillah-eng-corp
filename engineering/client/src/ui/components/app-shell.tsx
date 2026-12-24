import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import {
  RiArrowDownSLine,
  RiLockPasswordLine,
  RiLogoutBoxRLine,
  RiMenuLine,
  RiMoonLine,
  RiSunLine,
  type RemixiconComponentType,
} from '@remixicon/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { cn } from '../lib/cn';
import { setTheme, useTheme } from '../lib/theme';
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

/* ---------- Brand ---------- */

/** The mark and the app's name. A "B" stands in until the client sends a logo. */
export function Brand({ appName }: { appName: string }) {
  return (
    <div className="flex items-center gap-2.5 px-2 py-1 text-sm font-semibold whitespace-nowrap text-sidebar-strong">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center bg-primary text-primary-foreground">
        B
      </span>
      {appName}
    </div>
  );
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
  const navRef = useRef<HTMLElement>(null);
  // A long menu scrolls: open it where the current page is.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <nav aria-label="Main" ref={navRef} className="flex h-full flex-col gap-4 overflow-y-auto bg-sidebar pt-3 pb-6 text-sidebar-foreground">
      <div className="px-3">
        <Brand appName={appName} />
      </div>
      {nav.map((section, i) => (
        <div key={section.label ?? `section-${i}`} className="flex flex-col">
          {section.label ? <div className="px-5 pb-1 text-xs text-sidebar-muted">{section.label}</div> : null}
          {section.items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex h-8 shrink-0 items-center gap-2.5 px-5 text-sm outline-none hover:bg-sidebar-active hover:text-sidebar-strong focus-visible:ring-2 focus-visible:ring-sidebar-strong focus-visible:ring-inset',
                  isActive && 'bg-sidebar-current font-semibold text-sidebar-strong hover:bg-sidebar-current',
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
  const dark = useTheme() === 'dark';
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 lg:block">
        <Sidebar appName={appName} nav={nav} />
      </aside>

      <BaseDialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <BaseDialog.Portal>
          <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-overlay transition-opacity duration-150 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none lg:hidden" />
          <BaseDialog.Popup className="fixed inset-y-0 left-0 z-50 w-64 max-w-full shadow-lg transition-transform duration-200 outline-none data-starting-style:-translate-x-full data-ending-style:-translate-x-full motion-reduce:transition-none lg:hidden">
            <BaseDialog.Title className="sr-only">Menu</BaseDialog.Title>
            <Sidebar appName={appName} nav={nav} onNavigate={() => setDrawerOpen(false)} />
          </BaseDialog.Popup>
        </BaseDialog.Portal>
      </BaseDialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-card px-4 lg:px-8">
          <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden" onClick={() => setDrawerOpen(true)}>
            <RiMenuLine size={18} />
          </Button>
          <Crumbs nav={nav} title={title} />
          {notifications}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" className="gap-2 px-2">
                  <span className="flex size-7 items-center justify-center rounded-sm bg-foreground text-xs font-semibold text-background">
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
              <DropdownMenuItem onClick={() => setTheme(dark ? 'light' : 'dark')}>
                {dark ? <RiSunLine size={16} /> : <RiMoonLine size={16} />}
                {dark ? 'Light theme' : 'Dark theme'}
              </DropdownMenuItem>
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
        <main className="flex-1 p-4 lg:px-8 lg:py-6">{children}</main>
      </div>
    </div>
  );
}

/** Where you are: the menu's section, the area, then the page when it is not the area itself. */
function Crumbs({ nav, title }: { nav: readonly NavSection[]; title: string }) {
  const { pathname } = useLocation();
  const [here] = nav
    .flatMap((section) => section.items.map((item) => ({ section: section.label, item })))
    .filter(({ item }) => pathname === item.to || pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.item.to.length - a.item.to.length);
  const area = here && here.item.to !== pathname ? here.item.label : undefined;
  const trail = [here?.section, area === title ? undefined : area].filter((v) => v !== undefined);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
      {trail.map((part) => (
        <span key={part} className="hidden items-center gap-2 sm:flex">
          {part}
          <span aria-hidden className="text-input">
            /
          </span>
        </span>
      ))}
      <span className="truncate font-medium text-foreground">{title}</span>
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return (first + last).toUpperCase() || '?';
}
