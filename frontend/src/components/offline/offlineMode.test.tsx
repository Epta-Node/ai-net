/**
 * Offline mode UI (#1023): banner, "Last updated" indicator, actions disabled
 * offline, reconnect sync timing, and production-only SW registration.
 */
import { render, screen, act, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { OfflineBanner, OFFLINE_BANNER_DISMISSED_KEY } from './OfflineBanner'
import { LastUpdated, minutesAgo } from './LastUpdated'
import Sidebar from '../layout/Sidebar'
import { CACHE_EVENT, type CacheEventDetail } from '../../services/offlineCache'
import { registerServiceWorker } from '../../pwa/registerServiceWorker'

const sync = vi.hoisted(() => ({ refreshStaleCache: vi.fn(async () => []) }))
vi.mock('../../services/backgroundSync', () => ({ ...sync, OFFLINE_SYNC_EVENT: 'ai-net:offline-sync' }))
import { useBackgroundSync } from '../../hooks/useBackgroundSync'

let online = true
Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })

function goOffline() {
  online = false
  window.dispatchEvent(new Event('offline'))
}
function goOnline() {
  online = true
  window.dispatchEvent(new Event('online'))
}
function cacheEvent(detail: CacheEventDetail) {
  window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail }))
}

beforeEach(() => {
  online = true
  sessionStorage.clear()
  sync.refreshStaleCache.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('OfflineBanner', () => {
  it('appears as soon as the browser goes offline and hides when back online', () => {
    render(<OfflineBanner />)
    expect(screen.queryByTestId('offline-banner')).toBeNull()

    act(goOffline)
    // Synchronous on the event: well inside the 500ms budget.
    expect(screen.getByTestId('offline-banner')).toBeInTheDocument()

    act(goOnline)
    expect(screen.queryByTestId('offline-banner')).toBeNull()
  })

  it('stays dismissed for the rest of the session', () => {
    online = false
    const { unmount } = render(<OfflineBanner />)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss offline notice' }))
    expect(screen.queryByTestId('offline-banner')).toBeNull()
    expect(sessionStorage.getItem(OFFLINE_BANNER_DISMISSED_KEY)).toBe('1')

    unmount()
    render(<OfflineBanner />)
    expect(screen.queryByTestId('offline-banner')).toBeNull()
  })
})

describe('LastUpdated', () => {
  const match = (key: string) => key === '/api/agents?limit=100'

  it('computes whole minutes', () => {
    expect(minutesAgo(0, 59_999)).toBe(0)
    expect(minutesAgo(0, 7 * 60_000 + 5)).toBe(7)
  })

  it('shows how old cached data is, then resets after the reconnect refresh', () => {
    render(<LastUpdated match={match} />)
    expect(screen.queryByTestId('last-updated')).toBeNull()

    act(goOffline)
    act(() =>
      cacheEvent({ key: '/api/agents?limit=100', data: {}, updatedAt: Date.now() - 7 * 60_000, fromCache: true }),
    )
    expect(screen.getByTestId('last-updated')).toHaveTextContent('Last updated 7 minutes ago')

    act(goOnline)
    act(() => cacheEvent({ key: '/api/agents?limit=100', data: {}, updatedAt: Date.now(), fromCache: false }))
    expect(screen.getByTestId('last-updated')).toHaveTextContent('Last updated just now')
  })

  it('ignores other keys and stays hidden while online with fresh data', () => {
    render(<LastUpdated match={match} />)
    act(() => cacheEvent({ key: '/api/stats/stats', data: {}, updatedAt: 1, fromCache: true }))
    act(() => cacheEvent({ key: '/api/agents?limit=100', data: {}, updatedAt: Date.now(), fromCache: false }))
    expect(screen.queryByTestId('last-updated')).toBeNull()
  })
})

describe('New Task while offline', () => {
  it('is disabled with a "Not available offline" tooltip', () => {
    const onNavigate = vi.fn()
    render(<Sidebar collapsed={false} currentPath="/dashboard" onNavigate={onNavigate} />)
    const newTask = () => screen.getByRole('button', { name: /new task/i })

    expect(newTask()).not.toHaveAttribute('aria-disabled')

    act(goOffline)
    expect(newTask()).toHaveAttribute('aria-disabled', 'true')
    expect(newTask()).toHaveAttribute('title', 'Not available offline')
    fireEvent.click(newTask())
    expect(onNavigate).not.toHaveBeenCalled()

    // Read-only destinations stay usable.
    fireEvent.click(screen.getByRole('button', { name: /agents/i }))
    expect(onNavigate).toHaveBeenCalledWith('/agents')
  })
})

describe('useBackgroundSync', () => {
  it('refreshes the cache within 5s of coming back online', () => {
    vi.useFakeTimers()
    renderHook(() => useBackgroundSync())
    act(goOffline)
    expect(sync.refreshStaleCache).not.toHaveBeenCalled()

    act(goOnline)
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(sync.refreshStaleCache).toHaveBeenCalledTimes(1)
  })
})

describe('registerServiceWorker', () => {
  const swNavigator = () =>
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {} })

  it('does nothing outside production builds', async () => {
    swNavigator()
    const load = vi.fn()
    await expect(registerServiceWorker({ isProduction: false, load })).resolves.toBe(false)
    expect(load).not.toHaveBeenCalled()
  })

  it('registers immediately in production', async () => {
    swNavigator()
    const registerSW = vi.fn()
    await expect(
      registerServiceWorker({ isProduction: true, load: async () => ({ registerSW }) }),
    ).resolves.toBe(true)
    expect(registerSW).toHaveBeenCalledWith({ immediate: true })
  })
})
