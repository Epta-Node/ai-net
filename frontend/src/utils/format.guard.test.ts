import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * #732 guard: components and pages must format through `utils/format` rather
 * than calling `toFixed()` / `toLocale*String()` directly. Those calls ignore
 * the user's chosen locale and are the reason formatting drifted across the UI.
 */

const SRC_ROOT = path.resolve(process.cwd(), 'src');
const SCAN_DIRS = ['components', 'pages'];
const FORBIDDEN = /\.(toFixed|toLocaleString|toLocaleDateString|toLocaleTimeString)\(/g;

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...collectSourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry) || /\.spec\.(ts|tsx)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

describe('format centralisation guard', () => {
  it('has no raw toFixed/toLocale* calls in components or pages', () => {
    const offenders: string[] = [];

    for (const dir of SCAN_DIRS) {
      for (const file of collectSourceFiles(path.join(SRC_ROOT, dir))) {
        const source = readFileSync(file, 'utf8');
        const matches = source.match(FORBIDDEN);
        if (matches && matches.length > 0) {
          offenders.push(`${path.relative(SRC_ROOT, file)}: ${matches.join(', ')}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
