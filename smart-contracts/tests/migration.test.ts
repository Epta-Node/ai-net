import {
  agentRecordV1ToV2,
  AgentRecordV1,
  estimateFromEntries,
  MemoryLedgerSource,
  MemoryStorageWriter,
  MigrationProgressEvent,
  MigrationRunner,
  selectSample,
  StorageEntry,
} from "../src/migration";

interface LegacyRecord {
  id: string;
  name: string;
  capability: string;
  priceXLM: number;
  stellarAddress: string;
}

function legacyRecords(count: number): Record<string, LegacyRecord> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `agent-${index}`,
      {
        id: `agent-${index}`,
        name: `Agent ${index}`,
        capability: "research",
        priceXLM: 10 + index,
        stellarAddress: `G${index.toString().padStart(55, "0")}`,
      },
    ]),
  );
}

function setup(count: number) {
  const records = legacyRecords(count);
  const store = new Map<string, unknown>(Object.entries(records));
  const source = new MemoryLedgerSource(store);
  const writer = new MemoryStorageWriter(store);
  const runner = new MigrationRunner(source, writer, agentRecordV1ToV2);
  return { records, store, source, writer, runner };
}

describe("MigrationRunner", () => {
  it("adds the new field to every existing entry", async () => {
    const { store, runner } = setup(25);
    const result = await runner.run({ contractId: "agent-registry" });

    expect(result.status).toBe("applied");
    expect(result.scanned).toBe(25);
    expect(result.transformed).toBe(25);
    for (const value of store.values()) {
      const record = value as AgentRecordV1 & { schemaVersion: number; successRate: number };
      expect(record.schemaVersion).toBe(2);
      expect(record.successRate).toBe(1);
    }
  });

  it("samples and verifies 10% of entries after migration", async () => {
    const { runner } = setup(20);
    const events: MigrationProgressEvent[] = [];
    const result = await runner.run({
      contractId: "agent-registry",
      onProgress: (event) => events.push(event),
    });

    expect(result.sampled).toBe(2);
    expect(result.verified).toBe(2);
    expect(events.filter((event) => event.phase === "verify")).toHaveLength(2);
    expect(selectSample(Array.from({ length: 10 }), 0.1)).toHaveLength(1);
  });

  it("dry-run reports every change without writing", async () => {
    const { store, records, runner } = setup(3);
    const events: MigrationProgressEvent[] = [];
    const result = await runner.run({
      contractId: "agent-registry",
      dryRun: true,
      onProgress: (event) => events.push(event),
    });

    expect(result.status).toBe("dry-run");
    expect(result.changes).toHaveLength(3);
    expect(events.filter((event) => event.phase === "dry-run")).toHaveLength(3);
    expect(store.get("agent-0")).toEqual(records["agent-0"]);
  });

  it("is idempotent on the second run", async () => {
    const { store, runner } = setup(4);
    const first = await runner.run({ contractId: "agent-registry" });
    const second = await runner.run({ contractId: "agent-registry" });

    expect(first.status).toBe("applied");
    expect(second.status).toBe("already-applied");
    expect(second.transformed).toBe(0);
    expect(store.size).toBe(4);
  });

  it("reverts entries with the down transform", async () => {
    const { store, records, runner } = setup(5);
    await runner.run({ contractId: "agent-registry" });
    const rollback = await runner.rollback({ contractId: "agent-registry" });

    expect(rollback.status).toBe("rolled-back");
    expect(rollback.transformed).toBe(5);
    expect(store.get("agent-2")).toEqual(records["agent-2"]);
    expect(await runner.run({ contractId: "agent-registry" })).toMatchObject({
      status: "applied",
    });
  });

  it("reads all pages before transforming", async () => {
    const { runner } = setup(250);
    const result = await runner.run({ contractId: "agent-registry" });
    expect(result.scanned).toBe(250);
    expect(result.transformed).toBe(250);
  });
});

describe("estimate-migration", () => {
  it("counts entries and converts compute units to XLM", () => {
    const entries: StorageEntry[] = Array.from({ length: 100 }, (_, index) => ({
      key: `agent-${index}`,
      value: {},
    }));
    const estimate = estimateFromEntries(entries, { contractId: "agent-registry" });

    expect(estimate.totalEntries).toBe(100);
    expect(estimate.computeUnitsPerEntry).toBe(100_000);
    expect(estimate.totalComputeUnits).toBe(10_000_000);
    expect(estimate.totalFeeStroops).toBe(1_000_100n);
    expect(estimate.estimatedXlm).toBe("0.1000100");
    expect(estimate.sampleCount).toBe(10);
  });

  it("excludes the migration marker key", () => {
    const entries: StorageEntry[] = [
      { key: "agent-1", value: {} },
      { key: "__migration:agent-record-v1-to-v2", value: {} },
    ];
    expect(
      estimateFromEntries(entries, {
        contractId: "agent-registry",
        migrationId: "agent-record-v1-to-v2",
      }).totalEntries,
    ).toBe(1);
  });
});
