import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { UpgradeManager, compareSemver, isVersionGreater } from '../src/upgrade/upgradeManager';

describe('UpgradeManager (local registry / workflow)', () => {
  const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'um-')), 'reg.json');

  it('compares semver correctly', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '0.9.0')).toBeGreaterThan(0);
    expect(isVersionGreater('0.9.0', '1.0.0')).toBe(false);
  });

  it('registers and upgrades with version validation', () => {
    const regPath = tmp();
    const m = new UpgradeManager({ registryPath: regPath, now: () => new Date('2026-01-01T00:00:00Z') });
    m.register_contract({ contractId: 'c1', name: 'registry', version: '1.0.0', admin: 'GADMIN', wasmHash: 'h0' });

    expect(() => m.upgrade({ contractId: 'c1', newVersion: '0.9.0', newWasmHash: 'h-1', admin: 'GADMIN' }))
      .toThrow(/VersionDowngrade|not greater/);

    const upgraded = m.upgrade({ contractId: 'c1', newVersion: '1.1.0', newWasmHash: 'h1', admin: 'GADMIN' });
    expect(upgraded.currentVersion).toBe('1.1.0');
    const v = m.get_contract_version('c1');
    expect(v?.history[0].version).toBe('1.1.0');
  });

  it('rollback within 48h succeeds and after 48h fails', () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const regPath = tmp();
    const m = new UpgradeManager({ registryPath: regPath, now: () => now });
    m.register_contract({ contractId: 'c1', name: 'registry', version: '1.0.0', admin: 'GADMIN', wasmHash: 'h0' });
    m.upgrade({ contractId: 'c1', newVersion: '1.1.0', newWasmHash: 'h1', admin: 'GADMIN' });

    // within window
    const rolled = m.rollback({ contractId: 'c1', targetVersion: '1.0.0', admin: 'GADMIN' });
    expect(rolled.currentVersion).toBe('1.0.0');

    // upgrade again and expire window
    m.upgrade({ contractId: 'c1', newVersion: '1.2.0', newWasmHash: 'h2', admin: 'GADMIN' });
    now = new Date('2026-01-04T00:00:01Z'); // > 48h later
    expect(() => m.rollback({ contractId: 'c1', targetVersion: '1.0.0', admin: 'GADMIN' }))
      .toThrow(/RollbackWindowExpired/);
  });

  it('rejects missing admin', () => {
    const regPath = tmp();
    const m = new UpgradeManager({ registryPath: regPath });
    expect(() => m.register_contract({ contractId: 'c1', name: 'r', version: '1.0.0', admin: '' as any }))
      .toThrow(/admin/);
  });

  it('returns last 5 upgrades in reverse-chronological order', () => {
    let t = new Date('2026-01-01T00:00:00Z').getTime();
    const regPath = tmp();
    const m = new UpgradeManager({ registryPath: regPath, now: () => new Date(t) });
    m.register_contract({ contractId: 'c1', name: 'r', version: '1.0.0', admin: 'A', wasmHash: 'h0' });
    for (let i = 1; i <= 6; i++) {
      t += 1000;
      m.upgrade({ contractId: 'c1', newVersion: `1.0.${i}`, newWasmHash: `h${i}`, admin: 'A' });
    }
    const v = m.get_contract_version('c1')!;
    expect(v.history).toHaveLength(5);
    expect(v.history[0].version).toBe('1.0.6');
    expect(v.history[4].version).toBe('1.0.2');
  });
});
