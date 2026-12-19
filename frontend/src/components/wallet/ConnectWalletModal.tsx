import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Networks } from '@stellar/stellar-sdk'
import { X } from 'lucide-react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useWallet } from '../../context/WalletContext'
import { FreighterService } from '../../services/freighterService'
import { WalletConnectionError } from '../../services/freighter'

export const FREIGHTER_INSTALL_URL = 'https://freighter.app'

export interface ConnectWalletModalProps {
  open: boolean
  onClose: () => void
}

/**
 * Wallet connection dialog (#1020).
 *
 * "Connect with Freighter" is the primary path: the secret key never leaves the
 * extension. Manual secret-key import is still available, but collapsed under
 * "Advanced" so it is not the first thing a user reaches for. When Freighter is
 * missing, the primary section becomes an install call to action instead.
 */
export function ConnectWalletModal({ open, onClose }: ConnectWalletModalProps) {
  const { t } = useTranslation()
  const { connectFreighter, connectManual, connecting, freighterAvailable, expectedNetwork } =
    useWallet()
  const ref = useFocusTrap<HTMLDivElement>(open)
  const titleId = useId()
  const advancedId = useId()
  const errorId = useId()

  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [secretKey, setSecretKey] = useState('')
  const [freighterError, setFreighterError] = useState<string | null>(null)
  const [manualError, setManualError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setAdvancedOpen(false)
      setSecretKey('')
      setFreighterError(null)
      setManualError(null)
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const freighterInstalled = freighterAvailable || FreighterService.isInstalled()
  const manualAllowed = expectedNetwork === Networks.TESTNET

  const handleFreighter = async () => {
    setFreighterError(null)
    try {
      await connectFreighter()
      onClose()
    } catch (err) {
      // A declined popup is the user's choice, not an error worth a banner.
      if (err instanceof WalletConnectionError && err.isRejection) return
      setFreighterError(
        err instanceof Error
          ? err.message
          : t('wallet.failedToConnectFreighter', { defaultValue: 'Failed to connect Freighter.' }),
      )
    }
  }

  const handleManual = async (event: React.FormEvent) => {
    event.preventDefault()
    setManualError(null)
    try {
      await connectManual(secretKey)
      setSecretKey('')
      onClose()
    } catch (err) {
      setManualError(
        err instanceof Error
          ? err.message
          : t('wallet.failedToConnect', { defaultValue: 'Failed to connect.' }),
      )
    }
  }

  return createPortal(
    <div
      className="connect-wallet-backdrop"
      data-testid="connect-wallet-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        background: 'var(--surface-scrim)',
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="connect-wallet-modal"
        style={{
          position: 'relative',
          width: 'min(440px, calc(100vw - 32px))',
          padding: 'var(--space-5, 24px)',
          background: 'var(--surface-elevated)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-primary)',
          borderRadius: 12,
          display: 'grid',
          gap: 'var(--space-4, 16px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: '1.125rem' }}>
            {t('wallet.connectModal.title', { defaultValue: 'Connect a wallet' })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('wallet.connectModal.close', { defaultValue: 'Close wallet dialog' })}
            className="focus-visible:ring-2"
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <section aria-label={t('wallet.connectWithFreighter', { defaultValue: 'Connect with Freighter' })}>
          {freighterInstalled ? (
            <>
              <button
                type="button"
                data-testid="connect-freighter"
                onClick={handleFreighter}
                disabled={connecting}
                style={{ width: '100%' }}
              >
                {connecting
                  ? t('common.connecting', { defaultValue: 'Connecting…' })
                  : t('wallet.connectWithFreighter', { defaultValue: 'Connect with Freighter' })}
              </button>
              {freighterError && (
                <p role="alert" data-testid="connect-freighter-error" style={{ color: 'var(--status-danger-text)' }}>
                  {freighterError}
                </p>
              )}
            </>
          ) : (
            <div data-testid="freighter-install-cta">
              <p style={{ margin: '0 0 8px' }}>
                {t('wallet.connectModal.notInstalled', {
                  defaultValue:
                    'Freighter is not installed. It keeps your secret key inside the extension, so this app never sees it.',
                })}
              </p>
              <a href={FREIGHTER_INSTALL_URL} target="_blank" rel="noopener noreferrer">
                {t('wallet.installFreighter', { defaultValue: 'Install Freighter' })}
              </a>
            </div>
          )}
        </section>

        <section>
          <button
            type="button"
            aria-expanded={advancedOpen}
            aria-controls={advancedId}
            data-testid="toggle-advanced-import"
            onClick={() => setAdvancedOpen((v) => !v)}
            style={{ background: 'none', border: 'none', color: 'inherit', padding: 0, cursor: 'pointer', textDecoration: 'underline' }}
          >
            {t('wallet.connectModal.advanced', { defaultValue: 'Advanced: Import Secret Key' })}
          </button>
          {advancedOpen && (
            <div id={advancedId} style={{ marginTop: 12 }}>
              {manualAllowed ? (
                <form onSubmit={handleManual} style={{ display: 'grid', gap: 8 }}>
                  <label htmlFor={`${advancedId}-input`}>
                    {t('wallet.secretKeyLabel', { defaultValue: 'Stellar Secret Key' })}
                  </label>
                  <input
                    id={`${advancedId}-input`}
                    data-testid="manual-secret-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={secretKey}
                    onChange={(e) => setSecretKey(e.target.value)}
                    aria-invalid={!!manualError}
                    aria-describedby={manualError ? errorId : undefined}
                  />
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                    {t('wallet.securityWarning', {
                      defaultValue:
                        'Your secret key is never stored in the browser. You will need to re-enter it after refreshing the page.',
                    })}
                  </p>
                  {manualError && (
                    <p id={errorId} role="alert" style={{ color: 'var(--status-danger-text)', margin: 0 }}>
                      {manualError}
                    </p>
                  )}
                  <button type="submit" data-testid="connect-manual" disabled={connecting || !secretKey.trim()}>
                    {t('wallet.connectWithSecretKey', { defaultValue: 'Connect with Secret Key' })}
                  </button>
                </form>
              ) : (
                <p style={{ margin: 0 }}>
                  {t('wallet.connectModal.manualTestnetOnly', {
                    defaultValue: 'Secret key import is only available on testnet. Use Freighter instead.',
                  })}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>,
    document.body,
  )
}

export default ConnectWalletModal
