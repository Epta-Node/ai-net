import {
  encodeAgentId,
  parseReputationRecord,
  REPUTATION_MAX_LEADERBOARD,
  ReputationContractClient,
  ReputationError,
  ReputationSDK,
} from '../src/reputation/reputationClient';

// ── Fixtures ───────────────────────────────────────────────────────────────────

const COORDINATOR = 'GCOORDINATOR';
const taskId = () => new Uint8Array(32).fill(3);

function tx<T>(value: T) {
  return {
    signAndSend: jest.fn().mockResolvedValue(value),
    simulate: jest.fn().mockResolvedValue(value),
  };
}

function makeClient(overrides: Partial<Record<keyof ReputationContractClient, jest.Mock>> = {}) {
  return {
    initialize: jest.fn(() => tx(undefined)),
    add_coordinator: jest.fn(() => tx(undefined)),
    remove_coordinator: jest.fn(() => tx(undefined)),
    is_coordinator: jest.fn(() => tx(true)),
    record_completion: jest.fn(() => tx({ score: 80n, total_tasks: 1n, success_rate: 100 })),
    get_reputation: jest.fn(() => tx({ score: 455n, total_tasks: 12n, success_rate: 83 })),
    get_leaderboard: jest.fn(() => tx([])),
    ...overrides,
  } as unknown as ReputationContractClient & Record<keyof ReputationContractClient, jest.Mock>;
}

// ── Deserialization ─────────────────────────────────────────────────────────────

describe('parseReputationRecord', () => {
  it('maps all three ReputationRecord fields from the binding shape', () => {
    expect(parseReputationRecord({ score: 455n, total_tasks: 12n, success_rate: 83 })).toEqual({
      score: 455,
      totalTasks: 12,
      successRate: 83,
    });
  });

  it('accepts integers encoded as numbers or decimal strings', () => {
    expect(parseReputationRecord({ score: 0, total_tasks: '7', success_rate: 0 })).toEqual({
      score: 0,
      totalTasks: 7,
      successRate: 0,
    });
  });

  it('rejects a record with a missing field', () => {
    expect(() => parseReputationRecord({ score: 1n, total_tasks: 1n })).toThrow(/success_rate/);
  });

  it('rejects non-integer values and unsafe 64-bit values', () => {
    expect(() =>
      parseReputationRecord({ score: 1.5, total_tasks: 1n, success_rate: 100 }),
    ).toThrow(TypeError);
    expect(() =>
      parseReputationRecord({ score: 1n, total_tasks: 2n ** 60n, success_rate: 100 }),
    ).toThrow(RangeError);
    expect(() => parseReputationRecord(null)).toThrow(TypeError);
  });
});

describe('encodeAgentId', () => {
  it('encodes strings as UTF-8 and passes bytes through', () => {
    expect(Array.from(encodeAgentId('ab'))).toEqual([97, 98]);
    const raw = new Uint8Array([1, 2, 3]);
    expect(encodeAgentId(raw)).toBe(raw);
  });

  it('rejects empty and over-long ids', () => {
    expect(() => encodeAgentId('')).toThrow(RangeError);
    expect(() => encodeAgentId('x'.repeat(65))).toThrow(RangeError);
  });
});

// ── SDK ─────────────────────────────────────────────────────────────────────────

describe('ReputationSDK', () => {
  it('getReputation returns score, totalTasks and successRate', async () => {
    const client = makeClient();
    const sdk = new ReputationSDK(client);
    await expect(sdk.getReputation('agent-1')).resolves.toEqual({
      score: 455,
      totalTasks: 12,
      successRate: 83,
    });
    expect(Array.from(client.get_reputation.mock.calls[0][0])).toEqual(
      Array.from(new TextEncoder().encode('agent-1')),
    );
  });

  it('recordCompletion signs the call and returns the updated record', async () => {
    const client = makeClient();
    const sdk = new ReputationSDK(client);
    const rec = await sdk.recordCompletion({
      coordinator: COORDINATOR,
      agentId: 'agent-1',
      taskId: taskId(),
      success: true,
      qualityScore: 80,
    });
    expect(rec).toEqual({ score: 80, totalTasks: 1, successRate: 100 });
    const [coordinator, , task, success, quality] = client.record_completion.mock.calls[0];
    expect([coordinator, task.length, success, quality]).toEqual([COORDINATOR, 32, true, 80]);
  });

  it.each([-1, 101, 50.5])('rejects qualityScore %p before signing', async (qualityScore) => {
    const client = makeClient();
    const sdk = new ReputationSDK(client);
    await expect(
      sdk.recordCompletion({
        coordinator: COORDINATOR,
        agentId: 'agent-1',
        taskId: taskId(),
        success: true,
        qualityScore,
      }),
    ).rejects.toThrow(RangeError);
    expect(client.record_completion).not.toHaveBeenCalled();
  });

  it('rejects a task id that is not 32 bytes', async () => {
    const sdk = new ReputationSDK(makeClient());
    await expect(
      sdk.recordCompletion({
        coordinator: COORDINATOR,
        agentId: 'agent-1',
        taskId: new Uint8Array(31),
        success: false,
        qualityScore: 0,
      }),
    ).rejects.toThrow(/32 bytes/);
  });

  it('surfaces contract errors such as Unauthorized', async () => {
    const failing = {
      signAndSend: jest.fn().mockRejectedValue(new Error(`Error(Contract, #${ReputationError.Unauthorized})`)),
      simulate: jest.fn(),
    };
    const sdk = new ReputationSDK(makeClient({ record_completion: jest.fn(() => failing) }));
    await expect(
      sdk.recordCompletion({
        coordinator: 'GSTRANGER',
        agentId: 'agent-1',
        taskId: taskId(),
        success: true,
        qualityScore: 80,
      }),
    ).rejects.toThrow('#3');
  });

  it('getLeaderboard decodes agent ids and scores in order', async () => {
    const enc = new TextEncoder();
    const client = makeClient({
      get_leaderboard: jest.fn(() =>
        tx([
          [enc.encode('risk_1'), 135n],
          [enc.encode('coding_1'), 125n],
        ]),
      ),
    });
    const sdk = new ReputationSDK(client);
    await expect(sdk.getLeaderboard(5)).resolves.toEqual([
      { agentId: 'risk_1', score: 135 },
      { agentId: 'coding_1', score: 125 },
    ]);
    expect(client.get_leaderboard).toHaveBeenCalledWith(5);
  });

  it('getLeaderboard defaults to and caps at 20 entries', async () => {
    const client = makeClient();
    const sdk = new ReputationSDK(client);
    await sdk.getLeaderboard();
    expect(client.get_leaderboard).toHaveBeenCalledWith(REPUTATION_MAX_LEADERBOARD);
    await expect(sdk.getLeaderboard(21)).rejects.toThrow(RangeError);
  });

  it('manages the coordinator allow-list', async () => {
    const client = makeClient();
    const sdk = new ReputationSDK(client);
    await sdk.addCoordinator(COORDINATOR);
    await sdk.removeCoordinator(COORDINATOR);
    await expect(sdk.isCoordinator(COORDINATOR)).resolves.toBe(true);
    expect(client.add_coordinator).toHaveBeenCalledWith(COORDINATOR);
    expect(client.remove_coordinator).toHaveBeenCalledWith(COORDINATOR);
  });
});
