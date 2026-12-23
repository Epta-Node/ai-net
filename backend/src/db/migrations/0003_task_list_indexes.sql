-- 0003_task_list_indexes: covering indexes for hot task-list queries.
CREATE INDEX IF NOT EXISTS idx_tasks_wallet_created_at
  ON tasks (walletPublicKey, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_status_created_at
  ON tasks (status, "createdAt" DESC);

-- migrate:down
DROP INDEX IF EXISTS idx_tasks_status_created_at;
DROP INDEX IF EXISTS idx_tasks_wallet_created_at;
