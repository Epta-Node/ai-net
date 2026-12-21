export type StorageDurability = "persistent" | "temporary" | "instance";

export interface StorageEntry {
  key: string;
  value: unknown;
  durability?: StorageDurability;
  rawKey?: string;
  rawValue?: string;
}

export interface LedgerPage {
  entries: StorageEntry[];
  cursor?: string;
  latestLedger?: number;
}

export interface LedgerSource {
  getLedgerEntries(contractId: string, cursor?: string): Promise<LedgerPage>;
}

export interface StorageChanges {
  entries: StorageEntry[];
  marker?: string;
}

export interface StorageWriter {
  putEntries(contractId: string, entries: StorageEntry[]): Promise<void>;
  getMarker?(contractId: string, migrationId: string): Promise<string | undefined>;
  setMarker?(contractId: string, migrationId: string, version: string): Promise<void>;
  clearMarker?(contractId: string, migrationId: string): Promise<void>;
}

export interface MigrationTransform<Old = unknown, New = unknown> {
  id: string;
  up(oldEntry: Old): New;
  down(newEntry: New): Old;
  validate?(entry: New): boolean;
  isNew?(entry: unknown): boolean;
}

export interface EntryChange {
  key: string;
  before: unknown;
  after: unknown;
}

export type MigrationStatus =
  | "applied"
  | "already-applied"
  | "dry-run"
  | "no-op"
  | "rolled-back";

export interface MigrationResult {
  status: MigrationStatus;
  migrationId: string;
  contractId: string;
  scanned: number;
  transformed: number;
  skipped: number;
  sampled: number;
  verified: number;
  changes: EntryChange[];
}

export interface MigrationProgressEvent {
  phase: "read" | "dry-run" | "write" | "verify" | "already-applied" | "rollback";
  entry?: StorageEntry;
  change?: EntryChange;
  message?: string;
}

export interface MigrationRunOptions {
  contractId: string;
  dryRun?: boolean;
  force?: boolean;
  samplePercent?: number;
  markerVersion?: string;
  onProgress?: (event: MigrationProgressEvent) => void;
}

export interface RollbackOptions {
  contractId: string;
  dryRun?: boolean;
  onProgress?: (event: MigrationProgressEvent) => void;
}

export function migrationMarkerKey(migrationId: string): string {
  return `__migration:${migrationId}`;
}
