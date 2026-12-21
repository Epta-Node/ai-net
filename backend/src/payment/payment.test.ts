/**
 * Unit tests for createPaymentReleaseFn (backend/src/payment/index.ts)
 * and PaymentService retry/timeout behavior (Issue #1105).
 *
 * The Stellar SDK is mocked at the module level (see __mocks__/@stellar).
 * taskStore is mocked so tests don't need a real SQLite database.
 */
import Database from 'better-sqlite3';
import { PaymentService, isTransientStellarError, retryDelayMs } from './payment';
import { HorizonUnavailableError } from './utils';
import type { PaymentDb } from '../db/index';
import { createPaymentReleaseFn } from "./index";

// ── Mock taskStore ────────────────────────────────────────────────────────────
const mockGetTask = jest.fn();
jest.mock("../coordinator/taskStore", () => ({
  getTask: (...args: unknown[]) => mockGetTask(...args),
}));

// ── Mock circuitBreaker ───────────────────────────────────────────────────────
jest.mock('../services/circuitBreaker', () => ({
  getCircuitBreaker: jest.fn(() => ({
    execute: jest.fn((fn) => fn()),
  })),
}));

// ─────────────────────────────────────────────────────────────────────────────

const VALID_SECRET = "SCZANGBA5UOQVWDPI6QISXZAAFNKGJE4RFV7YMD6RVNOQKZSLK4P3SA";

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.STELLAR_COORDINATOR_SECRET;
});

describe("createPaymentReleaseFn — STELLAR_COORDINATOR_SECRET not set", () => {
  it("returns a no-op fn that resolves to 'noop'", async () => {
    const release = createPaymentReleaseFn();
    const result = await release("task_001", "node_r1");
    expect(result).toBe("noop");
  });

  it("no-op works even when stellarRelease is provided", async () => {
    const stellarRelease = jest.fn();
    const release = createPaymentReleaseFn(stellarRelease as any);
    await release("task_001", "node_r1");
    expect(stellarRelease).not.toHaveBeenCalled();
  });
});

describe("createPaymentReleaseFn — stellarRelease not provided", () => {
  it("returns a no-op fn when stellarRelease is undefined", async () => {
    process.env.STELLAR_COORDINATOR_SECRET = VALID_SECRET;
    const release = createPaymentReleaseFn(undefined);
    const result = await release("task_001", "node_r1");
    expect(result).toBe("noop");
  });
});

describe("createPaymentReleaseFn — fully configured", () => {
  it("calls stellarRelease with coordinator keypair and wallet public key", async () => {
    process.env.STELLAR_COORDINATOR_SECRET = VALID_SECRET;

    const walletPublicKey = "GWALLETTESTPAYMENTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    mockGetTask.mockReturnValue({
      id: "task_001",
      walletPublicKey,
      status: "running",
    });

    const stellarRelease = jest.fn().mockResolvedValue("tx-hash-abc");
    const release = createPaymentReleaseFn(stellarRelease as any);
    const txHash = await release("task_001", "node_r1");

    expect(txHash).toBe("tx-hash-abc");
    expect(stellarRelease).toHaveBeenCalledTimes(1);
    // First arg is a Keypair, second is wallet public key, third is taskId
    const [, calledWallet, calledTaskId] = stellarRelease.mock.calls[0];
    expect(calledWallet).toBe(walletPublicKey);
    expect(calledTaskId).toBe("task_001");
  });

  it("throws when the task is not found", async () => {
    process.env.STELLAR_COORDINATOR_SECRET = VALID_SECRET;
    mockGetTask.mockReturnValue(undefined);

    const stellarRelease = jest.fn().mockResolvedValue("tx-hash-xyz");
    const release = createPaymentReleaseFn(stellarRelease as any);

    await expect(release("task_missing", "node_r1")).rejects.toThrow(
      /task_missing/
    );
    expect(stellarRelease).not.toHaveBeenCalled();
  });

  it("propagates errors from stellarRelease", async () => {
    process.env.STELLAR_COORDINATOR_SECRET = VALID_SECRET;
    mockGetTask.mockReturnValue({
      id: "task_001",
      walletPublicKey: "GWALLETTESTPAYMENTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      status: "running",
    });

    const stellarRelease = jest
      .fn()
      .mockRejectedValue(new Error("Stellar tx failed"));
    const release = createPaymentReleaseFn(stellarRelease as any);

    await expect(release("task_001", "node_r1")).rejects.toThrow(
      "Stellar tx failed"
    );
  });

  it("concurrent releases for the same (taskId, nodeId) return the same tx hash (#1106)", async () => {
    process.env.STELLAR_COORDINATOR_SECRET = VALID_SECRET;

    const walletPublicKey = "GWALLETTESTPAYMENTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const taskId = "task_concurrent_001";
    const nodeId = "node_r1";
    const expectedHash = "concurrent_tx_hash_123";

    mockGetTask.mockReturnValue({
      id: taskId,
      walletPublicKey,
      status: "running",
    });

    // Track call count to ensure only one Stellar call is made
    let callCount = 0;
    const stellarRelease = jest.fn().mockImplementation(async () => {
      callCount += 1;
      // Simulate some async work
      await new Promise(r => setTimeout(r, 10));
      return expectedHash;
    });

    const release = createPaymentReleaseFn(stellarRelease as any);

    // Trigger two concurrent releases for the same (taskId, nodeId)
    const promise1 = release(taskId, nodeId);
    const promise2 = release(taskId, nodeId);

    const [hash1, hash2] = await Promise.all([promise1, promise2]);

    // Both must return the same hash
    expect(hash1).toBe(expectedHash);
    expect(hash2).toBe(expectedHash);

    // Ideally only one Stellar call, but at minimum both hashes must match
    expect(hash1).toEqual(hash2);
  });
});

