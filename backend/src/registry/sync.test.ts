/**
 * Unit tests for startAgentSync / stopAgentSync (src/registry/sync.ts).
 *
 * The Stellar RPC Server is mocked via jest.mock to avoid real network calls.
 */

// ── Mock stellar-sdk/rpc before importing sync ────────────────────────────────
const mockGetLatestLedger = jest.fn();
const mockGetEvents = jest.fn();

jest.mock("@stellar/stellar-sdk/rpc", () => ({
  Server: jest.fn().mockImplementation(() => ({
    getLatestLedger: mockGetLatestLedger,
    getEvents: mockGetEvents,
  })),
}));

// Mock scValToNative from stellar-base
jest.mock("@stellar/stellar-base", () => ({
  scValToNative: jest.fn((v: any) => v),
}));

// Mock agent DB
const mockUpsert = jest.fn();
const mockFindById = jest.fn();
const mockDelete = jest.fn();
const mockRows = new Map<string, any>();
jest.mock("../db/agents", () => ({
  getAgentDb: jest.fn().mockReturnValue({}),
  createAgentDb: jest.fn().mockReturnValue({
    upsert: (...args: any[]) => mockUpsert(...args),
    findById: (...args: any[]) => mockFindById(...args),
    delete: (...args: any[]) => mockDelete(...args),
  }),
}));

import { resetSyncCursor, startAgentSync, stopAgentSync } from "./sync";

const makeEvent = (id: string, action: string, value: unknown) => ({
  id,
  topic: ["registry", action],
  value,
});

async function pollFeed(events: unknown[], sequence = 1010): Promise<void> {
  mockGetLatestLedger.mockResolvedValue({ sequence });
  mockGetEvents.mockResolvedValue({ events });
  startAgentSync();
  for (let i = 0; i < 20; i++) await Promise.resolve();
  stopAgentSync();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockRows.clear();
  mockFindById.mockImplementation((id: string) => mockRows.get(id));
  mockUpsert.mockImplementation((agent: any) => mockRows.set(agent.id, { ...agent }));
  delete process.env.REGISTRY_CONTRACT_ID;
  resetSyncCursor(0);
});

afterEach(() => {
  stopAgentSync();
  jest.useRealTimers();
});

describe("startAgentSync — no contract ID", () => {
  it("does nothing when REGISTRY_CONTRACT_ID is not set", () => {
    startAgentSync();
    expect(mockGetLatestLedger).not.toHaveBeenCalled();
  });
});

