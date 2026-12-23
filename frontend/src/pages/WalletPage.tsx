import React, { useMemo } from 'react'
import { useTranslation, Trans } from 'react-i18next'
import { QRCodeSVG } from 'qrcode.react'
import WidgetErrorBoundary from '../components/common/WidgetErrorBoundary'
import { Wallet, ExternalLink } from 'lucide-react'
import { useWallet } from '../context/WalletContext'
import { useWalletBalance } from '../hooks/useWalletBalance'
import { useToast } from '../hooks/useToast'
import { useTransactionHistory } from '../hooks/useTransactionHistory'
import { SendXLMForm } from '../components/wallet/SendXLMForm'
import { PaymentChart } from '../components/wallet/PaymentChart'
import { TransactionTable } from '../components/wallet/TransactionTable'
import { ExportButton } from '../components/wallet/ExportButton'
import { WalletWizard } from '../components/wallet/WalletWizard'
import { WalletConnectPanel } from '../components/wallet/WalletConnectPanel'
import { NetworkMismatchBanner } from '../components/wallet/NetworkMismatchBanner'
import { LoadingStatus, Skeleton, SkeletonAvatar, SkeletonCard, SkeletonText } from '../components/common/Skeleton'
import CopyButton from '../components/common/CopyButton'
import styles from './WalletPage.module.css'
import { formatNumber, formatXlm } from '../utils/format'

const STELLAR_EXPLORER = 'https://stellar.expert/explorer/testnet'

/**
 * Context-aware skeleton that mirrors the connected wallet layout so there is
 * no layout shift between the loading and loaded states.
 */
export function WalletPageSkeleton() {
  const { t } = useTranslation()

  return (
    <LoadingStatus className={styles.page} data-testid="wallet-page-skeleton" label={t('a11y.loadingWallet')}>
      <div className={styles.header}>
        <h1 className={styles.title}>
          <Wallet size={24} />
          {t('nav.wallet')}
        </h1>
      </div>

      <div className={styles.balanceCardSkeleton}>
        <div className={styles.balanceSkeletonSection}>
          <Skeleton width="10rem" height="0.75rem" />
          <Skeleton width="14rem" height="2rem" />
        </div>
        <div className={styles.publicKeySkeleton}>
          <SkeletonAvatar size={116} data-testid="wallet-qr-skeleton" />
          <div className={styles.publicKeySkeletonDetails}>
            <Skeleton width="6rem" height="0.75rem" />
            <Skeleton width="16rem" height="1.25rem" />
            <Skeleton variant="pill" width="10rem" height="1.25rem" />
          </div>
        </div>
      </div>

      <div className={styles.contentGrid}>
        <SkeletonCard className={styles.panelSkeleton}>
          <SkeletonText lines={4} />
        </SkeletonCard>
        <SkeletonCard className={styles.panelSkeleton}>
          <SkeletonText lines={3} />
        </SkeletonCard>
      </div>
    </LoadingStatus>
  )
}

