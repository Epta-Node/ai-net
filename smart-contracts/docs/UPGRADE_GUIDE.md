# Upgrade Manager Guide

This guide covers the on-chain `upgrade-manager` contract and the off-chain operator workflow used by `smart-contracts`.

## What it enforces

- **Auth**: only a governance member/admin can propose/approve/execute/rollback (on-chain `require_auth` + membership check). The local `UpgradeManager` workflow also requires an `admin` argument for every mutating action.
- **Semver gating**: upgrades must be strictly greater than the current version (`1.2.0 > 1.1.9`). Downgrades are rejected (`Error::DowngradeNotAllowed` / `VersionDowngrade`).
- **Timelock**: execution is only allowed after the approval threshold is reached *and* the timelock delay has elapsed.
- **Rollback window**: rollback is allowed within 48h (34,560 ledgers) of execution (`Error::RollbackWindowExpired` after that).
- **Audit events**: emits upgrade lifecycle events (`proposed`, `approved`, `applied`/`upgraded`, `rolled_back`). `ContractUpgraded` carries `{contract_id, old_version, new_version, timestamp}` for indexers.

## On-chain (Soroban contract)

Key entrypoints (`contracts/upgrade-manager/src/lib.rs`):

- `register`/`initialize(admin, initial_version, initial_wasm_hash)` – initialize governance + current version.
- `propose_upgrade(proposer, new_version, new_wasm_hash, description, migration_plan) -> proposal_id`
- `approve_upgrade(approver, proposal_id)`
- `execute_upgrade(executor, proposal_id)` – validates version bump, swaps WASM, emits `applied` + `upgraded`.
- `rollback_upgrade(executor, proposal_id)` – re-swaps to previous WASM hash within rollback window.
- `get_contract_version() -> (current, last_5_upgrades)` – current version plus last 5 upgrades in reverse-chronological order.

### Notes

- Rollback is a **code revert only** (WASM swap). It does not undo storage migrations.
- WASM swap is performed via `env.deployer().update_current_contract_wasm(hash)` (self-upgrade pattern).

## Off-chain workflow (scripts)

The local registry helper (`src/upgrade/upgradeManager.ts`) records upgrade history in a JSON registry and applies the same semver/rollback-window rules for operator tooling:

```ts
import { UpgradeManager } from '../src/upgrade/upgradeManager';

const mgr = new UpgradeManager({ registryPath: './deployments/upgrade-registry.json' });
mgr.register_contract({ contractId: 'C...', name: 'task_store', version: '1.0.0', admin: 'G...' , wasmHash: '<hash>'});
mgr.upgrade({ contractId: 'C...', newVersion: '1.1.0', newWasmHash: '<hash>', admin: 'G...' });
// within 48h:
mgr.rollback({ contractId: 'C...', targetVersion: '1.0.0', admin: 'G...' });
const v = mgr.get_contract_version('C...'); // includes last 5 history entries
```

## Deploy/upgrade scripts

- `scripts/deploy.sh` / `scripts/upgrade.sh` – build and deploy/upgrade WASM.
- `scripts/verified-upgrade-sequence.sh` / `scripts/check_upgrade_paths.sh` – validate upgrade sequencing.
- Record the resulting WASM hash + version in the upgrade registry after each successful upgrade.

## Safety checklist

1. Run `cargo test` for `upgrade-manager` and affected contracts.
2. Run `npm run gas:check` to ensure no >10% gas regression.
3. Confirm version bump is semver-greater.
4. Execute upgrade; verify `ContractUpgraded` event and `get_contract_version()`.
5. Keep rollback window in mind (48h) before pruning previous WASM hashes.
