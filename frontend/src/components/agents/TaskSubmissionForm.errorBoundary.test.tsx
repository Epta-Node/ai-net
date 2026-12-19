/**
 * #1019: a crash inside the DAG preview is contained by its
 * SectionErrorBoundary; the rest of the task submission form keeps working.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskSubmissionForm } from './TaskSubmissionForm';

vi.mock('../../context/ToastContext', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
}));

vi.mock('./DAGPreview', () => ({
  DAGPreview: () => {
    throw new Error('reactflow exploded');
  },
}));

vi.mock('../../hooks/useTaskSubmit', () => ({
  useTaskSubmit: () => ({ submitTask: vi.fn(), status: 'idle', error: null, data: null }),
}));

describe('TaskSubmissionForm · DAG preview error boundary', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.localStorage.clear();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  it('shows the section fallback without blanking the form around it', async () => {
    render(
      <MemoryRouter initialEntries={['/tasks/new']}>
        <TaskSubmissionForm />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/task prompt/i), {
      target: { value: 'Build a report' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Choose agents & capabilities' });
    fireEvent.click(screen.getByLabelText(/^Research Agent$/));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    // The step holding the DAG preview rendered; the preview itself failed.
    expect(await screen.findByRole('heading', { name: 'Review budget & DAG' })).toBeInTheDocument();
    expect(screen.getByText('DAG preview failed to load.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();

    // The surrounding form is intact and still navigable.
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();
  });
});
