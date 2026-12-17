import { xdr } from "@stellar/stellar-sdk";
import { StorageEntry, StorageWriter } from "./types";

export interface RpcServerLike {
  getLedgerEntries(
    keys: xdr.LedgerKey[],
    start?: string,
  ): Promise<{
    entries: Array<{ xdr?: xdr.LedgerEntry; key?: xdr.LedgerKey; latestLedger?: number }>;
    latestLedger?: number;
  }>;
}

export interface KeyPage {
  keys: string[];
  cursor?: string;
}

export interface LedgerKeyCodec {
  decodeKey(key: xdr.LedgerKey): string;
  decodeEntry(entry: xdr.LedgerEntry): unknown;
  encodeKey(key: string): xdr.LedgerKey;
}

export interface RpcLedgerSourceOptions {
  server: RpcServerLike;
  listKeys(contractId: string, cursor?: string): Promise<KeyPage>;
  codec: LedgerKeyCodec;
}

export class RpcLedgerSource {
  constructor(private readonly options: RpcLedgerSourceOptions) {}

  async getLedgerEntries(contractId: string, cursor?: string) {
    const { server, listKeys, codec } = this.options;
    const keyPage = await listKeys(contractId, cursor);
    if (keyPage.keys.length === 0) {
      return { entries: [], cursor: keyPage.cursor, latestLedger: 0 };
    }
    const response = await server.getLedgerEntries(
      keyPage.keys.map((key) => codec.encodeKey(key)),
    );
    const entries = response.entries.flatMap((item) => {
      if (!item.xdr || !item.key) return [];
      return [{
        key: codec.decodeKey(item.key),
        value: codec.decodeEntry(item.xdr),
        rawKey: item.key.toXDR("base64"),
        rawValue: item.xdr.toXDR("base64"),
        durability: "persistent" as const,
      }];
    });
    return { entries, cursor: keyPage.cursor, latestLedger: response.latestLedger };
  }
}

export type ContractInvoke = (method: string, args: unknown[]) => Promise<unknown>;

export interface ContractInvokeStorageWriterOptions {
  contractId: string;
  invoke: ContractInvoke;
  methods?: {
    put?: string;
    getMarker?: string;
    setMarker?: string;
    clearMarker?: string;
  };
}

export class ContractInvokeStorageWriter implements StorageWriter {
  private readonly methods: Required<NonNullable<ContractInvokeStorageWriterOptions["methods"]>>;

  constructor(private readonly options: ContractInvokeStorageWriterOptions) {
    this.methods = {
      put: options.methods?.put ?? "apply_migration_entries",
      getMarker: options.methods?.getMarker ?? "get_migration_version",
      setMarker: options.methods?.setMarker ?? "set_migration_version",
      clearMarker: options.methods?.clearMarker ?? "clear_migration_version",
    };
  }

  async putEntries(_contractId: string, entries: StorageEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.options.invoke(this.methods.put, [
      { contractId: this.options.contractId, entries },
    ]);
  }

  async getMarker(_contractId: string, migrationId: string): Promise<string | undefined> {
    const value = await this.options.invoke(this.methods.getMarker, [migrationId]);
    if (typeof value === "string" || value === undefined) return value;
    return undefined;
  }

  async setMarker(_contractId: string, migrationId: string, version: string): Promise<void> {
    await this.options.invoke(this.methods.setMarker, [migrationId, version]);
  }

  async clearMarker(_contractId: string, migrationId: string): Promise<void> {
    await this.options.invoke(this.methods.clearMarker, [migrationId]);
  }
}
