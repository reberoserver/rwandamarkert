'use strict';
import('./server.mjs').catch((err) => {
  console.error('[Passenger] Failed to launch Rwanda MarketHub production server:', err);
  process.exit(1);
});