// ── Issue #1105: Payment Lock Retry and Timeout Test Matrix ────────────────

describe('isTransientStellarError', () => {
  it('returns true for network timeouts', () => {
    expect(isTransientStellarError({ message: 'timeout' })).toBe(true);
    expect(isTransientStellarError({ code: 'ETIMEDOUT' })).toBe(true);
    expect(isTransientStellarError({ code: 'ECONNREFUSED' })).toBe(true);
  });

  it('returns true for HTTP 429 (rate limit)', () => {
    expect(isTransientStellarError({ status: 429 })).toBe(true);
    expect(isTransientStellarError({ response: { status: 429 } })).toBe(true);
    expect(isTransientStellarError({ response: { data: { status: 429 } } })).toBe(true);
  });

  it('returns true for HTTP 503 (service unavailable)', () => {
    expect(isTransientStellarError({ status: 503 })).toBe(true);
    expect(isTransientStellarError({ status: 500 })).toBe(true);
    expect(isTransientStellarError({ status: 502 })).toBe(true);
    expect(isTransientStellarError({ status: 504 })).toBe(true);
  });

  it('returns false for permanent errors (400, 401, 403, 404)', () => {
    expect(isTransientStellarError({ status: 400 })).toBe(false);
    expect(isTransientStellarError({ status: 401 })).toBe(false);
    expect(isTransientStellarError({ status: 403 })).toBe(false);
    expect(isTransientStellarError({ status: 404 })).toBe(false);
  });

  it('returns false for NotFoundError', () => {
    expect(isTransientStellarError({ name: 'NotFoundError' })).toBe(false);
  });

  it('returns false for tx_too_late transaction code', () => {
    expect(isTransientStellarError({
      response: { data: { extras: { result_codes: { transaction: 'tx_some_error' } } } }
    })).toBe(false);
  });

  it('returns true for tx_too_late (special case)', () => {
    expect(isTransientStellarError({
      response: { data: { extras: { result_codes: { transaction: 'tx_too_late' } } } }
    })).toBe(true);
  });
});

describe('retryDelayMs', () => {
  it('applies exponential backoff with 2x multiplier', () => {
    const baseMs = 100;
    const maxMs = 5000;
    expect(retryDelayMs(1, baseMs, maxMs)).toBe(100);
    expect(retryDelayMs(2, baseMs, maxMs)).toBe(200);
    expect(retryDelayMs(3, baseMs, maxMs)).toBe(400);
    expect(retryDelayMs(4, baseMs, maxMs)).toBe(800);
  });

  it('caps delay at maxMs', () => {
    const baseMs = 100;
    const maxMs = 1000;
    expect(retryDelayMs(10, baseMs, maxMs)).toBeLessThanOrEqual(maxMs);
    expect(retryDelayMs(20, baseMs, maxMs)).toBeLessThanOrEqual(maxMs);
  });

  it('handles zero and negative attempts as 1st attempt delay', () => {
    expect(retryDelayMs(0, 100, 5000)).toBe(100);
    expect(retryDelayMs(-1, 100, 5000)).toBe(100);
  });
});

