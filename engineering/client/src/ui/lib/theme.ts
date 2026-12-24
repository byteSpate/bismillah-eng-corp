import { useSyncExternalStore } from 'react';

/**
 * Light or dark, kept per browser. `public/theme.js` sets it before the first paint; this reads
 * and changes it. The colors themselves are in tokens.css, keyed on `<html data-theme>`.
 */
export type Theme = 'light' | 'dark';
const KEY = 'bec-theme';
const listeners = new Set<() => void>();

const current = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

export function setTheme(theme: Theme): void {
  const paint = () => {
    document.documentElement.dataset.theme = theme;
    listeners.forEach((l) => l());
  };
  // The new theme opens over the old one (index.css) where the browser can do it, else it just changes.
  if ('startViewTransition' in document && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(paint);
  } else {
    paint();
  }
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage is blocked: the choice lasts until the page is reloaded.
  }
}

export function useTheme(): Theme {
  return useSyncExternalStore((onChange) => {
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  }, current);
}
