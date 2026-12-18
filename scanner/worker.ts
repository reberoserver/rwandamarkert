/**
 * Rwanda MarketHub — Standalone Scanning Worker CLI & Queue Daemon
 *
 * One-shot cron execution:
 *   npm run worker
 *   node dist-server/worker.mjs
 *
 * Continuous background daemon with concurrency + scheduler polling:
 *   node dist-server/worker.mjs --daemon
 */
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool } from '../server/db/pool.ts';
import { hydrateSweepStoreFromPostgres } from '../server/imports/catalog-source.ts';
import { getInternationalImportsStore } from '../server/imports/store.ts';
import {
  acquirePersistentWorkerLock,
  recoverStaleRunsAndRetryFailedJobs,
  releasePersistentWorkerLock,
  runAutonomousDiscoveryCycle,
  runSweepMonitoringCycle,
} from '../server/imports/sweep-service.ts';
import { processScanJob } from '../server/scanner.ts';
import { getRepository } from '../server/storage.ts';

let shuttingDown = false;
let activeWorkerLockOwner: string | null = null;

async function enqueueOverdueScheduledConnectors(): Promise<number> {
  const repo = getRepository();
  const boot = await repo.getBootstrapData();
  if (!boot.settings.schedulerEnabled) {
    return 0;
  }

  const connectors = await repo.listConnectors();
  const dueJobs = await repo.listDueScanJobs();
  const activeConnectorIds = new Set(dueJobs.map((j) => j.connectorId));
  const now = Date.now();
  const timeoutMs = Number(process.env.WORKER_JOB_TIMEOUT_MS || 20_000);
  let queued = 0;

  for (const connector of connectors) {
    if (!connector.isEnabled || activeConnectorIds.has(connector.id)) continue;
    const intervalMs = Math.max(15, connector.scanIntervalMinutes) * 60_000;
    const lastMs = connector.lastScanAt ? Date.parse(connector.lastScanAt) : 0;
    if (!lastMs || now - lastMs >= intervalMs) {
      await repo.createScanJob({
        connectorId: connector.id,
        connectorName: connector.name,
        triggerSource: 'scheduler',
        maxAttempts: connector.autoRetry ? 3 : 1,
        timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 20_000,
      });
      queued += 1;
    }
  }
  return queued;
}

