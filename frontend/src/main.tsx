import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { i18nReady } from './i18n'
import { isMockingEnabled } from './mocks/enabled'
import './styles/global.css'
import { registerServiceWorker } from './pwa/registerServiceWorker'

async function prepareApp() {
  // Wait for i18next before the first render so the UI never paints raw
  // translation keys.
  await i18nReady

  // Opt in explicitly with `npm run dev:mock` (VITE_MSW_ENABLED=true). The
  // `!PROD` guard is folded at build time so Rollup removes the dynamic import
  // and MSW never ships in production; `scripts/check-no-msw.mjs` verifies it.
  if (!import.meta.env.PROD && isMockingEnabled(import.meta.env)) {
    try {
      const { worker } = await import('./mocks/browser')
      await worker.start({
        onUnhandledRequest: 'bypass',
        serviceWorker: {
          url: '/mockServiceWorker.js',
        }
      })
    } catch (e) {
      console.warn('MSW failed to start', e)
    }
  }
}

// Offline support (#1023): the service worker is registered in production
// builds only. The dynamic import keeps the registration code out of dev.
void registerServiceWorker({
  isProduction: import.meta.env.PROD,
  load: () => import('virtual:pwa-register'),
})

prepareApp().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
