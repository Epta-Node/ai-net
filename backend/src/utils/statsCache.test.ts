import { StatsCache } from './statsCache';
import type { StatsResponse } from '../types/stats';

function makeStats(overrides: Partial<StatsResponse> = {}): StatsResponse {
  return {
    totalAgents: 1,
    totalTasks: 1,
    totalXLMTransacted: 0,
    uptimePercent: 100,
    tasksLast24h: [],
    xlmLast24h: [],
    tasksLast7d: [],
    xlmLast7d: [],
    cost: {
      tasks: 0,
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      overBudgetTasks: 0,
      costLast7d: [],
    },
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('StatsCache', () => {
  it('caches the first result for the TTL and avoids duplicate computation', async () => {
    let calls = 0;
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => 1_000,
      computeStats: async () => {
        calls += 1;
        return {
          totalAgents: 1,
          totalTasks: 1,
          totalXLMTransacted: 0,
          uptimePercent: 100,
          tasksLast24h: [],
          xlmLast24h: [],
          tasksLast7d: [],
          xlmLast7d: [],
          cost: {
            tasks: 0,
            calls: 0,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            costUsd: 0,
            overBudgetTasks: 0,
            costLast7d: []
          }
        };
      }
    });

    const first = await cache.get();
    const second = await cache.get();

    expect(calls).toBe(1);
    expect(first).toEqual(second);
  });

  it('invalidates after TTL and recomputes on the next request', async () => {
    let calls = 0;
    let now = 1_000;
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => now,
      computeStats: async () => {
        calls += 1;
        return {
          totalAgents: 1,
          totalTasks: 1,
          totalXLMTransacted: 0,
          uptimePercent: 100,
          tasksLast24h: [],
          xlmLast24h: [],
          tasksLast7d: [],
          xlmLast7d: [],
          cost: {
            tasks: 0,
            calls: 0,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            costUsd: 0,
            overBudgetTasks: 0,
            costLast7d: []
          }
        };
      }
    });

    await cache.get();
    now += 70_000;
    await cache.get();

    expect(calls).toBe(2);
  });

  it('serves requests inside the TTL from cache and misses at the TTL boundary', async () => {
    let now = 1_000;
    let calls = 0;
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => now,
      computeStats: async () => {
        calls += 1;
        return makeStats({ totalAgents: calls });
      },
    });

    const first = await cache.get();

    // 59_999 ms later is still inside the 60 s TTL: no recompute.
    now += 59_999;
    const second = await cache.get();
    expect(calls).toBe(1);
    expect(second).toBe(first);

    // Exactly at the TTL the cache entry expires and a fresh recompute runs.
    now += 1;
    const third = await cache.get();
    expect(calls).toBe(2);
    expect(third.totalAgents).toBe(2);
  });

  it('coalesces concurrent misses into a single recompute', async () => {
    let now = 1_000;
    let calls = 0;
    const pending = deferred<StatsResponse>();
    const computeStats = jest.fn(() => {
      calls += 1;
      return pending.promise;
    });
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => now,
      computeStats,
    });

    // Two callers arrive while the cache is cold. The first starts the
    // recompute; the second must join the in-flight promise instead of
    // issuing a second database query.
    const first = cache.get();
    const second = cache.get();

    expect(calls).toBe(1);
    expect(computeStats).toHaveBeenCalledTimes(1);

    const resolved = makeStats({ totalAgents: 7 });
    pending.resolve(resolved);

    await expect(Promise.all([first, second])).resolves.toEqual([resolved, resolved]);
    expect(calls).toBe(1);
    expect(await cache.get()).toBe(resolved);
  });

  it('does not cache a failed computation and retries on the next request', async () => {
    let calls = 0;
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => 1_000,
      computeStats: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient stats failure');
        return makeStats({ totalTasks: 5 });
      },
    });

    await expect(cache.get()).rejects.toThrow('transient stats failure');
    const recovered = await cache.get();

    expect(calls).toBe(2);
    expect(recovered.totalTasks).toBe(5);
  });

  it('invalidate() forces the next request to recompute', async () => {
    let calls = 0;
    const cache = new StatsCache({
      ttlMs: 60_000,
      now: () => 1_000,
      computeStats: async () => {
        calls += 1;
        return makeStats({ totalAgents: calls });
      },
    });

    await cache.get();
    cache.invalidate();
    const refreshed = await cache.get();

    expect(calls).toBe(2);
    expect(refreshed.totalAgents).toBe(2);
  });
});
