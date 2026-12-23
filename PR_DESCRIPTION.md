## Summary

- Added reversible task-list covering indexes for `(walletPublicKey, createdAt)` and `(status, createdAt)`.
- Added deterministic pure DAG ordering with cycle participant reporting.
- Added exact BigInt XLM/stroop conversion helpers and invalid amount handling.
- Centralized Pino error/secret redaction and added a crafted-error regression test.

## 50k-row SQLite benchmark

Fixture: 50,000 task rows (500 wallets; 25% `completed`, 75% `queued`).
Measurement: median of 100 executions after 10 warm-up executions in better-sqlite3 on the same in-memory database. Times are environment-specific.

| Hot query | Before | After | Before plan | After plan |
|---|---:|---:|---|---|
| Wallet + `createdAt DESC` | 3.265 ms | 0.022 ms | `SCAN tasks; USE TEMP B-TREE FOR ORDER BY` | `SEARCH tasks USING INDEX idx_tasks_wallet_created_at (walletPublicKey=?)` |
| Status + `createdAt DESC` | 8.513 ms | 0.029 ms | `SCAN tasks; USE TEMP B-TREE FOR ORDER BY` | `SEARCH tasks USING INDEX idx_tasks_status_created_at (status=?)` |

Both hot queries changed from full table scans to indexed searches and no longer require a temporary sort for the fixture DB.

## Verification

- 102 focused tests passed across indexes/query plans, DAG ordering/coordinator execution, payment conversion/payment service, and log redaction.
- Reversible migration down SQL drops both added indexes.

## Issues

- 0e26fb6e-dbca-432a-9813-2d967447efd7
- 75cbe25d-7a1e-448b-851c-dd109dd5c01f
- cca0070c-767e-478f-9d31-8be40dd791ab
