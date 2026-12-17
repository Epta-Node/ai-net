/**
 * ConnectWalletModal (#1020). The wallet context and FreighterService are
 * mocked, so no extension API is touched.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Networks } from '@stellar/stellar-sdk'
import { ConnectWalletModal, FREIGHTER_INSTALL_URL } from './ConnectWalletModal'
import { useWallet } from '../../context/WalletContext'
import { WalletConnectionError } from '../../services/freighter'

const service = vi.hoisted(() => ({
  isInstalled: vi.fn(() => false),
  connect: vi.fn(),
  sign: vi.fn(),
  getNetwork: vi.fn(),
}))

vi.mock('../../services/freighterService', () => ({ FreighterService: service }))
vi.mock('../../context/WalletContext', () => ({ useWallet: vi.fn() }))

const connectFreighter = vi.fn()
const connectManual = vi.fn()

function mockWallet(overrides: Record<string, unknown> = {}) {
  vi.mocked(useWallet).mockReturnValue({
    connectFreighter,
    connectManual,
    connecting: false,
    freighterAvailable: true,
    expectedNetwork: Networks.TESTNET,
    ...overrides,
  } as unknown as ReturnType<typeof useWallet>)
}

beforeEach(() => {
  connectFreighter.mockReset().mockResolvedValue(undefined)
  connectManual.mockReset().mockResolvedValue(undefined)
  service.isInstalled.mockReturnValue(false)
  mockWallet()
})

describe('ConnectWalletModal', () => {
  it('renders nothing when closed', () => {
    render(<ConnectWalletModal open={false} onClose={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('connects with Freighter and closes', async () => {
    const onClose = vi.fn()
    render(<ConnectWalletModal open onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'Connect with Freighter' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(connectFreighter).toHaveBeenCalledTimes(1)
  })

  it('shows the error (e.g. Mainnet) and stays open when Freighter connection is aborted', async () => {
    const onClose = vi.fn()
    connectFreighter.mockRejectedValue(
      new WalletConnectionError('WRONG_NETWORK', 'Freighter is set to Mainnet.'),
    )
    render(<ConnectWalletModal open onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'Connect with Freighter' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Freighter is set to Mainnet.')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('renders the install CTA when Freighter is not installed', () => {
    mockWallet({ freighterAvailable: false })
    render(<ConnectWalletModal open onClose={vi.fn()} />)

    expect(screen.getByTestId('freighter-install-cta')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Install Freighter' })).toHaveAttribute(
      'href',
      FREIGHTER_INSTALL_URL,
    )
    expect(screen.queryByRole('button', { name: 'Connect with Freighter' })).toBeNull()
  })

  it('keeps manual import collapsed under Advanced until expanded', () => {
    render(<ConnectWalletModal open onClose={vi.fn()} />)

    const toggle = screen.getByRole('button', { name: 'Advanced: Import Secret Key' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Stellar Secret Key')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Stellar Secret Key')).toBeInTheDocument()
  })

  it('can still connect with a manual secret key', async () => {
    const onClose = vi.fn()
    render(<ConnectWalletModal open onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'Advanced: Import Secret Key' }))
    fireEvent.change(screen.getByLabelText('Stellar Secret Key'), { target: { value: 'SSECRET' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect with Secret Key' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(connectManual).toHaveBeenCalledWith('SSECRET')
  })

  it('closes on Escape and from the labelled close button', () => {
    const onClose = vi.fn()
    render(<ConnectWalletModal open onClose={onClose} />)

    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Close wallet dialog' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
