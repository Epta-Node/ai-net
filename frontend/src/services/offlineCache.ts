import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

/**
 * IndexedDB cache behind the read-only offline mode (#1023).
 *
 * Successful responses for the read endpoints the app needs offline (agents,
 * stats, tasks) are written here keyed by request path. When the network is
 * unavailable the API client answers from this store instead, and the UI shows
 * how old the data is.
 *
 * Every function degrades to a no-op when IndexedDB is unavailable (private
 * browsing in some browsers, jsdom in unit tests): offline support is an
 * enhancement, never a reason for a request to fail.
 */

/** Entries older than this are stale and are re-fetched when back online. */
export const STALE_AFTER_MS = 15 * 60 * 1000

/** Window event fired whenever an entry is written or served from cache. */
export const CACHE_EVENT = 'ai-net:offline-cache'

export interface CacheEntry<T = unknown> {
  key: string
  data: T
  /** When the data was last fetched successfully from the network (ms epoch). */
  updatedAt: number
}

export interface CacheEventDetail<T = unknown> {
  key: string
  data: T
  updatedAt: number
  /** True when the data came from IndexedDB, false when fresh from the network. */
  fromCache: boolean
}

interface OfflineDB extends DBSchema {
  responses: {
    key: string
    value: CacheEntry
  }
}

const DB_NAME = 'ai-net-offline'
const STORE = 'responses'

/**
 * Read endpoints cached for offline use. `/api/wallets/:address/tasks` is the
 * task list the history page actually reads; `/api/tasks` covers task details.
 */
const CACHEABLE = [/^\/api\/agents(\?|$)/, /^\/api\/stats(\/|\?|$)/, /^\/api\/tasks(\/|\?|$)/, /^\/api\/wallets\/[^/]+\/tasks(\?|$)/]

export function isCacheablePath(path: string): boolean {
  return CACHEABLE.some((re) => re.test(path))
}

export function isStale(entry: Pick<CacheEntry, 'updatedAt'>, now: number = Date.now()): boolean {
  return now - entry.updatedAt > STALE_AFTER_MS
}

let dbPromise: Promise<IDBPDatabase<OfflineDB> | null> | null = null

function db(): Promise<IDBPDatabase<OfflineDB> | null> {
  if (!dbPromise) {
    dbPromise =
      typeof indexedDB === 'undefined'
        ? Promise.resolve(null)
        : openDB<OfflineDB>(DB_NAME, 1, {
            upgrade(database) {
              if (!database.objectStoreNames.contains(STORE)) {
                database.createObjectStore(STORE, { keyPath: 'key' })
              }
            },
          }).catch(() => null)
  }
  return dbPromise
}

/** Paths answered from the cache during the current offline period. */
const servedFromCache = new Set<string>()

function emit<T>(detail: CacheEventDetail<T>): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<CacheEventDetail<T>>(CACHE_EVENT, { detail }))
}

export async function readCache<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const database = await db()
    const entry = database ? await database.get(STORE, key) : undefined
    return (entry as CacheEntry<T> | undefined) ?? null
  } catch {
    return null
  }
}

/** Store a fresh network response and tell listeners it is current. */
export async function writeCache<T>(key: string, data: T, now: number = Date.now()): Promise<void> {
  servedFromCache.delete(key)
  emit<T>({ key, data, updatedAt: now, fromCache: false })
  try {
    const database = await db()
    await database?.put(STORE, { key, data, updatedAt: now })
  } catch {
    /* Quota exceeded or storage unavailable: the response is still returned. */
  }
}

/** Record that `entry` was used in place of a network response. */
export function markServedFromCache<T>(entry: CacheEntry<T>): void {
  servedFromCache.add(entry.key)
  emit<T>({ key: entry.key, data: entry.data, updatedAt: entry.updatedAt, fromCache: true })
}

export async function listCacheEntries(): Promise<CacheEntry[]> {
  try {
    const database = await db()
    return database ? await database.getAll(STORE) : []
  } catch {
    return []
  }
}

/**
 * Keys to re-fetch once the connection is back: everything older than
 * {@link STALE_AFTER_MS}, plus everything shown from the cache while offline.
 */
export async function keysNeedingRefresh(now: number = Date.now()): Promise<string[]> {
  const entries = await listCacheEntries()
  const keys = new Set(servedFromCache)
  for (const entry of entries) {
    if (isStale(entry, now)) keys.add(entry.key)
  }
  return [...keys]
}

/** Test hook: forget in-memory state and the DB handle. */
export function __resetOfflineCacheForTests(): void {
  servedFromCache.clear()
  dbPromise = null
}
