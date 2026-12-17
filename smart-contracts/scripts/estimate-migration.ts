import { readFileSync } from "node:fs";
import {
  estimateFromEntries,
  MemoryLedgerSource,
  readAllEntries,
  StorageEntry,
} from "../src/migration";

interface CliArgs {
  contract?: string;
  entries?: string;
  migration?: string;
  computeUnitsPerEntry?: number;
  dryRun: boolean;
}

export function parseArgs(argv: string[]): CliArgs {
  const value = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const cu = value("--compute-units-per-entry");
  return {
    contract: value("--contract") ?? value("--contract-id"),
    entries: value("--entries"),
    migration: value("--migration"),
    computeUnitsPerEntry: cu === undefined ? undefined : Number(cu),
    dryRun: argv.includes("--dry-run"),
  };
}

export function loadEntries(path: string): StorageEntry[] {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as
    | StorageEntry[]
    | { entries: StorageEntry[] }
    | Record<string, unknown>;
  if (Array.isArray(parsed)) return parsed;
  if ("entries" in parsed && Array.isArray(parsed.entries)) return parsed.entries;
  return Object.entries(parsed).map(([key, value]) => ({ key, value }));
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const args = parseArgs(argv);
  if (!args.entries) {
    throw new Error("Usage: estimate-migration.ts --entries <storage.json> [--contract ID] [--dry-run]");
  }
  const entries = loadEntries(args.entries);
  const source = new MemoryLedgerSource(new Map(entries.map((entry) => [entry.key, entry.value])));
  const allEntries = await readAllEntries(source, args.contract ?? "local");
  const estimate = estimateFromEntries(allEntries, {
    contractId: args.contract ?? "local",
    computeUnitsPerEntry: args.computeUnitsPerEntry,
    migrationId: args.migration,
    dryRun: args.dryRun,
  });
  console.log(JSON.stringify(estimate, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value, null, 2));
  if (args.dryRun) console.log("Dry-run: no on-chain changes were made.");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
