/** The part of `virtual:pwa-register` this app uses. */
export interface PwaRegisterModule {
  registerSW: (options?: { immediate?: boolean }) => unknown
}

export interface RegisterServiceWorkerOptions {
  /** `import.meta.env.PROD` at the call site. */
  isProduction: boolean
  /** Loads `virtual:pwa-register` (injected so it can be stubbed in tests). */
  load: () => Promise<PwaRegisterModule>
}

/**
 * Register the vite-plugin-pwa service worker (#1023), in production builds
 * only.
 *
 * Development keeps MSW's mock service worker in sole control of the page, and
 * a caching worker there would serve stale bundles across reloads. Returns
 * whether registration was attempted.
 */
export async function registerServiceWorker({
  isProduction,
  load,
}: RegisterServiceWorkerOptions): Promise<boolean> {
  if (!isProduction) return false
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const { registerSW } = await load()
    registerSW({ immediate: true })
    return true
  } catch (err) {
    console.warn('Service worker registration failed', err)
    return false
  }
}
