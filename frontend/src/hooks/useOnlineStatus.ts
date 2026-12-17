import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

const getSnapshot = () => navigator.onLine
// Server rendering has no network status; assume online.
const getServerSnapshot = () => true

/**
 * `navigator.onLine`, kept current through the `online` / `offline` events
 * (#1023). The events fire synchronously when the browser's state flips, so
 * anything reading this re-renders immediately.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** Tooltip/i18n key shared by every action that is disabled while offline. */
export const OFFLINE_UNAVAILABLE_KEY = 'offline.notAvailable'
