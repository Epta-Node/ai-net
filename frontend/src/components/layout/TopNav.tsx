import React, { useCallback, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useWallet, NETWORK_LABELS } from '../../context/WalletContext'
import { NotificationBell } from '../notifications/NotificationBell'
import { SUPPORTED_LANGUAGES } from '../../i18n/options'
import { NAV_ITEMS } from './navigation'
import type { SupportedLanguage } from '../../i18n/options'
import './TopNav.css'
import useTheme from '../../hooks/useTheme'
import { useWalletBalance } from '../../hooks/useWalletBalance'
import { useAnimatedCounter } from '../../hooks/useAnimatedCounter'
import { Sun, Moon, Monitor } from 'lucide-react'
import { ConnectWalletModal } from '../wallet/ConnectWalletModal'

interface TopNavProps {
  onMenuClick: () => void
  onToggleSidebar: () => void
  sidebarCollapsed: boolean
  isMobile: boolean
  isDrawerOpen?: boolean
}

/**
 * Presentation for each language in the switcher.
 *
 * Language names stay in their own language by convention, so they are not
 * translated. Typing this as a `Record<SupportedLanguage, ...>` makes the build
 * fail if a language is added to `SUPPORTED_LANGUAGES` without an entry here.
 */
const LANGUAGE_OPTIONS: Record<
  SupportedLanguage,
  { flag: string; nativeName: string; shortLabel: string }
> = {
  en: { flag: '🇬🇧', nativeName: 'English', shortLabel: 'EN' },
  zh: { flag: '🇨🇳', nativeName: '中文', shortLabel: '中文' },
  es: { flag: '🇪🇸', nativeName: 'Español', shortLabel: 'ES' },
}

/**
 * WCAG 2.5.3 (label in name): a speech-input user says what they see ("EN"),
 * so the accessible name must contain the visible label (#1024).
 */
