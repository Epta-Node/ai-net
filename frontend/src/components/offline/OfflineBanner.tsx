import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff, X } from 'lucide-react'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'

export const OFFLINE_BANNER_DISMISSED_KEY = 'ai-net:offline-banner-dismissed'

function readDismissed(): boolean {
  try {
    return sessionStorage.getItem(OFFLINE_BANNER_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Yellow banner shown while the browser is offline (#1023). It renders on the
 * `offline` event itself, so it appears immediately. Dismissing it hides it
 * for the rest of the browser session (sessionStorage).
 */
export function OfflineBanner() {
  const { t } = useTranslation()
  const online = useOnlineStatus()
  const [dismissed, setDismissed] = useState(readDismissed)

  if (online || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      sessionStorage.setItem(OFFLINE_BANNER_DISMISSED_KEY, '1')
    } catch {
      /* storage unavailable: dismissal lasts until reload */
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
      className="flex items-center gap-2 rounded-lg px-3 py-2 mb-3 text-sm"
      style={{
        background: 'var(--status-warning-surface, #fef3c7)',
        border: '1px solid var(--status-warning-border, #f59e0b)',
        color: 'var(--status-warning-text, #78350f)',
      }}
    >
      <WifiOff size={16} aria-hidden="true" />
      <span className="flex-1">{t('offline.banner')}</span>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('offline.dismiss')}
        className="rounded p-1 focus-visible:ring-2"
        style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
}

export default OfflineBanner
