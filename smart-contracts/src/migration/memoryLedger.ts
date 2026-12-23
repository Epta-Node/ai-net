import {
  LedgerPage,
  LedgerSource,
  StorageEntry,
  StorageWriter,
  migrationMarkerKey,
} from "./types";

export class MemoryLedgerSource implements LedgerSource {
  constructor(
    private readonly store: Map<string, unknown>,
    private readonly durabilityByKey?: Map<string, StorageEntry["durability"]>,
  ) {}

  async getLedgerEntries(contractId: string, cursor?: string): Promise<LedgerPage> {
    const keys = [...this.store.keys()].sort();
    const offset = cursor ? Number(cursor) : 0;
    const chunk = keys.slice(offset, offset + 100);
    return {
      entries: chunk.map((key) => ({
        key,
        value: this.store.get(key),
        durability: this.durabilityByKey?.get(key),
      })),
      cursor: offset + chunk.length < keys.length ? String(offset + chunk.length) : undefined,
      latestLedger: 1,
    };
  }
}

export class MemoryStorageWriter implements StorageWriter {
  readonly markers = new Map<string, string>();

  constructor(
    private readonly store: Map<string, unknown>,
    private readonly durabilityByKey?: Map<string, StorageEntry["durability"]>,
  ) {}

  async putEntries(_contractId: string, entries: StorageEntry[]): Promise<void> {
    for (const entry of entries) {
      this.store.set(entry.key, entry.value);
      if (this.durabilityByKey && entry.durability) {
        this.durabilityByKey.set(entry.key, entry.durability);
      }
    }
  }

  async getMarker(contractId: string, migrationId: string): Promise<string | undefined> {
    const key = `${contractId}:${migrationMarkerKey(migrationId)}`;
    return this.markers.get(key);
  }

  async setMarker(contractId: string, migrationId: string, version: string): Promise<void> {
    this.markers.set(`${contractId}:${migrationMarkerKey(migrationId)}`, version);
  }

  async clearMarker(contractId: string, migrationId: string): Promise<void> {
    this.markers.delete(`${contractId}:${migrationMarkerKey(migrationId)}`);
  }
}
