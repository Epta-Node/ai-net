import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TaskHistoryTablePage from './TaskHistoryTablePage';

const get = vi.fn();
const del = vi.fn();
vi.mock('../../services/api', () => ({
  apiClient: {
    get: (...args: unknown[]) => get(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));
vi.mock('../../services/walletSession', () => ({
  readWalletSession: () => ({ publicKey: 'GTESTWALLET' }),
}));
const downloadTextFile = vi.fn();
vi.mock('../../utils/download', () => ({
  downloadTextFile: (...args: unknown[]) => downloadTextFile(...args),
}));

const row = (id: string, status: string, createdAt: string, xlmSpent = 1) => ({
  taskId: id,
  prompt: `Prompt for ${id}`,
  status,
  xlmSpent,
  createdAt,
  updatedAt: createdAt,
});

const TASKS = [
  row('q1', 'queued', '2026-06-20T10:00:00Z'),
  row('q2', 'queued', '2026-06-19T10:00:00Z'),
  row('r1', 'running', '2026-06-18T10:00:00Z'),
  row('c1', 'completed', '2026-06-10T10:00:00Z', 4),
  row('c2', 'completed', '2026-05-01T10:00:00Z', 2),
  row('f1', 'failed', '2026-04-01T10:00:00Z'),
];

let lastLocation = '';
const LocationProbe: React.FC = () => {
  const location = useLocation();
  lastLocation = location.search;
  return null;
};

function renderAt(url = '/tasks') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/tasks"
          element={
            <>
              <TaskHistoryTablePage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

const visibleIds = () =>
  screen
    .getAllByTestId('task-history-row')
    .map((tr) =>
      within(tr).getByRole('checkbox').getAttribute('aria-label')!.replace('Select task ', '')
    );

describe('TaskHistoryTablePage (#1017)', () => {
  beforeEach(() => {
    get.mockReset();
    del.mockReset();
    downloadTextFile.mockReset();
    // The server ignores filters here, so these tests prove the client-side refinement.
    get.mockResolvedValue({ tasks: TASKS, total: TASKS.length, page: 1, pageSize: 20 });
    del.mockResolvedValue({ status: 'cancelled' });
  });

  it('filtering by status=completed shows only completed tasks', async () => {
    renderAt('/tasks?status=completed');
    await waitFor(() => expect(visibleIds()).toEqual(['c1', 'c2']));
    expect(get.mock.calls[0][0]).toContain('status=completed');
    expect(get.mock.calls[0][1]).toEqual({ headers: { walletPublicKey: 'GTESTWALLET' } });
  });

  it('exports exactly the 3 selected tasks as CSV', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findAllByTestId('task-history-row');

    for (const id of ['q1', 'c1', 'f1']) {
      await user.click(screen.getByRole('checkbox', { name: `Select task ${id}` }));
    }
    await user.click(screen.getByRole('button', { name: /export selected as csv/i }));

    expect(downloadTextFile).toHaveBeenCalledTimes(1);
    const [csv, filename, mime] = downloadTextFile.mock.calls[0];
    const lines = (csv as string).trimEnd().split('\r\n');
    expect(lines).toHaveLength(4); // header + 3 data rows
    expect(lines.slice(1).map((l) => l.split(',')[0])).toEqual(['q1', 'c1', 'f1']);
    expect(filename).toMatch(/^tasks-.*\.csv$/);
    expect(mime).toContain('text/csv');
  });

  it('"Cancel selected" only cancels the queued tasks in a mixed selection', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findAllByTestId('task-history-row');

    for (const id of ['q1', 'r1', 'q2', 'c1']) {
      await user.click(screen.getByRole('checkbox', { name: `Select task ${id}` }));
    }
    await user.click(screen.getByRole('button', { name: /cancel selected/i }));

    await waitFor(() => expect(del).toHaveBeenCalledTimes(2));
    expect(del.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/tasks/q1', '/api/tasks/q2']);
    expect(await screen.findByRole('status')).toHaveTextContent(
      /cancelled 2 queued tasks, skipped 2 not queued/i
    );
  });

  it('reflects active filters in the URL and restores them on load', async () => {
    const user = userEvent.setup();
    const first = renderAt();
    await screen.findAllByTestId('task-history-row');

    await user.click(screen.getByRole('checkbox', { name: 'Failed' }));
    await user.type(screen.getByLabelText('From date'), '2026-01-01');
    await user.click(screen.getByRole('button', { name: /xlm spent/i }));

    const params = new URLSearchParams(lastLocation);
    expect(params.get('status')).toBe('failed');
    expect(params.get('from')).toBe('2026-01-01');
    expect(params.get('sort')).toBe('xlmSpent:desc');
    first.unmount();

    // A fresh load of the shared link restores the same view.
    renderAt(`/tasks?${params.toString()}`);
    await waitFor(() => expect(visibleIds()).toEqual(['f1']));
    expect(screen.getByRole('checkbox', { name: 'Failed' })).toBeChecked();
    expect(screen.getByLabelText('From date')).toHaveValue('2026-01-01');
    expect(screen.getByRole('columnheader', { name: /xlm spent/i })).toHaveAttribute(
      'aria-sort',
      'descending'
    );
  });

  it('date range filter excludes tasks outside the selected range', async () => {
    renderAt('/tasks?from=2026-06-01&to=2026-06-18');
    await waitFor(() => expect(visibleIds()).toEqual(['r1', 'c1']));
  });

  it('"Select all" selects only the rows on the current page', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue({ tasks: TASKS.slice(0, 3), total: 45, page: 1, pageSize: 20 });
    renderAt();
    await screen.findAllByTestId('task-history-row');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /select all on this page/i }));
    expect(screen.getByText(/3 selected/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /export selected as csv/i }));
    const lines = (downloadTextFile.mock.calls[0][0] as string).trimEnd().split('\r\n');
    expect(lines).toHaveLength(4);
  });
});
