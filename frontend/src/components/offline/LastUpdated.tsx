import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock } from 'lucide-react'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { useCacheStatus } from '../../hooks/useCacheStatus'
import { isStale } from '../../services/offlineCache'

export interface LastUpdatedProps {
  /** Which cached responses this view is built from. Must be stable. */
  match: (key: string) => boolean
}

/** Whole minutes between `updatedAt` and `now`, never negative. */
export function minutesAgo(updatedAt: number, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - updatedAt) / 60_000))
}

/**
 * "Last updated X minutes ago" for data that may be served from the offline
 * cache (#1023). Shown while offline or once cached data has been used in this
 * view. After reconnecting, the background refresh resets it to "just now".
 */
export function LastUpdated({ match }: LastUpdatedProps) {
  const { t } = useTranslation()
  const online = useOnlineStatus()
  const { updatedAt, hasUsedCache } = useCacheStatus(match)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  // Re-anchor "now" whenever the underlying timestamp changes.
  useEffect(() => {
    setNow(Date.now())
  }, [updatedAt])

  if (updatedAt === null || (online && !hasUsedCache)) return null

  const minutes = minutesAgo(updatedAt, now)
  const label =
    minutes === 0 ? t('offline.lastUpdatedJustNow') : t('offline.lastUpdated', { count: minutes })

  return (
    <span
      data-testid="last-updated"
      data-stale={isStale({ updatedAt }, now) || undefined}
      className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]"
    >
      <Clock size={12} aria-hidden="true" />
      {label}
    </span>
  )
}

export default LastUpdated
