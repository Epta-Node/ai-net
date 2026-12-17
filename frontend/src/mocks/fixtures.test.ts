import { describe, expect, it } from 'vitest';
import {
  createMockAgentReputation,
  createMockAuthTokens,
  createMockStats,
  createMockTaskCost,
  createMockTaskDetail,
  createMockTasks,
  paginateFixtures,
} from './fixtures';

describe('msw fixture factories', () => {
  it('creates deterministic task history pages within the current week', () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    const tasks = createMockTasks(120, now);
    expect(tasks).toHaveLength(120);
    expect(tasks[0].taskId).toBe('task-hist-001');
    expect(new Set(tasks.map((task) => task.taskId)).size).toBe(120);
    expect(new Date(tasks[0].createdAt).getTime()).toBeLessThanOrEqual(now.getTime());
    expect(tasks[0].status).toBe('completed');
    expect(tasks[1].status).toBe('failed');
  });

  it('paginates fixtures with a stable offset cursor', () => {
    const items = Array.from({ length: 5 }, (_, i) => i);
    const first = paginateFixtures(items, null, 2);
    expect(first.items).toEqual([0, 1]);
    expect(first.pagination).toEqual({ limit: 2, nextCursor: '2', hasNextPage: true });

    const second = paginateFixtures(items, first.pagination.nextCursor, 2);
    expect(second.items).toEqual([2, 3]);

    const last = paginateFixtures(items, second.pagination.nextCursor, 2);
    expect(last.items).toEqual([4]);
    expect(last.pagination).toEqual({ limit: 2, nextCursor: null, hasNextPage: false });
  });

  it('handles invalid cursors and clamps the limit', () => {
    const page = paginateFixtures([1, 2, 3], 'not-a-number', 999);
    expect(page.items).toEqual([1, 2, 3]);
    expect(page.pagination.limit).toBe(200);
    expect(page.pagination.nextCursor).toBeNull();
  });

  it('provides valid cost, reputation, auth and stats shapes', () => {
    const cost = createMockTaskCost('task-1');
    expect(cost.taskId).toBe('task-1');
    expect(cost.remainingTokens).toBe(cost.budgetTokens - cost.usedTokens);
    expect(cost.agents.length).toBeGreaterThan(0);

    const reputation = createMockAgentReputation('agent-1');
    expect(reputation.id).toBe('agent-1');
    expect(reputation.history).toHaveLength(7);

    const tokens = createMockAuthTokens('device-1');
    expect(tokens.tokenType).toBe('Bearer');
    expect(tokens.session.deviceId).toBe('device-1');

    const stats = createMockStats(new Date('2026-12-17T12:00:00.000Z'));
    expect(stats.totalAgents).toBeGreaterThan(0);
    expect(stats.tasksLast7d?.length).toBe(7);
  });

  it('creates a runnable task detail with the expected DAG nodes', () => {
    const task = createMockTaskDetail('mock-task-e2e-123');
    expect(task.taskId).toBe('mock-task-e2e-123');
    expect(task.status).toBe('running');
    expect(task.dag.map((node) => node.nodeId)).toEqual([
      'node-research',
      'node-coding',
      'node-report',
    ]);
  });
});
