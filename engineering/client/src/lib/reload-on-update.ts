const KEY = 'bec:reloaded-at';
const PAUSE_MS = 60_000;

/**
 * After an upgrade, a tab opened before it still asks for the old version's scripts, which are gone.
 * Opening a page then fails (Vite's `vite:preloadError`); reload once to get the new version. If a
 * script is still missing right after that, the page's own error shows instead of a reload loop.
 */
export function reloadOnUpdate(): void {
  window.addEventListener('vite:preloadError', () => {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < PAUSE_MS) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    window.location.reload();
  });
}
