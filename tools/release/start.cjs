/** Startup file for the host. CommonJS, because cPanel's Passenger and LiteSpeed `require()` it. */
'use strict';
require('./boot.cjs');
import('./dist/server.js').catch((err) => {
  console.error(err);
  process.exit(1);
});
