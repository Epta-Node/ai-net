import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const forbidden = [/mockServiceWorker/i, /\bsetupWorker\b/, /\bmsw\b/i];

if (!existsSync(distDir)) {
  console.error('[check-no-msw] dist/ not found; run `vite build` first.');
  process.exit(1);
}

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
    } else if (/\.(js|mjs|html|json|map)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

const offenders = [];
for (const file of walk(distDir)) {
  const source = readFileSync(file, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(source)) {
      offenders.push(`${path.relative(distDir, file)} matched ${pattern}`);
    }
  }
}

if (offenders.length > 0) {
  console.error('[check-no-msw] MSW code found in production build:');
  for (const offender of offenders) console.error(`  - ${offender}`);
  process.exit(1);
}

console.log('[check-no-msw] production bundle contains no MSW code.');
