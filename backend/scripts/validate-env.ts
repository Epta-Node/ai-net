#!/usr/bin/env ts-node
/**
 * Standalone startup-style environment report.
 *
 *   npm run validate:env:runtime
 *   npm run validate:env:runtime -- --all   # include the `ok` rows too
 *
 * Prints every missing/misconfigured variable in one table and exits 1 when at
 * least one value is unusable. A valid environment prints nothing.
 */

import { formatEnvReport, validateEnv } from "../src/config/validateEnv";

const report = validateEnv(process.env);
const output = formatEnvReport(report, { includeOk: process.argv.includes("--all") });

if (output) {
  if (report.ok) process.stdout.write(output);
  else process.stderr.write(output);
}

process.exit(report.ok ? 0 : 1);
