import {
  EntryChange,
  LedgerSource,
  MigrationProgressEvent,
  MigrationResult,
  MigrationRunOptions,
  MigrationTransform,
  RollbackOptions,
  StorageEntry,
  StorageWriter,
  migrationMarkerKey,
} from "./types";

const MAX_PAGES = 10_000;

export class MigrationVerificationError extends Error {
  constructor(
    message: string,
    public readonly failedKeys: string[],
  ) {
    super(message);
    this.name = "MigrationVerificationError";
  }
}

function defaultIsNew(entry: unknown): boolean {
  return typeof entry === "object" && entry !== null && "schemaVersion" in entry;
}

function defaultValidate(entry: unknown): boolean {
  return typeof entry === "object" && entry !== null;
}

export async function readAllEntries(
  source: LedgerSource,
  contractId: string,
): Promise<StorageEntry[]> {
  const entries: StorageEntry[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;

  do {
    const page = await source.getLedgerEntries(contractId, cursor);
    entries.push(...page.entries);
    if (!page.cursor || seenCursors.has(page.cursor)) break;
    seenCursors.add(page.cursor);
    cursor = page.cursor;
    pages += 1;
  } while (cursor && pages < MAX_PAGES);

  if (pages >= MAX_PAGES) {
    throw new Error(`Storage scan exceeded ${MAX_PAGES} pages for ${contractId}`);
  }
  return entries;
}

export function selectSample<T>(entries: T[], percent: number): T[] {
  if (entries.length === 0 || percent <= 0) return [];
  const size = Math.min(entries.length, Math.max(1, Math.ceil(entries.length * percent)));
  const step = entries.length / size;
  return Array.from({ length: size }, (_, index) => entries[Math.floor(index * step)]);
}

export class MigrationRunner {
  constructor(
    private readonly source: LedgerSource,
    private readonly writer: StorageWriter,
    private readonly transform: MigrationTransform,
  ) {}

  private emit(
    options: { onProgress?: (event: MigrationProgressEvent) => void },
    event: MigrationProgressEvent,
  ): void {
    options.onProgress?.(event);
  }

  private isNew(entry: unknown): boolean {
    return this.transform.isNew
      ? this.transform.isNew(entry)
      : defaultIsNew(entry);
  }

  private validate(entry: unknown): boolean {
    return this.transform.validate
      ? this.transform.validate(entry)
      : defaultValidate(entry);
  }

  private async alreadyApplied(contractId: string, version: string): Promise<boolean> {
    if (!this.writer.getMarker) return false;
    const marker = await this.writer.getMarker(contractId, this.transform.id);
    return marker === version;
  }

  async run(options: MigrationRunOptions): Promise<MigrationResult> {
    const {
      contractId,
      dryRun = false,
      force = false,
      samplePercent = 0.1,
      markerVersion = this.transform.id,
      onProgress,
    } = options;

    const result: MigrationResult = {
      status: dryRun ? "dry-run" : "applied",
      migrationId: this.transform.id,
      contractId,
      scanned: 0,
      transformed: 0,
      skipped: 0,
      sampled: 0,
      verified: 0,
      changes: [],
    };

    if (!force && (await this.alreadyApplied(contractId, markerVersion))) {
      result.status = "already-applied";
      this.emit({ onProgress }, {
        phase: "already-applied",
        message: `Migration ${this.transform.id} already applied to ${contractId}`,
      });
      return result;
    }

    const entries = await readAllEntries(this.source, contractId);
    const markerKey = migrationMarkerKey(this.transform.id);
    const dataEntries = entries.filter((entry) => entry.key !== markerKey);
    result.scanned = dataEntries.length;
    dataEntries.forEach((entry) => this.emit({ onProgress }, { phase: "read", entry }));

    const pending: StorageEntry[] = [];
    for (const entry of dataEntries) {
      if (this.isNew(entry.value)) {
        result.skipped += 1;
        continue;
      }
      const after = this.transform.up(entry.value);
      const change: EntryChange = { key: entry.key, before: entry.value, after };
      result.changes.push(change);
      pending.push({ ...entry, value: after });
      this.emit({ onProgress }, { phase: "dry-run", change });
    }
    result.transformed = pending.length;

    if (dryRun) {
      return result;
    }

    if (result.skipped > 0 && pending.length === 0) {
      result.status = "already-applied";
      if (this.writer.setMarker) {
        await this.writer.setMarker(contractId, this.transform.id, markerVersion);
      }
      this.emit({ onProgress }, {
        phase: "already-applied",
        message: `All entries already match ${this.transform.id}`,
      });
      return result;
    }

    if (pending.length === 0 && result.scanned === 0) {
      result.status = "no-op";
      return result;
    }

    await this.writer.putEntries(contractId, pending);
    if (this.writer.setMarker) {
      await this.writer.setMarker(contractId, this.transform.id, markerVersion);
    }

    const sample = selectSample(pending, samplePercent);
    result.sampled = sample.length;
    if (sample.length > 0) {
      const postEntries = await readAllEntries(this.source, contractId);
      const byKey = new Map(postEntries.map((entry) => [entry.key, entry]));
      const failedKeys: string[] = [];
      for (const entry of sample) {
        const stored = byKey.get(entry.key);
        const valid = stored !== undefined && this.validate(stored.value);
        this.emit({ onProgress }, { phase: "verify", entry: stored ?? entry });
        if (valid) result.verified += 1;
        else failedKeys.push(entry.key);
      }
      if (failedKeys.length > 0) {
        throw new MigrationVerificationError(
          `Post-migration verification failed for ${failedKeys.length} sampled entries`,
          failedKeys,
        );
      }
    }

    return result;
  }

  async rollback(options: RollbackOptions): Promise<MigrationResult> {
    const { contractId, dryRun = false, onProgress } = options;
    const result: MigrationResult = {
      status: dryRun ? "dry-run" : "rolled-back",
      migrationId: this.transform.id,
      contractId,
      scanned: 0,
      transformed: 0,
      skipped: 0,
      sampled: 0,
      verified: 0,
      changes: [],
    };

    const entries = await readAllEntries(this.source, contractId);
    const markerKey = migrationMarkerKey(this.transform.id);
    const dataEntries = entries.filter((entry) => entry.key !== markerKey);
    result.scanned = dataEntries.length;
    const reverted: StorageEntry[] = [];

    for (const entry of dataEntries) {
      if (!this.isNew(entry.value)) {
        result.skipped += 1;
        continue;
      }
      const before = this.transform.down(entry.value);
      const change: EntryChange = { key: entry.key, before: entry.value, after: before };
      result.changes.push(change);
      reverted.push({ ...entry, value: before });
      this.emit({ onProgress }, { phase: "rollback", change });
    }
    result.transformed = reverted.length;

    if (dryRun) return result;

    if (reverted.length > 0) {
      await this.writer.putEntries(contractId, reverted);
    }
    if (this.writer.clearMarker) {
      await this.writer.clearMarker(contractId, this.transform.id);
    }
    return result;
  }
}
