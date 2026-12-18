import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, 'dist-server');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const entrypoints = [
  { name: 'server', input: path.resolve(rootDir, 'server.ts') },
  { name: 'worker', input: path.resolve(rootDir, 'scanner/worker.ts') },
  { name: 'migrate', input: path.resolve(rootDir, 'database/migrate.ts') },
  { name: 'seed', input: path.resolve(rootDir, 'database/seed.ts') },
  { name: 'migrate-json-to-pg', input: path.resolve(rootDir, 'database/migrate-json-to-pg.ts') },
];

for (const entry of entrypoints) {
  await esbuild.build({
    entryPoints: [entry.input],
    outfile: path.resolve(outDir, `${entry.name}.mjs`),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    packages: 'external',
    sourcemap: false,
    logLevel: 'silent',
    define: {
      'process.env.RMH_BUNDLE_ENTRY': JSON.stringify(entry.name),
    },
    banner: {
      js: '// Built cleanly by scripts/build-server.mjs for tsx-free Node.js production execution.',
    },
  });
}

// CommonJS entrypoint shim for cPanel Phusion Passenger Node.js Selector
const passengerShim = `'use strict';
process.env.RMH_PASSENGER_ENTRY = '1';
import('./server.mjs').catch((err) => {
  console.error('[Passenger] Failed to launch Rwanda MarketHub production server:', err);
  process.exit(1);
});
`;
fs.writeFileSync(path.resolve(outDir, 'passenger.cjs'), passengerShim, 'utf8');

console.log(`[build-server] Bundled ${entrypoints.length} Node.js production modules into dist-server/.`);
