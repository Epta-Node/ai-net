import { createHash } from 'crypto';
import {
  DisputeContractClient,
  DisputeError,
  DisputeSDK,
  DisputeStatus,
  EscrowStatus,
  hashDisputeReason,
  parseDisputeRecord,
  parseEscrow,
} from '../src/dispute/disputeClient';

const PAYER = 'GPAYER';
const AGENT = 'GAGENT';
const ARBITRATORS = ['GARB1', 'GARB2', 'GARB3'];
const taskId = () => new Uint8Array(32).fill(1);

function tx<T>(value: T) {
  return {
    signAndSend: jest.fn().mockResolvedValue(value),
    simulate: jest.fn().mockResolvedValue(value),
  };
}

const rawEscrow = {
  payer: PAYER,
  agent: AGENT,
  agent_id: 'coding_1',
  token: 'CXLM',
  amount: 300_000_000n,
  created_at: 1_700_000_000n,
  dispute_window_ends_at: 1_700_172_800n,
  status: 0,
};

const rawDispute = {
  task_id: taskId(),
  claimant: PAYER,
  reason_hash: new Uint8Array(32).fill(9),
  opened_at: 1_700_043_200n,
  dispute_deadline: 1_700_216_000n,
  uphold_votes: 1,
  reject_votes: 0,
  voters: ['GARB1'],
  status: 0,
};

function makeClient(overrides: Partial<Record<keyof DisputeContractClient, jest.Mock>> = {}) {
  return {
    initialize: jest.fn(() => tx(undefined)),
    set_staking: jest.fn(() => tx(undefined)),
    get_arbitrators: jest.fn(() => tx(ARBITRATORS)),
    create_escrow: jest.fn(() => tx(rawEscrow)),
    release_escrow: jest.fn(() => tx(undefined)),
    open_dispute: jest.fn(() => tx(rawDispute)),
    vote: jest.fn(() => tx(rawDispute)),
    resolve: jest.fn(() => tx({ tag: 'Uphold' })),
    get_dispute: jest.fn(() => tx({ ...rawDispute, status: 1 })),
    get_escrow: jest.fn(() => tx({ ...rawEscrow, status: 3 })),
    ...overrides,
  } as unknown as DisputeContractClient & Record<keyof DisputeContractClient, jest.Mock>;
}

describe('deserialization', () => {
  it('parses an escrow', () => {
    expect(parseEscrow(rawEscrow)).toEqual({
      payer: PAYER,
      agent: AGENT,
      agentId: 'coding_1',
      token: 'CXLM',
      amount: 300_000_000n,
      createdAt: 1_700_000_000,
      disputeWindowEndsAt: 1_700_172_800,
      status: EscrowStatus.Held,
    });
  });

  it('parses a dispute record', () => {
    const rec = parseDisputeRecord(rawDispute);
    expect(rec.disputeDeadline - rec.openedAt).toBe(48 * 60 * 60);
    expect(rec).toMatchObject({ upholdVotes: 1, rejectVotes: 0, voters: ['GARB1'] });
    expect(rec.status).toBe(DisputeStatus.Open);
  });

  it('rejects unknown enum values', () => {
    expect(() => parseEscrow({ ...rawEscrow, status: 7 })).toThrow(/EscrowStatus/);
    expect(() => parseDisputeRecord({ ...rawDispute, status: -1 })).toThrow(/DisputeStatus/);
  });
});

describe('hashDisputeReason', () => {
  it('is the SHA-256 of the UTF-8 reason', () => {
    const expected = createHash('sha256').update('output was empty').digest();
    expect(Buffer.from(hashDisputeReason('output was empty'))).toEqual(expected);
  });
});

describe('DisputeSDK', () => {
  it('requires three distinct arbitrators', async () => {
    const client = makeClient();
    const sdk = new DisputeSDK(client);
    await expect(sdk.initialize('GADMIN', ['GARB1', 'GARB2'])).rejects.toThrow(RangeError);
    await expect(sdk.initialize('GADMIN', ['GARB1', 'GARB1', 'GARB2'])).rejects.toThrow(RangeError);
    await sdk.initialize('GADMIN', ARBITRATORS);
    expect(client.initialize).toHaveBeenCalledWith('GADMIN', ARBITRATORS);
  });

  it('creates an escrow', async () => {
    const client = makeClient();
    const escrow = await new DisputeSDK(client).createEscrow({
      taskId: taskId(),
      payer: PAYER,
      agent: AGENT,
      agentId: 'coding_1',
      token: 'CXLM',
      amount: 300_000_000n,
    });
    expect(escrow.status).toBe(EscrowStatus.Held);
    expect(client.create_escrow.mock.calls[0].slice(1)).toEqual([
      PAYER,
      AGENT,
      'coding_1',
      'CXLM',
      300_000_000n,
    ]);
  });

  it('hashes a text reason when opening a dispute', async () => {
    const client = makeClient();
    await new DisputeSDK(client).openDispute(taskId(), PAYER, 'wrong language');
    const sentHash: Uint8Array = client.open_dispute.mock.calls[0][2];
    expect(Array.from(sentHash)).toEqual(Array.from(hashDisputeReason('wrong language')));
  });

  it('passes a precomputed hash through and validates its length', async () => {
    const client = makeClient();
    const sdk = new DisputeSDK(client);
    const hash = new Uint8Array(32).fill(4);
    await sdk.openDispute(taskId(), PAYER, hash);
    expect(client.open_dispute.mock.calls[0][2]).toBe(hash);
    await expect(sdk.openDispute(taskId(), PAYER, new Uint8Array(31))).rejects.toThrow(RangeError);
  });

  it('encodes verdicts as the contract enum and decodes the resolution', async () => {
    const client = makeClient();
    const sdk = new DisputeSDK(client);
    await sdk.vote(taskId(), 'GARB2', 'Uphold');
    expect(client.vote.mock.calls[0][2]).toEqual({ tag: 'Uphold', values: undefined });
    await expect(sdk.resolve(taskId())).resolves.toBe('Uphold');
  });

  it('surfaces DisputeStillOpen from resolve', async () => {
    const failing = {
      signAndSend: jest
        .fn()
        .mockRejectedValue(new Error(`Error(Contract, #${DisputeError.DisputeStillOpen})`)),
      simulate: jest.fn(),
    };
    const sdk = new DisputeSDK(makeClient({ resolve: jest.fn(() => failing) }));
    await expect(sdk.resolve(taskId())).rejects.toThrow('#15');
  });

  it('reads settled state', async () => {
    const sdk = new DisputeSDK(makeClient());
    expect((await sdk.getDispute(taskId())).status).toBe(DisputeStatus.Upheld);
    expect((await sdk.getEscrow(taskId())).status).toBe(EscrowStatus.ClawedBack);
    await expect(sdk.getArbitrators()).resolves.toEqual(ARBITRATORS);
  });

  it('validates task ids and amounts before signing', async () => {
    const client = makeClient();
    const sdk = new DisputeSDK(client);
    await expect(sdk.releaseEscrow(new Uint8Array(8))).rejects.toThrow(/32 bytes/);
    await expect(
      sdk.createEscrow({
        taskId: taskId(),
        payer: PAYER,
        agent: AGENT,
        agentId: 'coding_1',
        token: 'CXLM',
        amount: 0n,
      }),
    ).rejects.toThrow(RangeError);
    await expect(sdk.setStaking('CSTAKING', -1n)).rejects.toThrow(RangeError);
    expect(client.create_escrow).not.toHaveBeenCalled();
  });
});
