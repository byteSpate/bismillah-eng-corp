// Sets the saved theme before the first paint, so a dark page never flashes white. A file and not
// an inline script, so it also runs where the web server forbids inline scripts. See src/ui/lib/theme.ts.
try {
  document.documentElement.dataset.theme = localStorage.getItem('bec-theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}