function languageButtonName(action: string, visibleLabel: string): string {
  // Whole-word match for Latin labels ("en" inside "English" does not count);
  // CJK has no word breaks, so a substring is the right test there.
  const contains = /^[\x20-\x7e]+$/.test(visibleLabel)
    ? new RegExp(`\\b${visibleLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(action)
    : action.includes(visibleLabel)
  // Leading with the visible label is what WCAG recommends and what Axe checks.
  return contains ? action : `${visibleLabel}, ${action}`
}

const TopNav: React.FC<TopNavProps> = ({ 
  onMenuClick, 
  onToggleSidebar, 
  sidebarCollapsed, 
  isMobile,
  isDrawerOpen = false,
}) => {
  const { publicKey, connected, connecting, ready, connectionMethod, network, networkMismatch, disconnect } = useWallet()
  const [connectModalOpen, setConnectModalOpen] = useState(false)
  const closeConnectModal = useCallback(() => setConnectModalOpen(false), [])
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const { mode, setMode } = useTheme()

  const activeLanguage = (i18n.resolvedLanguage ?? 'en') as SupportedLanguage

  const { balanceXLM, isLoading: balanceLoading } = useWalletBalance(
    connected && ready && publicKey ? publicKey : null
  )
  const numericBalance = balanceXLM ? parseFloat(balanceXLM) || 0 : 0
  const animatedBalance = useAnimatedCounter(Math.round(numericBalance * 100)) / 100

  // The title mirrors the sidebar's labels via the shared nav config, so the
  // page heading and the highlighted nav entry can never disagree.
  const getTitle = () => {
    const path = location.pathname
    // The registry page gets a fuller heading than its terse nav label.
    if (path === '/agents') return t('nav.agentRegistry')

    const navItem = NAV_ITEMS.find((item) => item.path === path)
    if (navItem) return t(navItem.labelKey)

    if (path.startsWith('/tasks/')) return t('nav.taskMonitoring')
    return t('nav.dashboard')
  }

  // `GABC…XYZ` — four leading and three trailing characters. Anything shorter
  // is shown in full rather than truncated into something unreadable.
  const truncateKey = (key: string) => {
    if (key.length <= 10) return key
    return `${key.slice(0, 4)}...${key.slice(-3)}`
  }

  const networkLabel = network ? (NETWORK_LABELS[network] ?? network) : null

  return (
    <header className="top-nav" role="banner">
      <div className="nav-left">
        {isMobile ? (
          <button 
            className="hamburger"
            onClick={onMenuClick}
            aria-label={t('a11y.openNavigationMenu')}
            aria-expanded={isDrawerOpen}
          >
            <span></span>
            <span></span>
            <span></span>
          </button>
        ) : (
          <button 
            className="sidebar-toggle"
            onClick={onToggleSidebar}
            aria-label={sidebarCollapsed ? t('a11y.expandSidebar') : t('a11y.collapseSidebar')}
            aria-expanded={!sidebarCollapsed}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
              <path d="M3 5h14v2H3V5zm0 4h14v2H3V9zm0 4h14v2H3v-2z"/>
            </svg>
          </button>
        )}
        
        <div className="logo">
          <span>ai-net</span>
        </div>
        
        <h1 className="page-title" id="page-title">
          {getTitle()}
        </h1>
      </div>

      <div className="nav-right">
        <NotificationBell />

        {/* Theme toggle: cycles light -> dark -> system */}
        <button
          className="theme-toggle"
          onClick={() => {
            const next: Record<string, 'light' | 'dark' | 'system'> = { light: 'dark', dark: 'system', system: 'light' }
            setMode(next[mode])
          }}
          role="switch"
          aria-label={mode === 'light' ? 'Switch to dark or system theme' : mode === 'dark' ? 'Switch to system or light theme' : 'Switch to light or dark theme'}
          aria-checked={mode === 'dark' ? 'true' : mode === 'light' ? 'false' : 'mixed'}
          title={`Theme: ${mode}`}
        >
          {mode === 'light' ? <Sun size={16} /> : mode === 'dark' ? <Moon size={16} /> : <Monitor size={16} />}
        </button>

        <div
          className="language-switcher"
          id="language-switcher"
          role="group"
          aria-label={t('a11y.languageSwitcher')}
        >
          {SUPPORTED_LANGUAGES.map((language) => (
            <button
              key={language}
              type="button"
              id={`btn-lang-${language}`}
              className={`language-option ${language === activeLanguage ? 'active' : ''}`}
              onClick={() => { void i18n.changeLanguage(language) }}
              aria-pressed={language === activeLanguage}
              aria-label={languageButtonName(
                t('a11y.switchToLanguage', { language: LANGUAGE_OPTIONS[language].nativeName }),
                LANGUAGE_OPTIONS[language].shortLabel,
              )}
            >
              <span className="language-flag" aria-hidden="true">
                {LANGUAGE_OPTIONS[language].flag}
              </span>
              <span aria-hidden="true">{LANGUAGE_OPTIONS[language].shortLabel}</span>
            </button>
          ))}
        </div>
        {connected && publicKey ? (
          ready ? (
            <>
              <span
                className="wallet-chip connected"
                id="wallet-pubkey-display"
                title={publicKey}
                data-testid="wallet-pubkey"
              >
                {truncateKey(publicKey)}
              </span>
              <span
                className="wallet-chip connected"
                id="wallet-balance-display"
                data-testid="wallet-balance"
                title={balanceXLM ? `${balanceXLM} XLM` : 'Loading balance...'}
                style={{ fontSize: '11px', fontWeight: 600 }}
              >
                {balanceLoading && !balanceXLM ? '...' : `${animatedBalance.toFixed(2)} XLM`}
              </span>
              {networkLabel && (
                <span
                  className={`wallet-chip ${networkMismatch ? 'network-mismatch' : 'connected'}`}
                  id="wallet-network-badge"
                  data-testid="wallet-network-badge"
                  style={{ fontSize: '10px', padding: '2px 6px' }}
                  title={
                    networkMismatch
                      ? t('wallet.networkMismatchTitle')
                      : t('wallet.networkLabel', { network: networkLabel })
                  }
                >
                  {networkLabel}
                </span>
              )}
              {connectionMethod && (
                <span
                  className="wallet-chip connected"
                  style={{ fontSize: '10px', padding: '2px 6px' }}
                  data-testid="wallet-connection-method"
                >
                  {connectionMethod === 'freighter' ? t('wallet.freighter') : t('wallet.secretKey')}
                </span>
              )}
              <button
                className="disconnect-btn"
                onClick={disconnect}
                id="btn-disconnect"
              >
                {t('wallet.disconnect')}
              </button>
            </>
          ) : (
            <>
              <span className="wallet-chip connected awaiting-key" id="wallet-pubkey-display">
                {truncateKey(publicKey)}
              </span>
              <span className="wallet-chip" style={{ fontSize: '10px', padding: '2px 6px', background: 'var(--status-warning-surface-strong)', color: 'var(--status-warning-text)' }}>
                {t('wallet.reconnectRequired')}
              </span>
            </>
          )
        ) : (
          <>
            <span className="wallet-chip disconnected" id="wallet-pubkey-display">
              {connecting ? t('common.connecting') : t('wallet.notConnected')}
            </span>
            <button
              type="button"
              className="disconnect-btn"
              id="btn-open-connect-wallet"
              data-testid="open-connect-wallet"
              onClick={() => setConnectModalOpen(true)}
              disabled={connecting}
            >
              {t('wallet.connectWallet')}
            </button>
          </>
        )}
        <ConnectWalletModal open={connectModalOpen} onClose={closeConnectModal} />
      </div>
    </header>
  )
}

export default TopNav
