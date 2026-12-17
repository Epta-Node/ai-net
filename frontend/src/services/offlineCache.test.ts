/**
 * Offline cache, API fallback and reconnect sync (#1023). `idb` is replaced by
 * an in-memory store: jsdom has no IndexedDB.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = vi.hoisted(() => new Map<string, { key: string; data: unknown; updatedAt: number }>())
vi.mock('idb', () => ({
  openDB: vi.fn(async () => ({
    get: async (_s: string, key: string) => store.get(key),
    put: async (_s: string, value: { key: string; data: unknown; updatedAt: number }) => {
      store.set(value.key, value)
    },
    getAll: async () => [...store.values()],
  })),
}))

import {
  CACHE_EVENT,
  STALE_AFTER_MS,
  isCacheablePath,
  isStale,
  readCache,
  writeCache,
  keysNeedingRefresh,
  __resetOfflineCacheForTests,
  type CacheEventDetail,
} from './offlineCache'
import { apiClient, ApiError } from './api'
import { refreshStaleCache, OFFLINE_SYNC_EVENT } from './backgroundSync'

const setOnline = (value: boolean) =>
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value })

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let events: CacheEventDetail[]
const onEvent = (e: Event) => events.push((e as CustomEvent<CacheEventDetail>).detail)

beforeEach(() => {
  store.clear()
  // offlineCache treats a missing IndexedDB as "disabled"; the mocked idb
  // stands in for the real one.
  vi.stubGlobal('indexedDB', {})
  __resetOfflineCacheForTests()
  events = []
  window.addEventListener(CACHE_EVENT, onEvent)
  setOnline(true)
})

afterEach(() => {
  window.removeEventListener(CACHE_EVENT, onEvent)
  vi.unstubAllGlobals()
  setOnline(true)
})

describe('cache keys and staleness', () => {
  it.each([
    ['/api/agents?limit=100', true],
    ['/api/stats/stats', true],
    ['/api/tasks/abc', true],
    ['/api/wallets/GABC/tasks?limit=20', true],
    ['/api/agents/a1/reputation', false],
    ['/api/agent-watchdog/alerts', false],
  ])('%s cacheable: %s', (path, expected) => {
    expect(isCacheablePath(path)).toBe(expected)
  })

  it('treats entries older than 15 minutes as stale', () => {
    const now = 1_000_000_000
    expect(isStale({ updatedAt: now - STALE_AFTER_MS }, now)).toBe(false)
    expect(isStale({ updatedAt: now - STALE_AFTER_MS - 1 }, now)).toBe(true)
  })
})

describe('apiClient.get with the offline cache', () => {
  it('writes successful responses to IndexedDB', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ totalAgents: 3 })))
    await expect(apiClient.get('/api/stats/stats')).resolves.toEqual({ totalAgents: 3 })
    await vi.waitFor(async () =>
      expect((await readCache('/api/stats/stats'))?.data).toEqual({ totalAgents: 3 }),
    )
    expect(events.at(-1)).toMatchObject({ key: '/api/stats/stats', fromCache: false })
  })

  it('serves the cached copy when offline, without touching the network', async () => {
    await writeCache('/api/agents?limit=100', { data: { items: ['cached'] } }, 1234)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    setOnline(false)

    await expect(apiClient.get('/api/agents?limit=100')).resolves.toEqual({ data: { items: ['cached'] } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(events.at(-1)).toMatchObject({ key: '/api/agents?limit=100', fromCache: true, updatedAt: 1234 })
  })

  it('falls back to the cache when the request fails at the network level', async () => {
    await writeCache('/api/stats/stats', { totalAgents: 1 }, 99)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))

    await expect(apiClient.get('/api/stats/stats')).resolves.toEqual({ totalAgents: 1 })
  })

  it('never masks an HTTP error with cached data', async () => {
    await writeCache('/api/stats/stats', { totalAgents: 1 }, 99)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ message: 'nope' }, 404)))

    await expect(apiClient.get('/api/stats/stats')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('reconnect sync', () => {
  it('re-fetches stale entries and those served from cache while offline', async () => {
    const now = Date.now()
    await writeCache('/api/stats/stats', { v: 'old' }, now - STALE_AFTER_MS - 1000)
    await writeCache('/api/agents?limit=100', { v: 'fresh' }, now)
    await writeCache('/api/tasks/t1', { v: 'fresh' }, now)

    // /api/tasks/t1 is used while offline, so it must be refreshed too.
    setOnline(false)
    await apiClient.get('/api/tasks/t1')
    setOnline(true)

    expect((await keysNeedingRefresh(now)).sort()).toEqual(['/api/stats/stats', '/api/tasks/t1'])

    const fetcher = vi.fn(async (key: string) => writeCache(key, { v: 'new' }))
    const synced = vi.fn()
    window.addEventListener(OFFLINE_SYNC_EVENT, synced)
    const keys = await refreshStaleCache(fetcher)
    window.removeEventListener(OFFLINE_SYNC_EVENT, synced)

    expect(keys.sort()).toEqual(['/api/stats/stats', '/api/tasks/t1'])
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(synced).toHaveBeenCalledTimes(1)
    expect(await keysNeedingRefresh()).toEqual([])
  })
})
