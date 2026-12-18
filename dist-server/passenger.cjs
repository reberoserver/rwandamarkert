'use strict';
process.env.RMH_PASSENGER_ENTRY = '1';
import('./server.mjs').catch((err) => {
  console.error('[Passenger] Failed to launch Rwanda MarketHub production server:', err);
  process.exit(1);
});
