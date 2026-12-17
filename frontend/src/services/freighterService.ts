import { isBrowser } from '@stellar/freighter-api'
import { Networks } from '@stellar/stellar-sdk'
import {
  connectWithFreighter,
  getFreighterNetwork,
  signTransactionWithFreighter,
} from './freighter'

/**
 * Network name as Freighter reports it, normalised so `PUBLIC` reads as
 * `MAINNET`. Anything else (FUTURENET, STANDALONE, a custom network) passes
 * through unchanged.
 */
export type FreighterNetwork = 'TESTNET' | 'MAINNET' | string

declare global {
  interface Window {
    /** Set by the Freighter extension's content script when it is installed. */
    freighter?: boolean
  }
}

/**
 * Thin wrapper around `@stellar/freighter-api` (#1020).
 *
 * Every call the app makes to the extension goes through this object, so tests
 * can mock it in one place and CI never touches the real extension API. The
 * secret key never leaves Freighter: the app only ever sees the public key and
 * the signed transaction XDR.
 */
export const FreighterService = {
  /**
   * Whether the Freighter extension is present in this browser.
   *
   * Synchronous: the extension's content script sets `window.freighter` before
   * the page's scripts run, so this answers without a round trip to the
   * extension. `WalletContext` still runs the async `isConnected()` probe on
   * load for the authoritative answer.
   */
  isInstalled(): boolean {
    return isBrowser && typeof window !== 'undefined' && window.freighter === true
  },

  /**
   * Ask Freighter for access and return the active account's public key.
   * Rejects with {@link WalletConnectionError} (`REJECTED` when the user
   * declined, `NOT_INSTALLED` when the extension is missing).
   */
  connect(): Promise<string> {
    return connectWithFreighter()
  },

  /**
   * Sign a transaction envelope (base64 XDR) inside Freighter and return the
   * signed XDR. The app is testnet-first, so the testnet passphrase is pinned:
   * Freighter refuses to sign if the user has switched it to another network.
   */
  sign(xdr: string, address?: string): Promise<string> {
    return signTransactionWithFreighter(xdr, address)
  },

  /**
   * The network Freighter is currently switched to: `TESTNET`, `MAINNET`
   * (Freighter's `PUBLIC`), another network's name, or `UNKNOWN` when the
   * extension does not answer.
   */
  async getNetwork(): Promise<FreighterNetwork> {
    const network = await getFreighterNetwork()
    switch (network) {
      case Networks.TESTNET:
        return 'TESTNET'
      case Networks.PUBLIC:
        return 'MAINNET'
      case Networks.FUTURENET:
        return 'FUTURENET'
      case Networks.SANDBOX:
        return 'STANDALONE'
      default:
        return 'UNKNOWN'
    }
  },
}

export type FreighterServiceType = typeof FreighterService
