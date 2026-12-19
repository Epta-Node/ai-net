/**
 * Freighter vs manual secret-key connection (#1020).
 *
 * FreighterService is mocked wholesale, and so are the page-load probes, so
 * no test touches the real extension API.
 */
import { render, act, waitFor } from '@testing-library/react'
import { describe, test, expect, beforeEach, vi } from 'vitest'
import React from 'react'
import { Keypair, Networks } from '@stellar/stellar-sdk'
import { WalletProvider, useWallet } from './WalletContext'
import type { WalletContextValue } from './WalletContext'
import { WalletConnectionError } from '../services/freighter'
import { clearWalletSession } from '../services/walletSession'

const service = vi.hoisted(() => ({
  isInstalled: vi.fn<() => boolean>(),
  connect: vi.fn<() => Promise<string>>(),
  sign: vi.fn<(xdr: string) => Promise<string>>(),
  getNetwork: vi.fn<() => Promise<string>>(),
}))

const probes = vi.hoisted(() => ({
  isFreighterAvailable: vi.fn<() => Promise<boolean>>(),
  isFreighterAuthorized: vi.fn<() => Promise<boolean>>(),
  getFreighterNetwork: vi.fn<() => Promise<string | null>>(),
  expectedNetwork: vi.fn<() => string>(),
}))

vi.mock('../services/freighterService', () => ({ FreighterService: service }))
vi.mock('../services/freighter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/freighter')>()
  return { ...actual, ...probes }
})

const FREIGHTER_ADDRESS = Keypair.random().publicKey()

const Probe = React.forwardRef<WalletContextValue>((_, ref) => {
  const wallet = useWallet()
  React.useImperativeHandle(ref, () => wallet, [wallet])
  return null
})
Probe.displayName = 'Probe'

async function setup() {
  const ref = React.createRef<WalletContextValue>()
  render(
    <WalletProvider>
      <Probe ref={ref} />
    </WalletProvider>,
  )
  await waitFor(() => expect(ref.current?.autoReconnectSettled).toBe(true))
  return {
    get wallet() {
      return ref.current!
    },
  }
}

describe('WalletContext Freighter connection (#1020)', () => {
  beforeEach(() => {
    clearWalletSession()
    Object.values(service).forEach((fn) => fn.mockReset())
    probes.isFreighterAvailable.mockResolvedValue(true)
    probes.isFreighterAuthorized.mockResolvedValue(false)
    probes.getFreighterNetwork.mockResolvedValue(Networks.TESTNET)
    probes.expectedNetwork.mockReturnValue(Networks.TESTNET)
    service.connect.mockResolvedValue(FREIGHTER_ADDRESS)
    service.getNetwork.mockResolvedValue('TESTNET')
  })

  test('connectFreighter calls FreighterService.connect() and stores the key', async () => {
    const h = await setup()
    await act(() => h.wallet.connectFreighter())

    expect(service.connect).toHaveBeenCalledTimes(1)
    expect(h.wallet.publicKey).toBe(FREIGHTER_ADDRESS)
    expect(h.wallet.method).toBe('freighter')
    expect(h.wallet.network).toBe(Networks.TESTNET)
    // No local keypair exists on the Freighter path.
    expect(h.wallet.keypair).toBeNull()
  })

  test('a Freighter wallet on MAINNET is rejected with an error and not stored', async () => {
    service.getNetwork.mockResolvedValue('MAINNET')
    const h = await setup()

    await act(() =>
      expect(h.wallet.connectFreighter()).rejects.toMatchObject({ code: 'WRONG_NETWORK' }),
    )

    expect(h.wallet.connected).toBe(false)
    expect(h.wallet.publicKey).toBeNull()
    expect(h.wallet.error).toMatch(/Mainnet/)
  })

  test('connectManual imports a secret key', async () => {
    const kp = Keypair.random()
    const h = await setup()
    await act(() => h.wallet.connectManual(kp.secret()))

    expect(h.wallet.publicKey).toBe(kp.publicKey())
    expect(h.wallet.method).toBe('secret-key')
    expect(service.connect).not.toHaveBeenCalled()
  })

  test('switching from Freighter to a manual key updates method and replaces the key', async () => {
    const kp = Keypair.random()
    const h = await setup()
    await act(() => h.wallet.connectFreighter())
    expect(h.wallet.method).toBe('freighter')

    await act(() => h.wallet.connectManual(kp.secret()))

    expect(h.wallet.method).toBe('secret-key')
    expect(h.wallet.publicKey).toBe(kp.publicKey())
    expect(h.wallet.publicKey).not.toBe(FREIGHTER_ADDRESS)
  })

  test('a failed manual import after Freighter still clears the Freighter key', async () => {
    const h = await setup()
    await act(() => h.wallet.connectFreighter())

    await act(() => expect(h.wallet.connectManual('not-a-key')).rejects.toThrow())

    expect(h.wallet.publicKey).toBeNull()
    expect(h.wallet.method).toBeNull()
  })

  test('a declined Freighter popup leaves no error', async () => {
    service.connect.mockRejectedValue(new WalletConnectionError('REJECTED', 'User declined'))
    const h = await setup()

    await act(() =>
      expect(h.wallet.connectFreighter()).rejects.toBeInstanceOf(WalletConnectionError),
    )
    expect(h.wallet.error).toBeNull()
  })
})
