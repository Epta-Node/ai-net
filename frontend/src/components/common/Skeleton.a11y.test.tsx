import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoadingStatus, SkeletonDashboard, SkeletonTable, SkeletonText } from './Skeleton';

describe('loading skeletons are status regions (#1024)', () => {
  it('a standalone table or text placeholder is a labelled, busy status', () => {
    render(
      <>
        <SkeletonTable data-testid="table" />
        <SkeletonText data-testid="text" />
      </>,
    );
    for (const id of ['table', 'text']) {
      const el = screen.getByTestId(id);
      expect(el).toHaveAttribute('role', 'status');
      expect(el).toHaveAttribute('aria-busy', 'true');
      expect(el).toHaveAccessibleName('Loading');
    }
  });

  it('pieces inside a page-level LoadingStatus stay silent: one announcement', () => {
    render(
      <LoadingStatus label="Loading dashboard" data-testid="page">
        <SkeletonTable data-testid="table" />
        <SkeletonText data-testid="text" />
      </LoadingStatus>,
    );
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveAccessibleName('Loading dashboard');
    expect(screen.getByTestId('table')).not.toHaveAttribute('role');
    expect(screen.getByTestId('text')).not.toHaveAttribute('role');
  });

  it('composite skeletons announce once', () => {
    render(<SkeletonDashboard />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByTestId('skeleton-dashboard')).toHaveAttribute('role', 'status');
  });
});
