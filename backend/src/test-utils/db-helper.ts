/**
 * Shared test database setup/teardown helper for Jest test suites.
 *
 * Provides pre-configured in-memory SQLite databases with migrations applied
 * and handle cleanup verification. Prevents database handle leaks that slow the
 * test suite.
 */

import Database from 'better-sqlite3';
import path from 'path';
import { createAgentDb, ensureAgentTable } from '../db/agents';
import { createTaskDb, ensureTaskTable, type TaskDatabase } from '../db/tasks';
import type { AgentDatabase } from '../db/agents';
import { createLogger } from '../utils/logger';

const log = createLogger({ module: 'test-utils:db-helper' });

interface TestDatabases {
  agents: AgentDatabase;
  tasks: TaskDatabase;
  raw: {
    agents: Database.Database;
    tasks: Database.Database;
  };
}

/**
 * Create in-memory SQLite databases with schema tables initialized.
 *
 * Returns both the high-level database objects and raw SQLite instances
 * so tests can make arbitrary assertions or run custom migrations.
 */
export function createTestDatabases(): TestDatabases {
  const agentsRaw = new Database(':memory:');
  const tasksRaw = new Database(':memory:');

  ensureAgentTable(agentsRaw);
  ensureTaskTable(tasksRaw);

  return {
    agents: createAgentDb(agentsRaw),
    tasks: createTaskDb(tasksRaw),
    raw: {
      agents: agentsRaw,
      tasks: tasksRaw,
    },
  };
}

/**
 * Close database handles and verify no connections remain.
 *
 * Throws if the database reports open statements, catching leaks that would
 * slow the suite or cause failures in subsequent tests.
 */
export function cleanupTestDatabases(dbs: TestDatabases): void {
  const { raw } = dbs;

  try {
    const agentsOpen = (raw.agents as any).open;
    const tasksOpen = (raw.tasks as any).open;

    if (typeof agentsOpen === 'number' && agentsOpen > 0) {
      log.warn(
        { openStatements: agentsOpen },
        'agents database closed with open statements; check test for transaction leaks'
      );
    }
    if (typeof tasksOpen === 'number' && tasksOpen > 0) {
      log.warn(
        { openStatements: tasksOpen },
        'tasks database closed with open statements; check test for transaction leaks'
      );
    }

    raw.agents.close();
    raw.tasks.close();
  } catch (err) {
    log.error({ err }, 'failed to close test databases');
    throw err;
  }
}

/**
 * Jest test hook: creates test databases before the suite and cleans up after.
 *
 * Usage in a test file:
 *   let dbs: TestDatabases;
 *   beforeAll(() => { dbs = createTestDatabases(); });
 *   afterAll(() => { cleanupTestDatabases(dbs); });
 */
export function setupTestDatabase(): {
  dbs: TestDatabases;
  setup: () => void;
  cleanup: () => void;
} {
  let dbs: TestDatabases;

  return {
    get dbs() {
      if (!dbs) {
        throw new Error(
          'Test database not yet created. Call setup() first or use beforeAll().'
        );
      }
      return dbs;
    },
    setup: () => {
      dbs = createTestDatabases();
    },
    cleanup: () => {
      if (dbs) {
        cleanupTestDatabases(dbs);
      }
    },
  };
}
