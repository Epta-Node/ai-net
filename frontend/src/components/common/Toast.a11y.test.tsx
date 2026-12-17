import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToastContainer } from './Toast';
import type { Toast } from '../../context/ToastContext';

const toast = (id: string, type: Toast['type'], message: string) => ({ id, type, message }) as Toast;

describe('ToastContainer live regions (#1024)', () => {
  it('announces routine toasts politely through the container', () => {
    render(<ToastContainer toasts={[toast('1', 'success', 'Saved')]} onDismiss={vi.fn()} />);
    const container = screen.getByTestId('toast-container');
    expect(container).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('toast-success')).not.toHaveAttribute('aria-live');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('makes an error toast an assertive alert', () => {
    render(
      <ToastContainer
        toasts={[toast('1', 'info', 'Heads up'), toast('2', 'error', 'Payment failed')]}
        onDismiss={vi.fn()}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(alert).toHaveTextContent('Payment failed');
    expect(screen.getByTestId('toast-info')).not.toHaveAttribute('aria-live');
  });

  it('labels the icon-only dismiss button', () => {
    render(<ToastContainer toasts={[toast('1', 'warning', 'Careful')]} onDismiss={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toBeInTheDocument();
  });
});
