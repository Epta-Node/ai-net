import { useEffect } from 'react'
import { refreshStaleCache } from '../services/backgroundSync'

/**
 * Refresh the offline cache as soon as the connection returns (#1023).
 *
 * The `online` event fires the moment the browser regains connectivity, and
 * the refresh starts on that same tick, well inside the 5-second budget.
 * Mounted once, in AppShell.
 */
export function useBackgroundSync(): void {
  useEffect(() => {
    const onOnline = () => {
      void refreshStaleCache()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])
}
