import * as fs from 'fs';
import * as path from 'path';

export interface VersionRecord {
  contractId: string;
  name: string;
  currentVersion: string;
  deployedAt: string;
  wasmHash?: string;
  history: Array<{
    version: string;
    wasmHash?: string;
    timestamp: string;
    action: 'deploy' | 'upgrade' | 'rollback';
  }>;
}

export interface UpgradeRegistry {
  [contractId: string]: VersionRecord;
}

export class UpgradeManagerError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'UpgradeManagerError';
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] > pb.core[i]) return 1;
    if (pa.core[i] < pb.core[i]) return -1;
  }
  if (pa.pre && !pb.pre) return -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && pb.pre) return pa.pre.localeCompare(pb.pre);
  return 0;
}

function parseSemver(v: string): { core: [number, number, number]; pre: string | null } {
  const m = v.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) throw new UpgradeManagerError('MalformedVersion', `Invalid semver: ${v}`);
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

export function isVersionGreater(newVersion: string, currentVersion: string): boolean {
  return compareSemver(newVersion, currentVersion) > 0;
}

const ROLLBACK_WINDOW_MS = 48 * 60 * 60 * 1000;

export interface UpgradeManagerOptions {
  registryPath: string;
  now?: () => Date;
}

/**
 * Local upgrade registry/manager used by scripts and tests.
 * Enforces semver gating, rollback window, and audit history.
 * On-chain WASM swaps are performed by the contract; this layer records
 * and validates the operator workflow (issue #1029).
 */
export class UpgradeManager {
  private registryPath: string;
  private now: () => Date;

  constructor(opts: UpgradeManagerOptions) {
    this.registryPath = opts.registryPath;
    this.now = opts.now ?? (() => new Date());
  }

  private load(): UpgradeRegistry {
    if (!fs.existsSync(this.registryPath)) return {};
    return JSON.parse(fs.readFileSync(this.registryPath, 'utf8')) as UpgradeRegistry;
  }

  private save(reg: UpgradeRegistry): void {
    fs.mkdirSync(path.dirname(this.registryPath), { recursive: true });
    fs.writeFileSync(this.registryPath, JSON.stringify(reg, null, 2));
  }

  register_contract(args: { contractId: string; name: string; version: string; admin: string; wasmHash?: string }): VersionRecord {
    if (!args.admin) throw new UpgradeManagerError('Unauthorized', 'admin is required');
    parseSemver(args.version);
    const reg = this.load();
    if (reg[args.contractId]) {
      throw new UpgradeManagerError('AlreadyExists', `Contract ${args.contractId} already registered`);
    }
    const ts = this.now().toISOString();
    const record: VersionRecord = {
      contractId: args.contractId,
      name: args.name,
      currentVersion: args.version,
      deployedAt: ts,
      wasmHash: args.wasmHash,
      history: [{ version: args.version, wasmHash: args.wasmHash, timestamp: ts, action: 'deploy' }],
    };
    reg[args.contractId] = record;
    this.save(reg);
    return record;
  }

  upgrade(args: {
    contractId: string;
    newWasmHash: string;
    newVersion: string;
    migrationData?: unknown;
    admin: string;
  }): VersionRecord {
    if (!args.admin) throw new UpgradeManagerError('Unauthorized', 'admin is required');
    parseSemver(args.newVersion);
    const reg = this.load();
    const rec = reg[args.contractId];
    if (!rec) throw new UpgradeManagerError('NotFound', `Unknown contract ${args.contractId}`);
    if (!isVersionGreater(args.newVersion, rec.currentVersion)) {
      throw new UpgradeManagerError('VersionDowngrade', `Version ${args.newVersion} is not greater than ${rec.currentVersion}`);
    }
    const ts = this.now().toISOString();
    rec.history.unshift({ version: args.newVersion, wasmHash: args.newWasmHash, timestamp: ts, action: 'upgrade' });
    rec.currentVersion = args.newVersion;
    rec.wasmHash = args.newWasmHash;
    reg[args.contractId] = rec;
    this.save(reg);
    void args.migrationData;
    return rec;
  }

  rollback(args: { contractId: string; targetVersion: string; admin: string }): VersionRecord {
    if (!args.admin) throw new UpgradeManagerError('Unauthorized', 'admin is required');
    const reg = this.load();
    const rec = reg[args.contractId];
    if (!rec) throw new UpgradeManagerError('NotFound', `Unknown contract ${args.contractId}`);

    const lastUpgrade = rec.history.find((h) => h.action === 'upgrade');
    if (!lastUpgrade) throw new UpgradeManagerError('NoRollbackAvailable', 'No upgrade to rollback');
    const lastTs = new Date(lastUpgrade.timestamp).getTime();
    if (this.now().getTime() - lastTs > ROLLBACK_WINDOW_MS) {
      throw new UpgradeManagerError('RollbackWindowExpired', 'Rollback window expired');
    }

    const target = rec.history.find((h) => h.version === args.targetVersion);
    if (!target) throw new UpgradeManagerError('NotFound', `Target version ${args.targetVersion} not found`);

    const ts = this.now().toISOString();
    rec.history.unshift({ version: args.targetVersion, wasmHash: target.wasmHash, timestamp: ts, action: 'rollback' });
    rec.currentVersion = args.targetVersion;
    rec.wasmHash = target.wasmHash;
    reg[args.contractId] = rec;
    this.save(reg);
    return rec;
  }

  get_contract_version(contractId: string): VersionRecord | null {
    const reg = this.load();
    const rec = reg[contractId];
    if (!rec) return null;
    return { ...rec, history: rec.history.slice(0, 5) };
  }
}
