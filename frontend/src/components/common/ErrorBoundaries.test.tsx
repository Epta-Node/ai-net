import React, { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageErrorBoundary from './PageErrorBoundary';
import SectionErrorBoundary from './SectionErrorBoundary';
import WidgetErrorBoundary from './WidgetErrorBoundary';

const report = vi.fn();
vi.mock('../../utils/errorReporter', () => ({
  ErrorReporter: { report: (...args: unknown[]) => report(...args) },
}));

const Boom: React.FC<{ message?: string }> = ({ message = 'kaboom' }) => {
  throw new Error(message);
};

// React logs caught render errors to console.error; keep test output readable.
let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  report.mockReset();
});
afterEach(() => consoleError.mockRestore());

describe('SectionErrorBoundary', () => {
  it('shows an inline card and leaves the surrounding content alone', () => {
    render(
      <div>
        <label>
          Prompt <input defaultValue="keep me" />
        </label>
        <SectionErrorBoundary title="DAG preview">
          <Boom />
        </SectionErrorBoundary>
      </div>
    );
    expect(screen.getByRole('alert')).toHaveTextContent('DAG preview failed to load.');
    expect(screen.getByLabelText('Prompt')).toHaveValue('keep me');
  });

  it('"Retry" re-mounts the section: throws on first render, succeeds on second', async () => {
    const user = userEvent.setup();
    // React itself retries a failed render once before giving up, so the
    // first "render" here means the first mount attempt as the user sees it.
    let failing = true;
    let mounts = 0;
    const Flaky: React.FC = () => {
      const [mountId] = useState(() => ++mounts);
      if (failing) throw new Error('first render fails');
      return <p>Section ready (mount {mountId})</p>;
    };

    render(
      <SectionErrorBoundary title="Agent table">
        <Flaky />
      </SectionErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    const mountsBeforeRetry = mounts;

    failing = false;
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // A fresh state initializer ran: the section was re-mounted, not re-rendered.
    expect(mounts).toBe(mountsBeforeRetry + 1);
    expect(screen.getByText(`Section ready (mount ${mounts})`)).toBeInTheDocument();
  });
});

describe('WidgetErrorBoundary', () => {
  it('renders a placeholder icon and no Retry button', () => {
    render(
      <WidgetErrorBoundary label="Wallet QR code">
        <Boom />
      </WidgetErrorBoundary>
    );
    expect(screen.getByRole('img', { name: 'Wallet QR code unavailable' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/retry/i)).not.toBeInTheDocument();
  });
});

describe('onError', () => {
  it.each([
    ['PageErrorBoundary', PageErrorBoundary],
    ['SectionErrorBoundary', SectionErrorBoundary],
    ['WidgetErrorBoundary', WidgetErrorBoundary],
  ])('%s calls onError exactly once per error, not on every re-render', (_name, Boundary) => {
    const onError = vi.fn();
    const Harness: React.FC<{ tick: number }> = ({ tick }) => (
      <MemoryRouter>
        <span data-testid="tick">{tick}</span>
        <Boundary onError={onError}>
          <Boom message="once" />
        </Boundary>
      </MemoryRouter>
    );

    const { rerender } = render(<Harness tick={0} />);
    rerender(<Harness tick={1} />);
    rerender(<Harness tick={2} />);

    expect(screen.getByTestId('tick')).toHaveTextContent('2');
    expect(onError).toHaveBeenCalledTimes(1);
    const [error, info] = onError.mock.calls[0];
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('once');
    expect(info).toHaveProperty('componentStack');
  });
});

describe('PageErrorBoundary', () => {
  const renderPage = () =>
    render(
      <MemoryRouter initialEntries={['/broken']}>
        <Routes>
          <Route
            path="/broken"
            element={
              <PageErrorBoundary>
                <Boom message="page crashed" />
              </PageErrorBoundary>
            }
          />
          <Route path="/dashboard" element={<h1>Dashboard home</h1>} />
        </Routes>
      </MemoryRouter>
    );

  it('"Go to Dashboard" navigates to /dashboard', async () => {
    const user = userEvent.setup();
    renderPage();
    const link = screen.getByRole('link', { name: 'Go to Dashboard' });
    expect(link).toHaveAttribute('href', '/dashboard');

    await user.click(link);
    expect(screen.getByRole('heading', { name: 'Dashboard home' })).toBeInTheDocument();
  });

  it('"Report Error" sends the error with its component tree', async () => {
    const user = userEvent.setup();
    report.mockResolvedValue(true);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Report Error' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/report was sent/i));

    expect(report).toHaveBeenCalledTimes(1);
    const [error, context] = report.mock.calls[0];
    expect((error as Error).message).toBe('page crashed');
    expect((context as { componentTree: string }).componentTree).toContain('Boom');
  });

  it('clears the error when resetKey changes (route navigation)', () => {
    let shouldThrow = true;
    const MaybeBoom: React.FC = () => {
      if (shouldThrow) throw new Error('route error');
      return <p>Recovered page</p>;
    };
    const { rerender } = render(
      <MemoryRouter>
        <PageErrorBoundary resetKey="/a">
          <MaybeBoom />
        </PageErrorBoundary>
      </MemoryRouter>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <MemoryRouter>
        <PageErrorBoundary resetKey="/b">
          <MaybeBoom />
        </PageErrorBoundary>
      </MemoryRouter>
    );
    expect(screen.getByText('Recovered page')).toBeInTheDocument();
  });
});
