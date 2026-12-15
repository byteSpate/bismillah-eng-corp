// shared/ has no package.json: lint it with the server's rules (its packages resolve from ../server).
// Run from inventory/server: pnpm lint
export { default } from '../server/eslint.config.js';