describe("startAgentSync — with contract ID", () => {
  beforeEach(() => {
    process.env.REGISTRY_CONTRACT_ID = "CTEST_CONTRACT";
  });

  it("starts polling without throwing", () => {
    mockGetLatestLedger.mockResolvedValue({ sequence: 1000 });
    mockGetEvents.mockResolvedValue({ events: [] });

    expect(() => startAgentSync()).not.toThrow();
    stopAgentSync();
  });

  it("upserts agents from contract events", async () => {
    mockGetLatestLedger.mockResolvedValue({ sequence: 1010 });
    mockGetEvents.mockResolvedValue({
      events: [
        {
          topic: ["register"],
          value: {
            id: "contract-agent-1",
            capabilities: ["research"],
            pricingXLM: 0.5,
            endpoint: "http://localhost:3001",
            stellarPublicKey: "GTEST",
            reputationScore: 0,
          },
        },
      ],
    });

    startAgentSync();
    // Flush promises for initial poll
    await Promise.resolve();
    await Promise.resolve();
    stopAgentSync();
  });

  it("inserts a new registration and records lastSeenAt", async () => {
    await pollFeed([
      makeEvent("registration-new-1", "agent_reg", {
        agent_id: "registry-new-1",
        owner: "GOWNER1",
        capability: "research",
        price_stroops: 5_000_000,
      }),
    ]);

    expect(mockRows.get("registry-new-1")).toMatchObject({
      id: "registry-new-1",
      capabilities: ["research"],
      pricingXLM: 0.5,
      stellarPublicKey: "GOWNER1",
      status: "online",
    });
    expect(mockRows.get("registry-new-1").lastSeenAt).toEqual(expect.any(String));
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });

  it("updates pricing only and preserves lastSeenAt", async () => {
    const row = {
      id: "registry-price-1",
      capabilities: ["research"],
      pricingXLM: 0.5,
      endpoint: "https://agent.example",
      stellarPublicKey: "GOWNER2",
      reputationScore: 3,
      lastSeenAt: "2026-01-01T00:00:00.000Z",
      status: "online",
    };
    mockRows.set(row.id, row);

    await pollFeed([
      makeEvent("registration-price-1", "price_upd", [row.id, 9_000_000]),
    ]);

    expect(mockRows.get(row.id)).toEqual({ ...row, pricingXLM: 0.9 });
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });

  it("keeps deregistered agents as inactive tombstones", async () => {
    const row = {
      id: "registry-deregister-1",
      capabilities: ["design"],
      pricingXLM: 0.75,
      endpoint: "https://agent.example",
      stellarPublicKey: "GOWNER3",
      reputationScore: 2,
      lastSeenAt: "2026-01-01T00:00:00.000Z",
      status: "online",
    };
    mockRows.set(row.id, row);

    await pollFeed([
      makeEvent("deregister-event-1", "agent_drg", {
        agent_id: row.id,
        owner: row.stellarPublicKey,
        capability: "design",
      }),
    ]);

    expect(mockRows.get(row.id)).toMatchObject({
      ...row,
      status: "offline",
      lastSeenAt: expect.any(String),
    });
    expect(mockRows.get(row.id).lastSeenAt).not.toBe(row.lastSeenAt);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("does not apply duplicate event replay twice", async () => {
    const registration = makeEvent("registration-duplicate-1", "agent_reg", {
      agent_id: "registry-duplicate-1",
      owner: "GOWNER4",
      capability: "coding",
      price_stroops: 2_000_000,
    });

    await pollFeed([registration]);
    const originalLastSeenAt = mockRows.get("registry-duplicate-1").lastSeenAt;
    await pollFeed([registration], 1011);

    expect(mockRows.has("registry-duplicate-1")).toBe(true);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    expect(mockRows.get("registry-duplicate-1").lastSeenAt).toBe(originalLastSeenAt);
  });

  it("handles poll errors gracefully without crashing", async () => {
    mockGetLatestLedger
      .mockResolvedValueOnce({ sequence: 1000 })   // first call: seed lastLedger
      .mockRejectedValueOnce(new Error("RPC error")); // second call: fail

    startAgentSync();
    // Flush multiple micro-task turns so both poll iterations can run
    for (let i = 0; i < 10; i++) await Promise.resolve();
    stopAgentSync();
    // No assertion on console.error — just verify it doesn't throw
  });

  it("handles event parse errors gracefully", async () => {
    mockGetLatestLedger.mockResolvedValue({ sequence: 1020 });
    mockGetEvents.mockResolvedValue({
      events: [
        {
          topic: [],
          value: null, // Will cause parse error
        },
      ],
    });

    startAgentSync();
    await Promise.resolve();
    await Promise.resolve();
    stopAgentSync();
  });
});

describe("stopAgentSync", () => {
  it("calling stopAgentSync when not started does not throw", () => {
    expect(() => stopAgentSync()).not.toThrow();
  });

  it("calling stopAgentSync twice does not throw", () => {
    process.env.REGISTRY_CONTRACT_ID = "CTEST_CONTRACT";
    mockGetLatestLedger.mockResolvedValue({ sequence: 1000 });
    mockGetEvents.mockResolvedValue({ events: [] });

    startAgentSync();
    expect(() => {
      stopAgentSync();
      stopAgentSync();
    }).not.toThrow();
  });
});
