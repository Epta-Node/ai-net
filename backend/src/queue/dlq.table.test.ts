import Database from 'better-sqlite3';
import { DLQ, type DLQItem } from './dlq';

function item(overrides: Partial<DLQItem> = {}): DLQItem {
  return {
    id: 'job_1',
    taskId: 'task_1',
    nodeId: 'node_1',
    payload: { taskId: 'task_1' },
    failureReason: 'venice unavailable',
    attemptCount: 4,
    deadAt: new Date().toISOString(),
    replayedAt: null,
    ...overrides,
  };
}

describe('DLQ (issue #1037)', () => {
  let db: Database.Database;
  let dlq: DLQ;

  beforeEach(() => {
    db = new Database(':memory:');
    dlq = new DLQ(db);
  });

  afterEach(() => db.close());

  it('enqueues items, newest first, with taskId filtering', () => {
    dlq.enqueue(item({ id: 'a', taskId: 't1', nodeId: 'n1', deadAt: '2026-01-01T00:00:00.000Z' }));
    dlq.enqueue(item({ id: 'b', taskId: 't2', nodeId: 'n2', deadAt: '2026-01-02T00:00:00.000Z' }));

    expect(dlq.list().map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(dlq.list('t1').map((entry) => entry.id)).toEqual(['a']);
    expect(dlq.list()[0].payload).toEqual({ taskId: 'task_1' });
  });

  it('enforces a unique index on (taskId, nodeId)', () => {
    expect(dlq.enqueue(item())).toBe(true);
    expect(dlq.enqueue(item({ id: 'job_2' }))).toBe(false);
    expect(dlq.list()).toHaveLength(1);
  });

  it('marks replayed items and refuses a second replay', () => {
    dlq.enqueue(item());
    expect(dlq.replay('job_1')).toBe(true);
    expect(dlq.get('job_1')?.replayedAt).toBeTruthy();
    expect(dlq.replay('job_1')).toBe(false);
    expect(dlq.size()).toBe(0);
  });

  it('deletes an item permanently', () => {
    dlq.enqueue(item());
    expect(dlq.delete('job_1')).toBe(true);
    expect(dlq.get('job_1')).toBeUndefined();
    expect(dlq.delete('job_1')).toBe(false);
  });

  it('purges entries whose deadAt is older than 30 days', () => {
    const now = Date.parse('2026-12-17T00:00:00.000Z');
    dlq.enqueue(item({ id: 'old', taskId: 'old', nodeId: 'n', deadAt: new Date(now - 31 * 86_400_000).toISOString() }));
    dlq.enqueue(item({ id: 'fresh', taskId: 'fresh', nodeId: 'n', deadAt: new Date(now - 2 * 86_400_000).toISOString() }));

    expect(dlq.purge(30, now)).toBe(1);
    expect(dlq.get('old')).toBeUndefined();
    expect(dlq.get('fresh')).toBeDefined();
  });

  it('counts only non-replayed items', () => {
    dlq.enqueue(item({ id: 'a', taskId: 'a', nodeId: 'a' }));
    dlq.enqueue(item({ id: 'b', taskId: 'b', nodeId: 'b' }));
    dlq.replay('a');
    expect(dlq.size()).toBe(1);
  });
});
