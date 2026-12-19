/**
 * FreighterService (#1020). Every `@stellar/freighter-api` call is mocked:
 * CI never talks to a real extension.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const api = vi.hoisted(() => ({
  isConnected: vi.fn(),
  isAllowed: vi.fn(),
  requestAccess: vi.fn(),
  signTransaction: vi.fn(),
  getNetwork: vi.fn(),
}))

vi.mock('@stellar/freighter-api', () => ({ ...api, isBrowser: true }))

import { FreighterService } from './freighterService'
import { NETWORK_PASSPHRASE, WalletConnectionError } from './freighter'

const ADDRESS = 'GBRPYHIL2CI3WHZDTOOQFC6EB4PSQUMACTUN4QE2LBNVQWSRUCF6XX2H'

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
})

afterEach(() => {
  delete window.freighter
})

describe('FreighterService.isInstalled', () => {
  it('is true when the extension has flagged itself on window', () => {
    window.freighter = true
    expect(FreighterService.isInstalled()).toBe(true)
  })

  it('is false without the extension', () => {
    expect(FreighterService.isInstalled()).toBe(false)
  })
})

describe('FreighterService.connect', () => {
  it('calls requestAccess() and returns the public key', async () => {
    api.isConnected.mockResolvedValue({ isConnected: true })
    api.requestAccess.mockResolvedValue({ address: ADDRESS })

    await expect(FreighterService.connect()).resolves.toBe(ADDRESS)
    expect(api.requestAccess).toHaveBeenCalledTimes(1)
  })

  it('rejects with NOT_INSTALLED when the extension is missing', async () => {
    api.isConnected.mockResolvedValue({ isConnected: false })

    const err = await FreighterService.connect().catch((e) => e)
    expect(err).toBeInstanceOf(WalletConnectionError)
    expect(err.code).toBe('NOT_INSTALLED')
    expect(api.requestAccess).not.toHaveBeenCalled()
  })

  it('rejects with REJECTED when the user declines', async () => {
    api.isConnected.mockResolvedValue({ isConnected: true })
    api.requestAccess.mockResolvedValue({
      address: '',
      error: { code: -4, message: 'The user rejected this request.' },
    })

    const err = await FreighterService.connect().catch((e) => e)
    expect(err).toBeInstanceOf(WalletConnectionError)
    expect(err.isRejection).toBe(true)
  })
})

describe('FreighterService.sign', () => {
  it('signs through Freighter on the testnet passphrase', async () => {
    api.signTransaction.mockResolvedValue({ signedTxXdr: 'SIGNED', signerAddress: ADDRESS })

    await expect(FreighterService.sign('UNSIGNED', ADDRESS)).resolves.toBe('SIGNED')
    expect(api.signTransaction).toHaveBeenCalledWith('UNSIGNED', {
      networkPassphrase: NETWORK_PASSPHRASE,
      address: ADDRESS,
    })
  })

  it('surfaces a Freighter signing error', async () => {
    api.signTransaction.mockResolvedValue({
      signedTxXdr: '',
      signerAddress: '',
      error: { code: -4, message: 'User declined' },
    })

    await expect(FreighterService.sign('UNSIGNED')).rejects.toThrow('User declined')
  })
})

describe('FreighterService.getNetwork', () => {
  beforeEach(() => {
    api.isConnected.mockResolvedValue({ isConnected: true })
  })

  it.each([
    ['Test SDF Network ; September 2015', 'TESTNET'],
    ['Public Global Stellar Network ; September 2015', 'MAINNET'],
    ['Test SDF Future Network ; October 2022', 'FUTURENET'],
  ])('maps %s to %s', async (passphrase, expected) => {
    api.getNetwork.mockResolvedValue({ network: passphrase, networkPassphrase: passphrase })
    await expect(FreighterService.getNetwork()).resolves.toBe(expected)
  })

  it('reports UNKNOWN when Freighter errors', async () => {
    api.getNetwork.mockResolvedValue({ network: '', networkPassphrase: '', error: { code: -1, message: 'x' } })
    await expect(FreighterService.getNetwork()).resolves.toBe('UNKNOWN')
  })
})
