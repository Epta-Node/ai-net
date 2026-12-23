import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isMockingEnabled } from './enabled';

const MAIN = readFileSync(
  path.resolve(process.cwd(), 'src/main.tsx'),
  'utf8',
);
const PACKAGE_JSON = JSON.parse(
  readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'),
);

describe('no MSW in production guards', () => {
  it('gates the mock worker behind the build-time production check', () => {
    expect(MAIN).toMatch(/!import\.meta\.env\.PROD\s*&&\s*isMockingEnabled\(/);
    expect(MAIN).toContain("import('./mocks/browser')");
    // No unconditional localhost auto-enable left behind.
    expect(MAIN).not.toMatch(/window\.location\.hostname\s*===\s*'localhost'/);
  });

  it('production always disables mocking even if the env flag is set', () => {
    expect(
      isMockingEnabled({ MODE: 'production', PROD: true, VITE_MSW_ENABLED: 'true' }),
    ).toBe(false);
  });

  it('wires the production-bundle scan into the build script', () => {
    expect(PACKAGE_JSON.scripts.build).toContain('node scripts/check-no-msw.mjs');
    expect(PACKAGE_JSON.scripts['check:no-msw']).toBe('node scripts/check-no-msw.mjs');
  });
});
