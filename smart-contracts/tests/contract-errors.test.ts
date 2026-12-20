import {
  CONTRACT_ERRORS,
  ContractError,
  ContractName,
  UnknownContractError,
  decodeContractCall,
  decodeContractError,
  extractContractErrorCode,
} from '../src/errors/contractErrors';
import { StakingSDK, StakingContractClient } from '../src/staking/stakingClient';
import { DisputeSDK, DisputeContractClient } from '../src/dispute/disputeClient';
import { ReputationSDK, ReputationContractClient } from '../src/reputation/reputationClient';
import { AgentBiddingSDK, AgentBiddingContractClient } from '../src/agent_bidding/agent_bidding';
import {
  AgentMarketplaceSDK,
  AgentMarketplaceContractClient,
} from '../src/agent_marketplace/agent_marketplace';
import {
  DisputeResolutionSDK,
  DisputeResolutionContractClient,
} from '../src/dispute/resolution';
import { TaskStoreSDK, TaskStoreContractClient } from '../src/task_store/task_store';
import {
  UpgradeManagerSDK,
  UpgradeManagerContractClient,
} from '../src/upgrade_manager/upgrade_manager';
import { storeTaskMetadata, TaskMetadataContractClient } from '../src/coordinator/coordinator';

const DOCUMENTED_COUNTS: Record<ContractName, number> = {
  agent_registry: 43,
  agent_bidding: 43,
  agent_marketplace: 20,
  agent_governance: 30,
  dispute: 17,
  dispute_resolution: 19,
  error_registry: 10,
  error_resolver: 10,
  oracle_manager: 16,
  payment_router: 7,
  price_oracle: 9,
  reputation: 7,
  staking: 12,
  task_store: 20,
  upgrade_manager: 21,
  upgradeable: 9,
};

const ALL_CONTRACTS = Object.keys(CONTRACT_ERRORS) as ContractName[];

function rejectedTx(code: number) {
  return {
    signAndSend: jest.fn().mockRejectedValue(new Error(`HostError: Error(Contract, #${code})`)),
    simulate: jest.fn().mockRejectedValue(new Error(`Error(Contract, #${code})`)),
  };
}

