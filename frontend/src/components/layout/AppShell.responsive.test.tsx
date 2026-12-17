import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import AppShell, { MOBILE_BREAKPOINT_QUERY } from './AppShell';
import { NotificationProvider } from '../../context/NotificationContext';
import { WalletProvider } from '../../context/WalletContext';

// jsdom has no layout engine; render AnimatePresence children synchronously.
vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion');
  return {
    ...actual,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

type Listener = (e: MediaQueryListEvent) => void;

/** Fake matchMedia for the shell's breakpoint query; `set` simulates a viewport resize. */
function installBreakpoint(initialMobile: boolean) {
  let mobile = initialMobile;
  const listeners = new Set<Listener>();
  const matchMedia = (query: string) => ({
    matches: query === MOBILE_BREAKPOINT_QUERY ? mobile : false,
    media: query,
    onchange: null,
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMedia,
  });
  return {
    set(next: boolean) {
      mobile = next;
      listeners.forEach((l) =>
        l({ matches: next, media: MOBILE_BREAKPOINT_QUERY } as MediaQueryListEvent)
      );
    },
  };
}

const renderShell = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <NotificationProvider>
        <WalletProvider>
          <AppShell>
            <div>Page Content</div>
          </AppShell>
        </WalletProvider>
      </NotificationProvider>
    </MemoryRouter>
  );

describe('AppShell responsive behavior is driven by useMediaQuery', () => {
  let original: typeof window.matchMedia;

  beforeEach(() => {
    original = window.matchMedia;
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  test('desktop viewport renders the sidebar and no drawer', () => {
    installBreakpoint(false);
    const { container } = renderShell();
    expect(container.querySelector('.sidebar')).toBeInTheDocument();
    expect(container.querySelector('.app-shell')).not.toHaveClass('is-mobile');
  });

  test('mobile viewport swaps the sidebar for the drawer toggle', () => {
    installBreakpoint(true);
    const { container } = renderShell();
    expect(container.querySelector('.sidebar')).not.toBeInTheDocument();
    expect(container.querySelector('.app-shell')).toHaveClass('is-mobile');
  });

  test('crossing the breakpoint switches layouts and closes an open drawer', async () => {
    const viewport = installBreakpoint(true);
    const { container } = renderShell();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /open navigation menu/i }));
    });
    expect(screen.getByRole('dialog', { name: /mobile navigation/i })).toBeInTheDocument();

    await act(async () => viewport.set(false));
    expect(screen.queryByRole('dialog', { name: /mobile navigation/i })).not.toBeInTheDocument();
    expect(container.querySelector('.sidebar')).toBeInTheDocument();

    await act(async () => viewport.set(true));
    expect(container.querySelector('.sidebar')).not.toBeInTheDocument();
    expect(container.querySelector('.app-shell')).toHaveClass('is-mobile');
  });
});
