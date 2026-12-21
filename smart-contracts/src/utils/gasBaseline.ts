/**
 * Gas baseline helpers for CI enforcement (issue #1031).
 */
import * as fs from 'fs';

export interface GasBaselineEntry {
  instructions: number;
  memory_bytes: number;
}

export interface GasBaselines {
  version?: number;
  tolerance_percent: number;
  entrypoints: Record<string, GasBaselineEntry>;
}

export interface GasReportEntry {
  name: string;
  instructions: number;
  memory_bytes: number;
}

export function loadBaselines(filePath: string): GasBaselines {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !parsed.entrypoints) {
    throw new Error('Invalid gas baselines: missing entrypoints');
  }
  if (typeof parsed.tolerance_percent !== 'number') {
    throw new Error('Invalid gas baselines: missing tolerance_percent');
  }
  return parsed as GasBaselines;
}

export function parseGasReport(text: string): GasReportEntry[] {
  const out: GasReportEntry[] = [];
  for (const line of text.split('\n')) {
    const m = line.match(/GAS_MEASURE\s+(\S+)\s+instructions=(\d+)\s+memory=(\d+)/);
    if (m) out.push({ name: m[1], instructions: Number(m[2]), memory_bytes: Number(m[3]) });
  }
  return out;
}

export interface GasCheckFailure {
  name: string;
  measured: number;
  baseline: number;
  pctOver: number;
}

export function checkBaselines(
  report: GasReportEntry[],
  baselines: GasBaselines,
  tolerancePercent = baselines.tolerance_percent
): { failures: GasCheckFailure[]; missing: string[] } {
  const failures: GasCheckFailure[] = [];
  const missing: string[] = [];
  for (const entry of report) {
    const base = baselines.entrypoints[entry.name];
    if (!base) {
      missing.push(entry.name);
      continue;
    }
    const pctOver = ((entry.instructions - base.instructions) / base.instructions) * 100;
    if (pctOver > tolerancePercent) {
      failures.push({ name: entry.name, measured: entry.instructions, baseline: base.instructions, pctOver });
    }
  }
  return { failures, missing };
}
