/**
 * Rwanda MarketHub — Standalone Scanning Worker CLI
 * Run independently of the web application via: npx tsx scanner/worker.ts
 */
import 'dotenv/config';
import { getDb } from '../server/storage.ts';
import { runConnectorScan } from '../server/scanner.ts';

async function main() {
  const db = getDb();
  const enabledConnectors = db.connectors.filter((c) => c.isEnabled);

  console.log(`[Worker] Found ${enabledConnectors.length} enabled marketplace connectors.`);
  for (const connector of enabledConnectors) {
    console.log(`[Worker] Running connector "${connector.name}" (${connector.accessMode})...`);
    const job = await runConnectorScan(connector.id);
    console.log(
      `[Worker] Job ${job.id} finished with status="${job.status}" ` +
        `(discovered=${job.productsDiscovered}, updated=${job.productsUpdated}, priceChanges=${job.priceChangesDetected}).`,
    );
  }
}

main().catch((err) => {
  console.error('[Worker] Fatal scan error:', err);
  process.exit(1);
});
