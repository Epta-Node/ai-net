#!/usr/bin/env node
/**
 * update-gas-baselines.mjs
 *
 * Convenience wrapper to refresh gas-baselines.json from a gas-report.txt.
 * Intended to be run manually against testnet measurements, then committed.
 *
 * Usage:
 *   node scripts/update-gas-baselines.mjs gas-report.txt
 */
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const report = process.argv[2] || 'gas-report.txt';
execFileSync(process.execPath, [resolve(__dirname, 'check-gas-baselines.mjs'), report, '--update'], { stdio: 'inherit' });
