#!/usr/bin/env tsx
/**
 * CI check: `.env.example` must document every key in the config schema.
 *
 *   npm run check:env
 *
 * Exit 1 only for schema variables that are missing from the example (those
 * are the drift that makes new contributors hit late startup failures). Keys
 * left in the example after a config key was retired are reported as warnings
 * so cleanup can happen separately without blocking a PR.
 */

import { readFileSync } from "fs";
import { resolve } from "path";
import { envSchema } from "../src/config";

const EXAMPLE_PATH = resolve(__dirname, "../.env.example");

export interface EnvExampleDiff {
  schemaKeys: string[];
  exampleKeys: string[];
  missing: string[];
  stale: string[];
  duplicates: string[];
}

/** Parse `KEY=value` lines from a dotenv file, ignoring comments and blanks. */
export function parseEnvExample(content: string): string[] {
  const keys: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Za-z_][A-Z0-9_]*)\s*=/);
    if (match) keys.push(match[1]!);
  }
  return keys;
}

export function diffEnvExample(content: string): EnvExampleDiff {
  const schemaKeys = Object.keys(envSchema.shape).filter((key) => !key.startsWith("_"));
  const schemaSet = new Set(schemaKeys);
  const exampleKeys = parseEnvExample(content);
  const exampleSet = new Set(exampleKeys);

  const counts = new Map<string, number>();
  for (const key of exampleKeys) counts.set(key, (counts.get(key) ?? 0) + 1);

  return {
    schemaKeys,
    exampleKeys,
    missing: schemaKeys.filter((key) => !exampleSet.has(key)),
    stale: [...exampleSet].filter((key) => !schemaSet.has(key)).sort(),
    duplicates: [...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key).sort(),
  };
}

export function formatDiff(diff: EnvExampleDiff): string {
  const lines: string[] = [];

  if (diff.missing.length > 0) {
    lines.push(`❌ ${diff.missing.length} config variable(s) missing from .env.example:`);
    for (const key of diff.missing) lines.push(`  - ${key}`);
  }

  if (diff.stale.length > 0) {
    lines.push(`⚠️  ${diff.stale.length} stale .env.example entry/entries (not in config schema):`);
    for (const key of diff.stale) lines.push(`  - ${key}`);
  }

  if (diff.duplicates.length > 0) {
    lines.push(`⚠️  ${diff.duplicates.length} duplicated .env.example key(s):`);
    for (const key of diff.duplicates) lines.push(`  - ${key}`);
  }

  if (lines.length === 0) {
    lines.push(`✅ .env.example documents all ${diff.schemaKeys.length} config variables`);
  }

  return `${lines.join("\n")}\n`;
}

function main(): void {
  const diff = diffEnvExample(readFileSync(EXAMPLE_PATH, "utf-8"));
  const output = formatDiff(diff);
  if (diff.missing.length > 0) process.stderr.write(output);
  else process.stdout.write(output);
  process.exit(diff.missing.length > 0 ? 1 : 0);
}

if (require.main === module) main();