function WalletPage() {
  const { t, i18n } = useTranslation()
  const { publicKey, connected, ready, connectionMethod, disconnect, hasCompletedWizard } = useWallet()
  const {
    balance,
    balances,
    loading: balanceLoading,
    error: balanceError,
    lastUpdatedAt,
    isRefreshing,
    updatedSecondsAgo,
  } = useWalletBalance(publicKey)
  const { showToast } = useToast()
  const { transactions, loading: txLoading, error: txError } = useTransactionHistory(publicKey)
  const [secretInput, setSecretInput] = React.useState('')
  const [connectError, setConnectError] = React.useState<string | null>(null)
  const [connecting, setConnecting] = React.useState(false)
  const { connectSecretKey } = useWallet()

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setConnecting(true)
    setConnectError(null)
    try {
      await connectSecretKey(secretInput.trim())
      setSecretInput('')
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : t('wallet.failedToConnect'))
    } finally {
      setConnecting(false)
    }
  }

  const connectionMethodLabel = connectionMethod === 'freighter' ? t('wallet.freighter') : t('wallet.secretKey')

  const balanceDisplay = useMemo(() => {
    if (balanceLoading) {
      return <div className={styles.balanceSkeleton} aria-busy="true" />
    }
    if (balanceError && !lastUpdatedAt) {
      return <span className={styles.balanceError}>—</span>
    }
    return (
      <span className={styles.balanceAmount}>
        {formatXlm(parseFloat(balance) || 0, i18n.language)}{' '}
        <span className={styles.balanceLabel}>XLM</span>
      </span>
    )
  }, [balance, balanceLoading, balanceError, lastUpdatedAt, i18n.language])

  const balanceChips = useMemo(() => {
    const tokenBalances = balances.filter((entry) => entry.asset_type !== 'native')
    if (balanceLoading) {
      return <div className={styles.balanceChips} aria-busy="true"><Skeleton variant="pill" width="7rem" height="1.75rem" /></div>
    }
    const chips = balances.map((entry) => {
      const code = entry.asset_type === 'native' ? 'XLM' : (entry.asset_code ?? '')
      return (
        <span
          key={code}
          className={`${styles.balanceChip} ${entry.asset_type === 'native' ? styles.balanceChipNative : ''}`}
          title={t('a11y.balanceChip', { code })}
        >
          <span className={styles.balanceChipAmount} aria-label={`${parseFloat(entry.balance)} ${code}`}>
            {formatNumber(parseFloat(entry.balance) || 0, i18n.language, { maximumFractionDigits: 7 })}
          </span>
          <span className={styles.balanceChipCode}>{code}</span>
        </span>
      )
    })
    if (chips.length > 1 && tokenBalances.length > 0) {
      return (
        <div className={styles.tokensSection}>
          <p className={styles.tokensHeading}>{t('wallet.tokens.heading')}</p>
          <div className={styles.balanceChips}>{chips}</div>
        </div>
      )
    }
    if (chips.length > 0) {
      return <div className={styles.balanceChips}>{chips}</div>
    }
    return null
  }, [balances, balanceLoading, t])

  if (!hasCompletedWizard) {
    return (
      <div className={styles.page}>
        <WalletWizard />
      </div>
    )
  }

  if (!connected || !publicKey) {
    return (
      <div className={styles.page}>
        <div className={styles.header}>
          <h1 className={styles.title}>
            <Wallet size={24} />
            {t('nav.wallet')}
          </h1>
          <p className={styles.subtitle}>{t('wallet.connectSubtitle')}</p>
        </div>

        <WalletConnectPanel />
      </div>
    )
  }

  // Reconnect prompt: wallet was previously connected via secret key but
  // keypair is lost after page refresh (Keypair is not JSON-serializable).
  if (!ready && connectionMethod === 'secret-key') {
    return (
      <div className={styles.page}>
        <div className={styles.header}>
          <h1 className={styles.title}>
            <Wallet size={24} />
            {t('nav.wallet')}
          </h1>
          <p className={styles.subtitle}>{t('wallet.reconnectSubtitle')}</p>
        </div>

        <NetworkMismatchBanner />

        <div className={styles.reconnectCard}>
          <p className={styles.reconnectInfo}>
            <Trans i18nKey="wallet.reconnectInfo" components={[<strong key="method" />]} />
          </p>
          {publicKey && (
            <p className={styles.reconnectPubkey}>
              {t('wallet.publicKey')}: <code>{publicKey}</code>
            </p>
          )}
          <form onSubmit={handleConnect}>
            <label className={styles.fieldLabel} htmlFor="reconnect-secret-key">
              {t('wallet.secretKeyLabel')}
            </label>
            <input
              id="reconnect-secret-key"
              className={styles.secretInput}
              type="password"
              placeholder="SABCD...5678"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              aria-describedby="reconnect-error"
            />
            {connectError && (
              <p id="reconnect-error" className={styles.error} role="alert">
                {connectError}
              </p>
            )}
            <div className={styles.reconnectActions}>
              <button
                type="submit"
                className={styles.connectButton}
                disabled={connecting || !secretInput.trim()}
              >
                {connecting ? t('common.connecting') : t('wallet.reconnect')}
              </button>
              <button
                type="button"
                className={styles.disconnectButton}
                onClick={disconnect}
              >
                {t('wallet.disconnect')}
              </button>
            </div>
          </form>
        </div>
      </div>
    )
  }

  // Initial balance fetch: show the dedicated page skeleton instead of
  // partially-populated content so there is no layout shift on load.
  if (balanceLoading) {
    return <WalletPageSkeleton />
  }

  return (
      <div className={styles.page}>
        <div className={styles.header}>
          <h1 className={styles.title}>
            <Wallet size={24} />
            {t('nav.wallet')}
          </h1>
        </div>

        <NetworkMismatchBanner />

        {/* Balance Card */}
        <div className={styles.balanceCard}>
        <div className={styles.balanceSection}>
          <p className={styles.balanceTitle}>{t('wallet.availableBalance')}</p>
          {balanceDisplay}
          {lastUpdatedAt && (
            <p
              className={styles.lastUpdatedText}
              data-testid="balance-last-updated"
              style={{ fontSize: '0.75rem', color: 'var(--text-muted, #888)', marginTop: '4px' }}
            >
              {t('wallet.updatedSecondsAgo', { seconds: updatedSecondsAgo ?? 0 })}
              {isRefreshing && <span role="status" aria-label={t('wallet.refreshing')} className={styles.refreshingIndicator}> · {t('wallet.refreshing')}</span>}
            </p>
          )}
        </div>

        {balanceChips}

        <div className={styles.publicKeySection}>
          <div className={styles.qrCode}>
            <WidgetErrorBoundary label="Wallet QR code">
              <QRCodeSVG value={publicKey} size={100} level="M" />
            </WidgetErrorBoundary>
          </div>
          <div className={styles.addressSection}>
            <p className={styles.addressLabel}>{t('wallet.publicKey')}</p>
            <div className={styles.addressRow}>
              <code className={styles.address}>
                {publicKey.slice(0, 8)}...{publicKey.slice(-8)}
              </code>
              <CopyButton
                text={publicKey}
                label=""
                copiedLabel=""
                iconSize={16}
                aria-label={t('a11y.copyPublicKey')}
                style={{ background: 'var(--white-alpha-15)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 'var(--radius-md)', width: '32px', height: '32px', padding: '0', justifyContent: 'center' }}
                onCopy={() => showToast(t('wallet.copyAddress'), 'success')}
              />
              <a
                href={`${STELLAR_EXPLORER}/account/${publicKey}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.iconButton}
                title={t('a11y.viewOnStellarExplorer')}
                aria-label={t('a11y.viewOnStellarExplorer')}
              >
                <ExternalLink size={16} />
              </a>
            </div>
            <span className={styles.connectionBadge}>
              {t('wallet.connectedVia', { method: connectionMethodLabel })}
            </span>
          </div>
        </div>

        <div className={styles.actions}>
          <button className={styles.disconnectButton} onClick={disconnect}>
            {t('wallet.disconnect')}
          </button>
        </div>
      </div>

      {/* Main content grid */}
      <div className={styles.contentGrid}>
        <div className={styles.sendSection}>
          <SendXLMForm />
        </div>
        <div className={styles.historySection}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
            <ExportButton transactions={transactions} />
          </div>
          <PaymentChart transactions={transactions} />
          <TransactionTable
            transactions={transactions}
            loading={txLoading}
            publicKey={publicKey}
          />
          {txError && (
            <p className={styles.error} role="alert">
              {t('wallet.txHistoryError', { error: txError })}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

export default WalletPage
