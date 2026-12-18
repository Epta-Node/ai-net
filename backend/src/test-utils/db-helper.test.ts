import { createTestDatabases, cleanupTestDatabases } from './db-helper';

describe('Test Database Helper', () => {
  let dbs = createTestDatabases();

  afterAll(() => {
    cleanupTestDatabases(dbs);
  });

  it('creates agents database with schema', () => {
    const agent = {
      id: 'test-agent-1',
      capabilities: ['test'],
      pricingXLM: 1.0,
      endpoint: 'http://test:3000',
      stellarPublicKey: 'GTEST',
      reputationScore: 0,
      lastSeenAt: new Date().toISOString(),
      status: 'online' as const,
    };

    dbs.agents.upsert(agent);
    const retrieved = dbs.agents.getById('test-agent-1');
    expect(retrieved).toMatchObject({ id: 'test-agent-1', capabilities: ['test'] });
  });

  it('creates tasks database with schema', () => {
    const result = dbs.tasks.raw.prepare('SELECT COUNT(*) as count FROM tasks').get() as { count: number };
    expect(result.count).toBeGreaterThanOrEqual(0);
  });

  it('provides access to raw databases for custom queries', () => {
    const result = dbs.raw.agents.prepare('SELECT COUNT(*) as count FROM agents').get() as { count: number };
    expect(result.count).toBeGreaterThanOrEqual(0);
  });
});