export async function runWorkerCycle(options: {
  includeEnabledEvenIfRecent?: boolean;
  workerId?: string;
} = {}): Promise<number> {
  const repo = getRepository();
  const concurrency = Math.max(1, Math.min(8, Number(process.env.WORKER_CONCURRENCY || 2)));

  if (options.includeEnabledEvenIfRecent) {
    const connectors = await repo.listConnectors();
    const existingDue = await repo.listDueScanJobs();
    const queuedSet = new Set(existingDue.map((j) => j.connectorId));
    const timeoutMs = Number(process.env.WORKER_JOB_TIMEOUT_MS || 20_000);
    for (const connector of connectors) {
      if (connector.isEnabled && !queuedSet.has(connector.id)) {
        await repo.createScanJob({
          connectorId: connector.id,
          connectorName: connector.name,
          triggerSource: 'cli',
          maxAttempts: connector.autoRetry ? 3 : 1,
          timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 20_000,
        });
      }
    }
  } else {
    const scheduled = await enqueueOverdueScheduledConnectors();
    if (scheduled > 0) {
      console.log(`[Worker] Scheduled ${scheduled} overdue marketplace connector job(s).`);
    }
  }

  const dueJobs = await repo.listDueScanJobs();
  let processed = 0;

  if (dueJobs.length > 0) {
    console.log(`[Worker] Processing ${dueJobs.length} queued job(s) with concurrency=${concurrency} (storage=${repo.mode}).`);
    let index = 0;

    async function workerLoop() {
      while (!shuttingDown && index < dueJobs.length) {
        const current = dueJobs[index++];
        if (!current) break;
        const result = await processScanJob(current.id);
        processed += 1;
        console.log(
          `[Worker] Job ${result.id} (${result.connectorName}) attempt ${result.attemptCount}/${result.maxAttempts} -> status="${result.status}" ` +
            `(new=${result.productsDiscovered}, updated=${result.productsUpdated}, priceChanges=${result.priceChangesDetected}, stockChanges=${result.stockChangesDetected}, duplicatesSkipped=${result.duplicatesSkipped}).`,
        );
      }
    }

    const poolWorkers = Array.from({ length: Math.min(concurrency, dueJobs.length) }, () => workerLoop());
    await Promise.all(poolWorkers);
  }

  // Autonomous AliExpress Discovery Cycle (when running/due) + Sweep Monitoring Cycle
  const workerOwnerId = options.workerId || `worker-${os.hostname()}-${process.pid}`;
  try {
    const boot = await repo.getBootstrapData();
    const importsStore = getInternationalImportsStore();
    await hydrateSweepStoreFromPostgres(importsStore);

    const lockRes = await acquirePersistentWorkerLock({
      store: importsStore,
      ownerId: workerOwnerId,
      ttlMs: 300_000,
    });

    if (!lockRes.acquired) {
      console.log(
        `[Worker] Skipping autonomous discovery/monitoring cycle: lock held by "${lockRes.lock.workerId}" until ${lockRes.lock.expiresAt}.`,
      );
      return processed;
    }

    activeWorkerLockOwner = workerOwnerId;
    try {
      const recovery = await recoverStaleRunsAndRetryFailedJobs({
        store: importsStore,
        currencies: boot.currencies,
        workerId: workerOwnerId,
      });
      if (recovery.staleRecovered > 0 || recovery.retriedRun) {
        console.log(
          `[Worker] Recovery pass: staleRecovered=${recovery.staleRecovered}, retriedRun=${recovery.retriedRun?.id ?? 'none'}.`,
        );
      }

      const sweepConfig = importsStore.getSweepConfig();
      const nextDiscoveryMs = sweepConfig.nextDiscoveryAt ? Date.parse(sweepConfig.nextDiscoveryAt) : 0;
      const isDue = !nextDiscoveryMs || Date.now() >= nextDiscoveryMs;

      if (
        (sweepConfig.engineStatus === 'RUNNING' && isDue) ||
        (Boolean(options.includeEnabledEvenIfRecent) && sweepConfig.engineStatus !== 'PAUSED')
      ) {
        const discoverySummary = await runAutonomousDiscoveryCycle({
          store: importsStore,
          currencies: boot.currencies,
          workerId: workerOwnerId,
          triggerSource: 'worker',
          force: Boolean(options.includeEnabledEvenIfRecent),
          onAdminNotification: async (alert) => {
            await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
          },
        });
        console.log(
          `[Worker] Autonomous discovery -> status="${discoverySummary.status}" ` +
            `(discovered=${discoverySummary.discoveredCount}, freeRW=${discoverySummary.freeRwandaCount}, published=${discoverySummary.publishedCount}, exceptions=${discoverySummary.exceptionCount}, rejectedShipping=${discoverySummary.rejectedShippingCount}).`,
        );
      }

      const sweepSummary = await runSweepMonitoringCycle({
        store: importsStore,
        currencies: boot.currencies,
        force: Boolean(options.includeEnabledEvenIfRecent),
        onAdminNotification: async (alert) => {
          await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
        },
      });
      if (sweepSummary.checkedCount > 0) {
        console.log(
          `[Worker] Product Sweep monitor checked ${sweepSummary.checkedCount} item(s) ` +
            `(priceUpdates=${sweepSummary.priceUpdates}, shippingWithdrawals=${sweepSummary.shippingWithdrawals}, unavailable=${sweepSummary.unavailableCount}).`,
        );
      }
    } finally {
      await releasePersistentWorkerLock({
        store: importsStore,
        ownerId: workerOwnerId,
      }).catch(() => undefined);
      if (activeWorkerLockOwner === workerOwnerId) {
        activeWorkerLockOwner = null;
      }
    }
  } catch (err) {
    console.warn('[Worker] Autonomous Product Sweep cycle failed:', err instanceof Error ? err.message : err);
  }

  return processed;
}

async function main() {
  const isDaemon = process.argv.includes('--daemon') || process.argv.includes('--loop');
  const pollIntervalMs = Math.max(5_000, Number(process.env.WORKER_POLL_INTERVAL_MS || 30_000));

  const handleSignal = async (signal: string) => {
    console.log(`[Worker] Received ${signal}; draining current jobs cleanly...`);
    shuttingDown = true;
    if (activeWorkerLockOwner) {
      await releasePersistentWorkerLock({
        store: getInternationalImportsStore(),
        ownerId: activeWorkerLockOwner,
      }).catch(() => undefined);
      activeWorkerLockOwner = null;
    }
    await closePool();
    process.exit(0);
  };
  process.on('SIGINT', () => void handleSignal('SIGINT'));
  process.on('SIGTERM', () => void handleSignal('SIGTERM'));

  if (!isDaemon) {
    await runWorkerCycle({ includeEnabledEvenIfRecent: true });
    await closePool();
    return;
  }

  console.log(`[Worker] Daemon started (poll=${pollIntervalMs}ms, concurrency=${process.env.WORKER_CONCURRENCY || 2}).`);
  while (!shuttingDown) {
    try {
      await runWorkerCycle({ includeEnabledEvenIfRecent: false });
    } catch (err) {
      console.error('[Worker] Cycle error:', err);
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
}

function isDirectCliRun(): boolean {
  if (process.env.RMH_BUNDLE_ENTRY && process.env.RMH_BUNDLE_ENTRY !== 'worker') {
    return false;
  }
  const entryPath = process.argv[1];
  if (!entryPath) return false;
  try {
    return fs.realpathSync(path.resolve(entryPath)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entryPath) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectCliRun()) {
  main().catch(async (err) => {
    console.error('[Worker] Fatal scan error:', err);
    await closePool().catch(() => undefined);
    process.exit(1);
  });
}
