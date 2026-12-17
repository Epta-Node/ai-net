import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { StatusChip, getStatusColor, getStatusLabel } from './StatusChip';

describe('StatusChip', () => {
  it('renders a status chip with the correct text', () => {
    render(<StatusChip status="active" data-testid="chip" />);
    expect(screen.getByTestId('chip')).toHaveTextContent('Active');
  });

  it('renders all task statuses with correct styling', () => {
    const statuses = ['queued', 'running', 'completed', 'failed'] as const;
    statuses.forEach((status) => {
      render(<StatusChip status={status} data-testid={`chip-${status}`} />);
      const chip = screen.getByTestId(`chip-${status}`);
      expect(chip).toBeInTheDocument();
      expect(chip).toHaveStyle('border: 1px solid');
    });
  });

  it('renders all node statuses', () => {
    const statuses = ['pending', 'running', 'completed', 'failed'] as const;
    statuses.forEach((status) => {
      render(<StatusChip status={status} data-testid={`node-${status}`} />);
      const chip = screen.getByTestId(`node-${status}`);
      expect(chip).toBeInTheDocument();
    });
  });

  it('renders all agent statuses', () => {
    const statuses = ['active', 'inactive', 'online', 'offline'] as const;
    statuses.forEach((status) => {
      render(<StatusChip status={status} data-testid={`agent-${status}`} />);
      const chip = screen.getByTestId(`agent-${status}`);
      expect(chip).toBeInTheDocument();
    });
  });

  it('renders unknown status with fallback styling', () => {
    render(<StatusChip status="unknown" data-testid="unknown-chip" />);
    expect(screen.getByTestId('unknown-chip')).toHaveTextContent('unknown');
  });

  it('applies custom className', () => {
    render(<StatusChip status="active" className="custom-class" data-testid="chip" />);
    expect(screen.getByTestId('chip')).toHaveClass('custom-class');
  });

  it('applies custom style', () => {
    render(
      <StatusChip
        status="active"
        style={{ opacity: 0.5 }}
        data-testid="chip"
      />
    );
    expect(screen.getByTestId('chip')).toHaveStyle({ opacity: '0.5' });
  });
});

describe('getStatusColor', () => {
  it('returns correct color for known statuses', () => {
    expect(getStatusColor('active')).toBe('#6EE7B7');
    expect(getStatusColor('failed')).toBe('#FCA5A5');
    expect(getStatusColor('running')).toBe('#67E8F9');
  });

  it('returns pending color for unknown status', () => {
    expect(getStatusColor('unknown')).toBe('#C7D2FE');
  });
});

describe('getStatusLabel', () => {
  it('returns correct label for known statuses', () => {
    expect(getStatusLabel('active')).toBe('Active');
    expect(getStatusLabel('running')).toBe('Running');
    expect(getStatusLabel('failed')).toBe('Failed');
  });

  it('returns original status for unknown status', () => {
    expect(getStatusLabel('custom_status')).toBe('custom_status');
  });

  it('handles case-insensitive input', () => {
    expect(getStatusLabel('ACTIVE')).toBe('Active');
    expect(getStatusLabel('Running')).toBe('Running');
  });
});
