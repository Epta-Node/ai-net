# Test Database Helper Guide

The `src/test-utils/db-helper.ts` module provides shared in-memory SQLite database setup and teardown for Jest test suites. This prevents database handle leaks and reduces boilerplate across test files.

## Usage

### Basic Setup

```typescript
import { createTestDatabases, cleanupTestDatabases } from '../src/test-utils/db-helper';

describe('My Feature', () => {
  let dbs = createTestDatabases();

  afterAll(() => {
    cleanupTestDatabases(dbs);
  });

  it('works with the agents database', () => {
    dbs.agents.upsert({ id: 'agent-1', ... });
    const agent = dbs.agents.getById('agent-1');
    expect(agent).toBeDefined();
  });

  it('works with the tasks database', () => {
    dbs.tasks.raw.prepare('INSERT INTO tasks ...').run();
    // ...
  });
});
```

### Accessing Databases

The helper returns both high-level database objects and raw SQLite instances:

```typescript
const dbs = createTestDatabases();

// High-level API
dbs.agents.upsert(agent);
dbs.agents.getById('id');
dbs.tasks.findById('id');

// Raw SQLite for custom queries
dbs.raw.agents.prepare('SELECT * FROM agents').all();
dbs.raw.tasks.prepare('UPDATE tasks SET ...').run();
```

## Migration Example

### Before (without helper)

```typescript
import Database from 'better-sqlite3';
import { createAgentDb, ensureAgentTable } from '../src/db/agents';

describe('Agents', () => {
  let db: AgentDatabase;
  let rawDb: Database.Database;

  beforeEach(() => {
    rawDb = new Database(':memory:');
    ensureAgentTable(rawDb);
    db = createAgentDb(rawDb);
  });

  afterEach(() => {
    rawDb.close();
  });

  it('stores agents', () => {
    db.upsert({ id: 'agent-1', ... });
    // ...
  });
});
```

### After (with helper)

```typescript
import { createTestDatabases, cleanupTestDatabases } from '../src/test-utils/db-helper';

describe('Agents', () => {
  let dbs = createTestDatabases();

  afterAll(() => {
    cleanupTestDatabases(dbs);
  });

  it('stores agents', () => {
    dbs.agents.upsert({ id: 'agent-1', ... });
    // ...
  });
});
```

## Handle Leak Detection

The cleanup function logs a warning if the database closed with open statements:

```
agents database closed with open statements; check test for transaction leaks
```

This catches tests that leave transactions open or fail to properly finalize prepared statements.

## Best Practices

1. **Use `afterAll` not `afterEach`** – Creates one database per suite, not per test
2. **Share the database across tests** – Reduces setup overhead
3. **Use `dbs.raw` for complex queries** – When the high-level API doesn't fit
4. **Let cleanup handle closing** – Don't call `.close()` manually

## See Also

- `src/test-utils/db-helper.ts` – The implementation
- `src/test-utils/db-helper.test.ts` – Usage examples