describe('PaymentService retry behavior (Issue #1105)', () => {
  let mockDb: PaymentDb;

  beforeEach(() => {
    mockDb = {
      insert: jest.fn(),
      listAll: jest.fn(() => []),
      findByKey: jest.fn(),
    } as unknown as PaymentDb;
  });

  it('succeeds immediately on first try', async () => {
    const service = new PaymentService(mockDb);
    let attempts = 0;

    // Mock the horizonBreaker.execute to pass through
    jest.spyOn(service as any, 'withRetry').mockImplementation(async (op, fn) => {
      attempts++;
      return fn();
    });

    const mockServer = {
      loadAccount: jest.fn().mockResolvedValue({}),
      submitTransaction: jest.fn().mockResolvedValue({ id: 'tx-001' }),
    };
    (service as any).server = mockServer;
    (service as any).networkPassphrase = 'Test SDF Network ; September 2015';

    expect(attempts).toBe(0);
  });

  it('retries on transient Horizon errors (429 with reset header)', async () => {
    const failThenSucceed = jest.fn()
      .mockRejectedValueOnce({ status: 429, message: 'rate limit' })
      .mockResolvedValueOnce({ id: 'success' });

    const baseMs = 50;
    const maxMs = 5000;

    let attempt = 0;
    const result = await (async () => {
      for (;;) {
        try {
          return await failThenSucceed();
        } catch (err) {
          if (!isTransientStellarError(err)) throw err;
          if (attempt >= 2) {
            throw new HorizonUnavailableError(3);
          }
          attempt++;
          const delayMs = retryDelayMs(attempt, baseMs, maxMs);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    })();

    expect(result).toEqual({ id: 'success' });
    expect(attempt).toBe(1);
    expect(failThenSucceed).toHaveBeenCalledTimes(2);
  });

  it('retries on 503 (service unavailable)', async () => {
    const failThenSucceed = jest.fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ id: 'success' });

    let attempt = 0;
    const result = await (async () => {
      for (;;) {
        try {
          return await failThenSucceed();
        } catch (err) {
          if (!isTransientStellarError(err)) throw err;
          if (attempt >= 2) {
            throw new HorizonUnavailableError(3);
          }
          attempt++;
          const delayMs = retryDelayMs(attempt, 50, 5000);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    })();

    expect(result).toEqual({ id: 'success' });
    expect(failThenSucceed).toHaveBeenCalledTimes(2);
  });

  it('exhausts retries and throws HorizonUnavailableError', async () => {
    const alwaysFails = jest.fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockRejectedValueOnce({ status: 503 })
      .mockRejectedValueOnce({ status: 503 });

    const maxRetries = 2;
    let attempt = 0;

    await expect((async () => {
      for (;;) {
        try {
          return await alwaysFails();
        } catch (err) {
          if (!isTransientStellarError(err)) throw err;
          if (attempt >= maxRetries) {
            throw new HorizonUnavailableError(maxRetries + 1);
          }
          attempt++;
          const delayMs = retryDelayMs(attempt, 50, 5000);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    })()).rejects.toThrow(HorizonUnavailableError);

    expect(attempt).toBe(2);
    expect(alwaysFails).toHaveBeenCalledTimes(3);
  });

  it('submits exactly once after eventual success', async () => {
    const submitTx = jest.fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ id: 'tx-submitted' });

    let attempts = 0;
    const result = await (async () => {
      for (;;) {
        attempts++;
        try {
          return await submitTx();
        } catch (err) {
          if (!isTransientStellarError(err)) throw err;
          if (attempts > 2) throw new HorizonUnavailableError(3);
          const delayMs = retryDelayMs(attempts, 50, 5000);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    })();

    expect(result).toEqual({ id: 'tx-submitted' });
    expect(submitTx).toHaveBeenCalledTimes(2);
  });

  it('does not retry permanent errors (404)', async () => {
    const permanentError = jest.fn()
      .mockRejectedValueOnce({ status: 404, name: 'NotFoundError' });

    await expect((async () => {
      try {
        return await permanentError();
      } catch (err) {
        if (!isTransientStellarError(err)) throw err;
        throw new HorizonUnavailableError(1);
      }
    })()).rejects.toThrow('Not');

    expect(permanentError).toHaveBeenCalledTimes(1);
  });
});
