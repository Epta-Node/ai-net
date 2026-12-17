import { describe, it, expect } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthStatusListener, AUTH_STATUS_EVENT } from './AuthStatusListener';
import { UnauthorizedPage } from '../../pages/UnauthorizedPage';
import { ForbiddenPage } from '../../pages/ForbiddenPage';

function renderListener() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <AuthStatusListener />
      <Routes>
        <Route path="/dashboard" element={<div data-testid="dashboard">dashboard</div>} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="/forbidden" element={<ForbiddenPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function dispatchAuthStatus(status: 401 | 403) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent(AUTH_STATUS_EVENT, { detail: { status, path: '/api/private' } }),
    );
  });
}

describe('AuthStatusListener', () => {
  it('maps a 401 to the unauthorized (connect-wallet) state', () => {
    renderListener();
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();

    dispatchAuthStatus(401);

    expect(screen.getByTestId('unauthorized-page')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
  });

  it('maps a 403 to the forbidden state', () => {
    renderListener();
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();

    dispatchAuthStatus(403);

    expect(screen.getByTestId('forbidden-page')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard')).not.toBeInTheDocument();
  });

  it('ignores unrelated statuses', () => {
    renderListener();
    act(() => {
      window.dispatchEvent(
        new CustomEvent(AUTH_STATUS_EVENT, { detail: { status: 500 } }),
      );
    });
    expect(screen.getByTestId('dashboard')).toBeInTheDocument();
  });
});
