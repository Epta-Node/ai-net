import { readAllEntries } from "./migrationRunner";
import { LedgerSource, StorageEntry, migrationMarkerKey } from "./types";

export const DEFAULT_COMPUTE_UNITS_PER_ENTRY = 100_000;
export const STROOPS_PER_1000_COMPUTE_UNITS = 100n;
export const BASE_FEE_STROOPS = 100n;
export const STROOPS_PER_XLM = 10_000_000n;

export interface MigrationEstimateOptions {
  computeUnitsPerEntry?: number;
  baseFeeStroops?: bigint;
  migrationId?: string;
  dryRun?: boolean;
}

export interface MigrationEstimate {
  contractId: string;
  totalEntries: number;
  computeUnitsPerEntry: number;
  totalComputeUnits: number;
  baseFeeStroops: bigint;
  computeFeeStroops: bigint;
  totalFeeStroops: bigint;
  estimatedXlm: string;
  sampleCount: number;
  dryRun: boolean;
}

export function stroopsToXlm(stroops: bigint): string {
  const whole = stroops / STROOPS_PER_XLM;
  const fraction = (stroops % STROOPS_PER_XLM).toString().padStart(7, "0");
  return `${whole}.${fraction}`;
}

export function estimateFromEntries(
  entries: StorageEntry[],
  options: MigrationEstimateOptions & { contractId: string },
): MigrationEstimate {
  const {
    contractId,
    computeUnitsPerEntry = DEFAULT_COMPUTE_UNITS_PER_ENTRY,
    baseFeeStroops = BASE_FEE_STROOPS,
    migrationId,
    dryRun = false,
  } = options;
  const markerKey = migrationId ? migrationMarkerKey(migrationId) : undefined;
  const totalEntries = entries.filter((entry) => entry.key !== markerKey).length;
  const totalComputeUnits = totalEntries * computeUnitsPerEntry;
  const computeFeeStroops =
    (BigInt(totalComputeUnits) / 1000n) * STROOPS_PER_1000_COMPUTE_UNITS;
  const totalFeeStroops = computeFeeStroops + (totalEntries > 0 ? baseFeeStroops : 0n);

  return {
    contractId,
    totalEntries,
    computeUnitsPerEntry,
    totalComputeUnits,
    baseFeeStroops: totalEntries > 0 ? baseFeeStroops : 0n,
    computeFeeStroops,
    totalFeeStroops,
    estimatedXlm: stroopsToXlm(totalFeeStroops),
    sampleCount: Math.max(1, Math.ceil(totalEntries * 0.1)),
    dryRun,
  };
}

export async function estimateMigration(
  source: LedgerSource,
  contractId: string,
  options: MigrationEstimateOptions = {},
): Promise<MigrationEstimate> {
  const entries = await readAllEntries(source, contractId);
  return estimateFromEntries(entries, { ...options, contractId });
}
