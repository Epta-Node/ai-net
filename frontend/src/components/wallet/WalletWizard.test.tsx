import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Networks } from '@stellar/stellar-sdk'
import { WalletWizard } from './WalletWizard'
import * as WalletContext from '../../context/WalletContext'
import * as WalletBalanceHook from '../../hooks/useWalletBalance'
import '@testing-library/jest-dom'

// Mock framer-motion to avoid animation delays in tests
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
}))

// Mock toast hook
const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))
vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({ showToast }),
}))

// Mock navigator.clipboard
Object.assign(navigator, {
  clipboard: {
    writeText: vi.fn().mockImplementation(() => Promise.resolve()),
  },
})

describe('WalletWizard', () => {
  const mockCompleteWizard = vi.fn()
  const mockConnectFreighter = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(WalletContext, 'useWallet').mockReturnValue({
      publicKey: null,
      keypair: null,
      connected: false,
      connecting: false,
      ready: false,
      network: null,
      expectedNetwork: Networks.TESTNET,
      networkMismatch: false,
      connectionMethod: null,
      method: null,
      freighterAvailable: true,
      error: null,
      connect: vi.fn(),
      connectFreighter: mockConnectFreighter,
      connectSecretKey: vi.fn(),
      connectManual: vi.fn(),
      disconnect: vi.fn(),
      hasCompletedWizard: false,
      completeWizard: mockCompleteWizard,
      autoReconnectSettled: true,
    })
    
    vi.spyOn(WalletBalanceHook, 'useWalletBalance').mockReturnValue({
      balance: '0',
      balances: [],
      loading: false,
      error: null,
    })
  })

  it('renders step 1 initially', () => {
    render(<WalletWizard />)
    expect(screen.getByText('Welcome to AI Net')).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  })

  it('can navigate to step 2 and back to step 1', () => {
    render(<WalletWizard />)
    
    // Go to step 2
    fireEvent.click(screen.getByText('Get Started'))
    expect(screen.getByText('Install Freighter Wallet')).toBeInTheDocument()
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument()
    
    // Go back to step 1
    fireEvent.click(screen.getByText('Back'))
    expect(screen.getByText('Welcome to AI Net')).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  })

  it('can skip the wizard', () => {
    render(<WalletWizard />)
    fireEvent.click(screen.getByText('Skip for now'))
    expect(mockCompleteWizard).toHaveBeenCalledTimes(1)
  })

  it('connects wallet on step 3', async () => {
    render(<WalletWizard />)
    
    // Go to step 2
    fireEvent.click(screen.getByText('Get Started'))
    // Go to step 3
    fireEvent.click(screen.getByText('Continue'))
    
    expect(screen.getByText('Connect Wallet')).toBeInTheDocument()
    
    const connectBtn = screen.getByText('Connect with Freighter')
    
    mockConnectFreighter.mockResolvedValueOnce(undefined)
    fireEvent.click(connectBtn)
    
    expect(mockConnectFreighter).toHaveBeenCalledTimes(1)
    
    await waitFor(() => {
      expect(screen.getByText('Fund Your Account')).toBeInTheDocument()
    })
  })

  it('can finish setup on step 4', () => {
    vi.spyOn(WalletContext, 'useWallet').mockReturnValue({
      publicKey: 'GA123',
      keypair: null,
      connected: true,
      connecting: false,
      ready: true,
      network: Networks.TESTNET,
      expectedNetwork: Networks.TESTNET,
      networkMismatch: false,
      connectionMethod: 'freighter',
      method: 'freighter',
      freighterAvailable: true,
      error: null,
      connect: vi.fn(),
      connectFreighter: mockConnectFreighter,
      connectSecretKey: vi.fn(),
      connectManual: vi.fn(),
      disconnect: vi.fn(),
      hasCompletedWizard: false,
      completeWizard: mockCompleteWizard,
      autoReconnectSettled: true,
    })
    
    render(<WalletWizard />)
    
    // Go to step 2
    fireEvent.click(screen.getByText('Get Started'))
    // Go to step 3
    fireEvent.click(screen.getByText('Continue'))
    // Go to step 4 (Continue is enabled now since connected is true)
    fireEvent.click(screen.getByText('Continue'))
    
    expect(screen.getByText('Fund Your Account')).toBeInTheDocument()
    
    fireEvent.click(screen.getByText('Finish Setup'))
    expect(mockCompleteWizard).toHaveBeenCalledTimes(1)
  })

  it('copies the connected wallet address to clipboard and shows a toast', async () => {
    vi.spyOn(WalletContext, 'useWallet').mockReturnValue({
      publicKey: 'GA1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      keypair: null,
      connected: true,
      connecting: false,
      ready: true,
      network: Networks.TESTNET,
      expectedNetwork: Networks.TESTNET,
      networkMismatch: false,
      connectionMethod: 'freighter',
      method: 'freighter',
      freighterAvailable: true,
      error: null,
      connect: vi.fn(),
      connectFreighter: mockConnectFreighter,
      connectSecretKey: vi.fn(),
      connectManual: vi.fn(),
      disconnect: vi.fn(),
      hasCompletedWizard: false,
      completeWizard: mockCompleteWizard,
      autoReconnectSettled: true,
    })

    render(<WalletWizard />)

    // Navigate to step 3 where the connected address is displayed
    fireEvent.click(screen.getByText('Get Started'))
    fireEvent.click(screen.getByText('Continue'))

    expect(screen.getByText('Connected Address:')).toBeInTheDocument()
    expect(screen.getByText('GA1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('copy-button'))

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('GA1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ')
      expect(showToast).toHaveBeenCalledWith('Wallet address copied to clipboard', 'success')
    })
  })
})
