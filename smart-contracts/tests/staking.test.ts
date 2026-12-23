import {
  DEFAULT_MIN_STAKE_STROOPS,
  parseStakeRecord,
  StakeStatus,
  StakingContractClient,
  StakingError,
  StakingSDK,
  UNSTAKE_NOTICE_SECS,
  unstakeAvailableAt,
} from '../src/staking/stakingClient';

const OWNER = 'GOWNER';
const AGENT = 'coding_1';
const XLM = 10_000_000n;

function tx<T>(value: T) {
  return {
    signAndSend: jest.fn().mockResolvedValue(value),
    simulate: jest.fn().mockResolvedValue(value),
  };
}

const rawActive = {
  owner: OWNER,
  amount: 10n * XLM,
  staked_at: 1_700_000_000n,
  unstake_initiated_at: undefined,
  status: 0,
};

function makeClient(overrides: Partial<Record<keyof StakingContractClient, jest.Mock>> = {}) {
  return {
    initialize: jest.fn(() => tx(undefined)),
    set_dispute_contract: jest.fn(() => tx(undefined)),
    set_min_stake: jest.fn(() => tx(undefined)),
    get_min_stake: jest.fn(() => tx(DEFAULT_MIN_STAKE_STROOPS)),
    get_dispute_contract: jest.fn(() => tx('CDISPUTE')),
    stake: jest.fn(() => tx(rawActive)),
    initiate_unstake: jest.fn(() =>
      tx({ ...rawActive, unstake_initiated_at: 1_700_000_100n, status: 2 }),
    ),
    unstake: jest.fn(() => tx(10n * XLM)),
    get_stake: jest.fn(() => tx(rawActive)),
    get_open_disputes: jest.fn(() => tx(0)),
    is_eligible: jest.fn(() => tx(true)),
    ...overrides,
  } as unknown as StakingContractClient & Record<keyof StakingContractClient, jest.Mock>;
}

describe('parseStakeRecord', () => {
  it('converts the binding shape to camelCase with typed fields', () => {
    expect(parseStakeRecord(rawActive)).toEqual({
      owner: OWNER,
      amount: 100_000_000n,
      stakedAt: 1_700_000_000,
      unstakeInitiatedAt: null,
      status: StakeStatus.Active,
    });
  });

  it('reads a pending unstake timestamp', () => {
    const rec = parseStakeRecord({ ...rawActive, unstake_initiated_at: '1700000100', status: 2 });
    expect(rec.unstakeInitiatedAt).toBe(1_700_000_100);
    expect(rec.status).toBe(StakeStatus.Unstaking);
    expect(unstakeAvailableAt(rec)).toBe(1_700_000_100 + UNSTAKE_NOTICE_SECS);
  });

  it('rejects unknown statuses', () => {
    expect(() => parseStakeRecord({ ...rawActive, status: 9 })).toThrow(/StakeStatus/);
  });
});

describe('StakingSDK', () => {
  it('stakes and returns the parsed record', async () => {
    const client = makeClient();
    const rec = await new StakingSDK(client).stake(AGENT, OWNER, 10n * XLM);
    expect(client.stake).toHaveBeenCalledWith(AGENT, OWNER, 100_000_000n);
    expect(rec.status).toBe(StakeStatus.Active);
    expect(rec.amount).toBe(100_000_000n);
  });

  it('rejects non-positive amounts before signing', async () => {
    const client = makeClient();
    const sdk = new StakingSDK(client);
    await expect(sdk.stake(AGENT, OWNER, 0n)).rejects.toThrow(RangeError);
    await expect(sdk.setMinStake(-1n)).rejects.toThrow(RangeError);
    expect(client.stake).not.toHaveBeenCalled();
    expect(client.set_min_stake).not.toHaveBeenCalled();
  });

  it('surfaces InsufficientStake from the contract', async () => {
    const failing = {
      signAndSend: jest
        .fn()
        .mockRejectedValue(new Error(`Error(Contract, #${StakingError.InsufficientStake})`)),
      simulate: jest.fn(),
    };
    const sdk = new StakingSDK(makeClient({ stake: jest.fn(() => failing) }));
    await expect(sdk.stake(AGENT, OWNER, 99n * XLM / 10n)).rejects.toThrow('#5');
  });

  it('runs the unstake lifecycle', async () => {
    const client = makeClient();
    const sdk = new StakingSDK(client);
    const pending = await sdk.initiateUnstake(AGENT);
    expect(pending.status).toBe(StakeStatus.Unstaking);
    await expect(sdk.unstake(AGENT)).resolves.toBe(100_000_000n);
    expect(client.unstake).toHaveBeenCalledWith(AGENT);
  });

  it('exposes read-only views', async () => {
    const sdk = new StakingSDK(makeClient());
    await expect(sdk.isEligible(AGENT)).resolves.toBe(true);
    await expect(sdk.getOpenDisputes(AGENT)).resolves.toBe(0);
    await expect(sdk.getMinStake()).resolves.toBe(DEFAULT_MIN_STAKE_STROOPS);
    await expect(sdk.getStake(AGENT)).resolves.toMatchObject({ owner: OWNER });
  });

  it('configures the dispute contract', async () => {
    const client = makeClient();
    await new StakingSDK(client).setDisputeContract('CDISPUTE');
    expect(client.set_dispute_contract).toHaveBeenCalledWith('CDISPUTE');
  });
});
