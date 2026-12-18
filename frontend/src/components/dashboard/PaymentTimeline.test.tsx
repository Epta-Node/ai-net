import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PaymentTimeline } from './PaymentTimeline';
import type { PaymentEvent } from '../../types/api';

const events: PaymentEvent[] = [
  {
    amount: '2.5',
    direction: 'out',
    counterparty: 'Agent B',
    timestamp: '2026-06-02T10:00:00Z',
    txHash: 'release-hash',
    memo: 'Payment released',
  },
  {
    amount: '1.25',
    direction: 'out',
    counterparty: 'Agent A',
    timestamp: '2026-06-01T10:00:00Z',
    txHash: '',
    memo: 'Payment locked',
  },
];

describe('PaymentTimeline', () => {
  it('renders events in chronological order and links released payments to their transaction', () => {
    render(<PaymentTimeline events={events} />);
    const entries = screen.getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('1.25 XLM');
    expect(entries[1]).toHaveTextContent('2.5 XLM');
    expect(within(entries[0]).queryByRole('link')).not.toBeInTheDocument();
    expect(within(entries[1]).getByRole('link', { name: /Stellar Expert/i })).toHaveAttribute(
      'href',
      'https://stellar.expert/explorer/testnet/tx/release-hash'
    );
    expect(events[0].txHash).toBe('release-hash');
  });

  it('renders an empty state without a list', () => {
    render(<PaymentTimeline events={[]} />);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
