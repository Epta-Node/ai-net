-- Cover wallet and status task-list filters while preserving createdAt order.
CREATE INDEX IF NOT EXISTS idx_tasks_wallet_created_at
  ON tasks (walletPublicKey, createdAt DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_status_created_at
  ON tasks (status, createdAt DESC);