describe('shared contract error decoder', () => {
  it('documents every contract error enum with its full code range', () => {
    expect(ALL_CONTRACTS.sort()).toEqual(Object.keys(DOCUMENTED_COUNTS).sort());
    for (const contract of ALL_CONTRACTS) {
      expect(Object.keys(CONTRACT_ERRORS[contract])).toHaveLength(DOCUMENTED_COUNTS[contract]);
    }
  });

  it.each(ALL_CONTRACTS)('decodes every documented %s error code', (contract) => {
    for (const definition of Object.values(CONTRACT_ERRORS[contract])) {
      const decoded = decodeContractError(
        contract,
        new Error(`Error(Contract, #${definition.code})`),
      );
      expect(decoded).toBeInstanceOf(ContractError);
      expect(decoded).not.toBeInstanceOf(UnknownContractError);
      expect(decoded.contract).toBe(contract);
      expect(decoded.code).toBe(definition.code);
      expect(decoded.errorName).toBe(definition.name);
      expect(decoded.known).toBe(true);
      expect(decoded.message).toContain(definition.name);
      expect(decoded.message).toContain(String(definition.code));
    }
  });

  it('leaves reserved agent_marketplace codes 10 and 11 as typed unknown errors', () => {
    for (const code of [10, 11]) {
      const decoded = decodeContractError('agent_marketplace', new Error(`Error(Contract, #${code})`));
      expect(decoded).toBeInstanceOf(UnknownContractError);
      expect(decoded).toBeInstanceOf(ContractError);
      expect(decoded.code).toBe(code);
      expect(decoded.known).toBe(false);
      expect(decoded.errorName).toBeNull();
    }
  });

  it.each(ALL_CONTRACTS)('returns the typed fallback for unknown %s codes', (contract) => {
    const decoded = decodeContractError(contract, new Error('Error(Contract, #9999)'));
    expect(decoded).toBeInstanceOf(UnknownContractError);
    expect(decoded).toBeInstanceOf(ContractError);
    expect(decoded.name).toBe('UnknownContractError');
    expect(decoded.contract).toBe(contract);
    expect(decoded.code).toBe(9999);
    expect(decoded.known).toBe(false);
    expect(decoded.message).toMatch(/Unknown .* contract error #9999/);
  });

  it('extracts codes from raw strings, SDK-shaped errors, codes and causes', () => {
    expect(extractContractErrorCode('Error(Contract, #5)')).toBe(5);
    expect(extractContractErrorCode('HostError: Error(Contract, #12)')).toBe(12);
    expect(extractContractErrorCode({ message: 'Error(Contract, #7)' })).toBe(7);
    expect(extractContractErrorCode({ code: 4 })).toBe(4);
    expect(extractContractErrorCode({ code: '42' })).toBe(42);
    expect(extractContractErrorCode({ cause: new Error('Error(Contract, #3)') })).toBe(3);
    expect(extractContractErrorCode(new Error('network timeout'))).toBeNull();
    expect(extractContractErrorCode('plain text')).toBeNull();
    expect(extractContractErrorCode(undefined)).toBeNull();
  });

  it('never returns a raw string for an unrecognized value', () => {
    const decoded = decodeContractError('staking', 'not-a-contract-error');
    expect(decoded).toBeInstanceOf(UnknownContractError);
    expect(decoded).toBeInstanceOf(ContractError);
    expect(decoded.code).toBe(0);
    expect(typeof decoded.message).toBe('string');
    expect(decoded.message).toContain('Unrecognized staking error');
  });

  it('rethrows non-contract errors unchanged from decodeContractCall', async () => {
    const networkError = new Error('ECONNRESET');
    await expect(
      decodeContractCall('staking', () => Promise.reject(networkError)),
    ).rejects.toBe(networkError);
  });

  it('wraps contract failures from decodeContractCall in ContractError', async () => {
    await expect(
      decodeContractCall('reputation', () => Promise.reject(new Error('Error(Contract, #3)'))),
    ).rejects.toMatchObject({
      name: 'ContractError',
      contract: 'reputation',
      code: 3,
      errorName: 'Unauthorized',
    });
  });
});

describe('SDK wrappers decode contract failures via the shared module', () => {
  it('staking SDK', async () => {
    const client = {
      stake: jest.fn(() => rejectedTx(5)),
    } as unknown as StakingContractClient;
    await expect(new StakingSDK(client).stake('a', 'o', 10n)).rejects.toMatchObject({
      contract: 'staking',
      code: 5,
      errorName: 'InsufficientStake',
    });
  });

  it('dispute SDK', async () => {
    const client = {
      resolve: jest.fn(() => rejectedTx(15)),
    } as unknown as DisputeContractClient;
    await expect(new DisputeSDK(client).resolve(new Uint8Array(32))).rejects.toMatchObject({
      contract: 'dispute',
      code: 15,
      errorName: 'DisputeStillOpen',
    });
  });

  it('reputation SDK', async () => {
    const client = {
      is_coordinator: jest.fn(() => rejectedTx(7)),
    } as unknown as ReputationContractClient;
    await expect(new ReputationSDK(client).isCoordinator('c')).rejects.toMatchObject({
      contract: 'reputation',
      code: 7,
      errorName: 'InvalidLimit',
    });
  });

  it('agent bidding SDK', async () => {
    const client = {
      reveal_bids: jest.fn(() => rejectedTx(11)),
    } as unknown as AgentBiddingContractClient;
    await expect(new AgentBiddingSDK(client).revealBids('auction')).rejects.toMatchObject({
      contract: 'agent_bidding',
      code: 11,
      errorName: 'NotEnoughBids',
    });
  });

  it('agent marketplace SDK', async () => {
    const client = {
      pause: jest.fn(() => rejectedTx(2)),
    } as unknown as AgentMarketplaceContractClient;
    await expect(new AgentMarketplaceSDK(client).pause('admin')).rejects.toMatchObject({
      contract: 'agent_marketplace',
      code: 2,
      errorName: 'Unauthorized',
    });
  });

  it('dispute resolution SDK', async () => {
    const client = {
      finalize_dispute: jest.fn(() => rejectedTx(19)),
    } as unknown as DisputeResolutionContractClient;
    await expect(new DisputeResolutionSDK(client).finalizeDispute('d')).rejects.toMatchObject({
      contract: 'dispute_resolution',
      code: 19,
      errorName: 'NotResolved',
    });
  });

  it('task store SDK', async () => {
    const client = {
      pause: jest.fn(() => rejectedTx(12)),
    } as unknown as TaskStoreContractClient;
    await expect(new TaskStoreSDK(client).pause()).rejects.toMatchObject({
      contract: 'task_store',
      code: 12,
      errorName: 'Unauthorized',
    });
  });

  it('upgrade manager SDK', async () => {
    const client = {
      rollback_upgrade: jest.fn(() => rejectedTx(9)),
    } as unknown as UpgradeManagerContractClient;
    await expect(new UpgradeManagerSDK(client).rollbackUpgrade('admin')).rejects.toMatchObject({
      contract: 'upgrade_manager',
      code: 9,
      errorName: 'NoRollbackAvailable',
    });
  });

  it('coordinator task store helper', async () => {
    const client = {
      store_task_metadata: jest.fn(() => rejectedTx(14)),
    } as unknown as TaskMetadataContractClient;
    await expect(
      storeTaskMetadata(client, {
        taskId: 'task-1',
        prompt: 'hello',
        submitter: 'GSUB',
        assignedAgents: [],
        dag: [],
      }),
    ).rejects.toMatchObject({
      contract: 'task_store',
      code: 14,
      errorName: 'ContractPaused',
    });
  });
});
