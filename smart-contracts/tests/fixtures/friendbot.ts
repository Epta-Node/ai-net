/**
 * Funded-account fixture helper for Stellar testnet integration suites.
 *
 * Issue #1167 — shared Friendbot funding with retry-safe, capped backoff and
 * per-run address memoization so a keypair is never refunded twice in one run.
 *
 * ```ts
 * import { createFundedAccount } from './fixtures';
 *
 * const { keypair, funded } = await createFundedAccount();
 * expect(funded).toBe(true);
 * ```
 */

import axios from 'axios';
import { Keypair } from '@stellar/stellar-sdk';

export const DEFAULT_FRIENDBOT_URL = 'https://friendbot.stellar.org/';
export const DEFAULT_FUNDING_TIMEOUT_MS = 30_000;
export const DEFAULT_FUNDING_MAX_ATTEMPTS = 5;
export const DEFAULT_FUNDING_BASE_DELAY_MS = 500;
export const DEFAULT_FUNDING_MAX_DELAY_MS = 8_000;

export interface FundedAccount {
  keypair: Keypair;
  funded: true;
}

export interface FriendbotOptions {
  /** Friendbot base URL. Defaults to `https://friendbot.stellar.org/`. */
  friendbotUrl?: string;
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Total attempts, including the initial request. */
  maxAttempts?: number;
  /** Backoff delay before the first retry; doubles each retry. */
  baseDelayMs?: number;
  /** Ceiling for the exponential backoff delay. */
  maxDelayMs?: number;
  /** Injection point for tests; defaults to `axios.get`. */
  request?: (url: string, config: { timeout: number }) => Promise<unknown>;
  /** Injection point for tests; defaults to `setTimeout`. */
  sleep?: (ms: number) => Promise<void>;
}

const fundedAddresses = new Map<string, Promise<void>>();

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Clear the per-run funding cache.
 *
 * Exposed for unit tests that need isolated memoization state; production
 * suites should leave the run-wide cache intact.
 */
export function resetFriendbotFundingCache(): void {
  fundedAddresses.clear();
}

interface ErrorLike {
  response?: { status?: number };
  message?: string;
  code?: string;
}

function statusOf(error: unknown): number | undefined {
  return (error as ErrorLike | null)?.response?.status;
}

/** Friendbot answers HTTP 400 when the account already exists/funded. */
function isAlreadyFundedError(error: unknown): boolean {
  return statusOf(error) === 400;
}

/** Network failures, timeouts, 408, 429 and 5xx are safe to retry. */
function isTransientFundingError(error: unknown): boolean {
  const status = statusOf(error);
  if (status === undefined) return true;
  return status === 408 || status === 429 || status >= 500;
}

async function requestFunding(
  publicKey: string,
  options: Required<
    Pick<FriendbotOptions, 'friendbotUrl' | 'timeoutMs' | 'maxAttempts' | 'baseDelayMs' | 'maxDelayMs'>
  > &
    Pick<FriendbotOptions, 'request' | 'sleep'>,
): Promise<void> {
  const request = options.request ?? ((url, config) => axios.get(url, config));
  const sleep = options.sleep ?? defaultSleep;
  const url = `${options.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`;

  let lastError: unknown;
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      await request(url, { timeout: options.timeoutMs });
      return;
    } catch (error) {
      if (isAlreadyFundedError(error)) {
        return;
      }
      lastError = error;
      if (!isTransientFundingError(error) || attempt === options.maxAttempts) {
        throw error;
      }
      const delay = Math.min(
        options.maxDelayMs,
        options.baseDelayMs * 2 ** (attempt - 1),
      );
      await sleep(delay);
    }
  }
  throw lastError;
}

/**
 * Fund `publicKey` through Friendbot. Calls for the same address are memoized
 * for the lifetime of the test run: the first call performs funding (with
 * retries), later calls resolve without another HTTP request.
 */
export async function fundWithFriendbot(
  publicKey: string,
  options: FriendbotOptions = {},
): Promise<void> {
  const existing = fundedAddresses.get(publicKey);
  if (existing) return existing;

  const resolved = {
    friendbotUrl: options.friendbotUrl ?? DEFAULT_FRIENDBOT_URL,
    timeoutMs: options.timeoutMs ?? DEFAULT_FUNDING_TIMEOUT_MS,
    maxAttempts: options.maxAttempts ?? DEFAULT_FUNDING_MAX_ATTEMPTS,
    baseDelayMs: options.baseDelayMs ?? DEFAULT_FUNDING_BASE_DELAY_MS,
    maxDelayMs: options.maxDelayMs ?? DEFAULT_FUNDING_MAX_DELAY_MS,
    request: options.request,
    sleep: options.sleep,
  };

  const pending = requestFunding(publicKey, resolved).catch((error) => {
    // Do not cache failures; a later caller may retry the address.
    fundedAddresses.delete(publicKey);
    throw error;
  });
  fundedAddresses.set(publicKey, pending);
  return pending;
}

/** Fund an existing keypair and return it with `funded: true`. */
export async function fundAccount(
  keypair: Keypair,
  options: FriendbotOptions = {},
): Promise<FundedAccount> {
  await fundWithFriendbot(keypair.publicKey(), options);
  return { keypair, funded: true };
}

/** Create a fresh keypair, fund it via Friendbot, and return `{ keypair, funded: true }`. */
export async function createFundedAccount(
  options: FriendbotOptions = {},
): Promise<FundedAccount> {
  const keypair = Keypair.random();
  return fundAccount(keypair, options);
}

/**
 * Create a random keypair without touching the network.
 *
 * Used by mocked suites that only need deterministic-shaped account objects.
 */
export function createTestKeypair(): Keypair {
  return Keypair.random();
}
