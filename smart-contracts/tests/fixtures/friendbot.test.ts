import { Keypair } from '@stellar/stellar-sdk';
import {
  createFundedAccount,
  fundAccount,
  fundWithFriendbot,
  resetFriendbotFundingCache,
  type FriendbotOptions,
} from './friendbot';

function httpError(status: number): Error & { response: { status: number } } {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status } });
}

function noSleep(): { sleep: jest.Mock; delays: number[] } {
  const delays: number[] = [];
  const sleep = jest.fn(async (ms: number) => {
    delays.push(ms);
  });
  return { sleep, delays };
}

describe('Friendbot funded-account fixture', () => {
  beforeEach(() => {
    resetFriendbotFundingCache();
  });

  it('retries transient failures with capped exponential backoff', async () => {
    const { sleep, delays } = noSleep();
    const request = jest
      .fn()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockRejectedValueOnce(httpError(503))
      .mockRejectedValueOnce(httpError(429))
      .mockRejectedValueOnce(httpError(504))
      .mockResolvedValueOnce({});
    const keypair = Keypair.random();
    const options: FriendbotOptions = {
      friendbotUrl: 'https://friendbot.test/',
      baseDelayMs: 100,
      maxDelayMs: 400,
      maxAttempts: 5,
      request,
      sleep,
    };

    const account = await fundAccount(keypair, options);

    expect(account).toEqual({ keypair, funded: true });
    expect(request).toHaveBeenCalledTimes(5);
    expect(request.mock.calls[0][0]).toBe(
      `https://friendbot.test/?addr=${encodeURIComponent(keypair.publicKey())}`,
    );
    expect(delays).toEqual([100, 200, 400, 400]);
  });

  it('passes the configured request timeout', async () => {
    const request = jest.fn().mockResolvedValue({});
    await fundWithFriendbot(Keypair.random().publicKey(), {
      timeoutMs: 1234,
      request,
      sleep: noSleep().sleep,
    });
    expect(request).toHaveBeenCalledWith(expect.any(String), { timeout: 1234 });
  });

  it('treats HTTP 400 as already funded and does not retry', async () => {
    const { sleep, delays } = noSleep();
    const request = jest.fn().mockRejectedValue(httpError(400));

    await expect(
      fundWithFriendbot(Keypair.random().publicKey(), {
        maxAttempts: 4,
        request,
        sleep,
      }),
    ).resolves.toBeUndefined();

    expect(request).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([]);
  });

  it('does not retry non-transient 4xx failures', async () => {
    const { sleep, delays } = noSleep();
    const request = jest.fn().mockRejectedValue(httpError(404));

    await expect(
      fundWithFriendbot(Keypair.random().publicKey(), {
        maxAttempts: 4,
        request,
        sleep,
      }),
    ).rejects.toThrow('HTTP 404');

    expect(request).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([]);
  });

  it('rejects after exhausting the retry budget', async () => {
    const { sleep, delays } = noSleep();
    const request = jest.fn().mockRejectedValue(httpError(500));

    await expect(
      fundWithFriendbot(Keypair.random().publicKey(), {
        maxAttempts: 3,
        baseDelayMs: 10,
        maxDelayMs: 15,
        request,
        sleep,
      }),
    ).rejects.toThrow('HTTP 500');

    expect(request).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([10, 15]);
  });

  it('memoizes addresses per run and avoids refunding on reuse', async () => {
    const { sleep } = noSleep();
    const request = jest.fn().mockResolvedValue({});
    const keypair = Keypair.random();
    const options = { request, sleep };

    const first = await fundAccount(keypair, options);
    const second = await fundAccount(keypair, options);
    await fundWithFriendbot(keypair.publicKey(), options);

    expect(first).toEqual({ keypair, funded: true });
    expect(second).toEqual({ keypair, funded: true });
    expect(request).toHaveBeenCalledTimes(1);

    resetFriendbotFundingCache();
    await fundAccount(keypair, options);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight request for concurrent calls to the same address', async () => {
    const { sleep } = noSleep();
    let resolveRequest: (value: unknown) => void = () => undefined;
    const request = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const publicKey = Keypair.random().publicKey();

    const first = fundWithFriendbot(publicKey, { request, sleep });
    const second = fundWithFriendbot(publicKey, { request, sleep });
    resolveRequest({});
    await Promise.all([first, second]);

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed funding attempt', async () => {
    const { sleep } = noSleep();
    const request = jest
      .fn()
      .mockRejectedValueOnce(httpError(404))
      .mockResolvedValueOnce({});
    const publicKey = Keypair.random().publicKey();

    await expect(
      fundWithFriendbot(publicKey, { maxAttempts: 1, request, sleep }),
    ).rejects.toThrow('HTTP 404');
    await expect(
      fundWithFriendbot(publicKey, { maxAttempts: 1, request, sleep }),
    ).resolves.toBeUndefined();

    expect(request).toHaveBeenCalledTimes(2);
  });

  it('createFundedAccount funds a fresh keypair and returns funded: true', async () => {
    const { sleep } = noSleep();
    const request = jest.fn().mockResolvedValue({});

    const account = await createFundedAccount({ request, sleep });

    expect(account.funded).toBe(true);
    expect(account.keypair).toBeInstanceOf(Keypair);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toContain(account.keypair.publicKey());
  });
});
