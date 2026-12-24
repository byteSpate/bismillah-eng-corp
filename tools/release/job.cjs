/** Runs one job (architecture.md §6): node server/job.cjs <job> [argument] */
'use strict';
require('./boot.cjs');
import('./dist/cli.js').catch((err) => {
  console.error(err);
  process.exit(1);
});
