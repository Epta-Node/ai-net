import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const CONTRACTS_DIR = path.join(ROOT, 'contracts');
const OUT_PATH = path.join(ROOT, 'docs', 'AUTH_COVERAGE.md');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else if (entry.name.endsWith('.rs')) out.push(p);
  }
  return out;
}

function lineOf(source, idx) {
  return source.slice(0, idx).split('\n').length;
}

function stripTests(source) {
  // crude but effective: ignore content from first #[cfg(test)] module onward
  const idx = source.search(/#\[cfg\(test\)\]/);
  return idx === -1 ? source : source.slice(0, idx);
}

function parseFns(source) {
  const scan = stripTests(source);
  const fns = [];
  const re = /pub\s+fn\s+([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*(?:->[\s\S]*?)?\{/g;
  for (const m of scan.matchAll(re)) {
    const prefixStart = Math.max(0, m.index - 20);
    const prefix = scan.slice(prefixStart, m.index);
    if (/pub\s*\(crate\)\s*$/.test(prefix) || /pub\s*\(super\)\s*$/.test(prefix)) continue;
    const name = m[1];
    const start = m.index ?? 0;
    let depth = 0;
    let end = start;
    for (let i = scan.indexOf('{', start); i < scan.length; i++) {
      const ch = scan[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    fns.push({ name, body: scan.slice(start, end), line: lineOf(scan, start), sig: m[2] ?? '' });
  }
  return fns;
}

function detectsAuth(body, sig) {
  const hasRequireAuth = /require_auth\s*\(/.test(body) || /require_auth\s*\(/.test(sig);
  const adminLike = /require_admin\s*\(/.test(body) || /is_admin\s*\(/.test(body) || /require_governance_member\s*\(/.test(body);
  const explicitAuthNames = ['caller', 'updater', 'agent', 'approver', 'proposer', 'submitter', 'voter', 'arbiter', 'executor', 'canceller', 'new_admin', 'old_admin', 'owner', 'member', 'filer', 'creator'];
  const hasExplicitCallerAuth = explicitAuthNames.some((n) => new RegExp(`\\b${n}\\.require_auth\\s*\\(`).test(body)) || /record\.owner\.require_auth\s*\(/.test(body);
  const hasCallerAllowlist = /(require_coordinator_or_admin|require_dispute_resolver|ensure_can_update|is_trusted_contract|require_trusted_caller|require_trusted_contract)/.test(body);
  const permissionless = /AUTH_PERMISSIONLESS/.test(body) || /permissionless/.test(body.toLowerCase());

  const kinds = [];
  if (hasRequireAuth || hasExplicitCallerAuth) kinds.push('require_auth');
  if (adminLike) kinds.push('admin_check');
  if (hasCallerAllowlist) kinds.push('allowlist');
  if (permissionless) kinds.push('permissionless');

  const allowlistWithoutAuth = hasCallerAllowlist && !(hasRequireAuth || hasExplicitCallerAuth || adminLike);
  if (kinds.length === 0) return { protected: false, kind: 'none', partial: false, permissionless: false };
  if (allowlistWithoutAuth) return { protected: false, kind: kinds.join('+') || 'allowlist_unauthed', partial: true, permissionless };
  return { protected: true, kind: kinds.join('+'), partial: false, permissionless };
}

function mutatesStorage(body) {
  // only flag actual contract storage mutations
  return /env\.storage\(\)\.(instance|persistent|temporary)\(\)\.(set|remove|update)\(/.test(body)
    || /storage\.(instance|persistent|temporary)\(\)\.(set|remove|update)\(/.test(body)
    || /\.storage\(\)\s*\n?\s*\.(instance|persistent|temporary)\(\)\s*\n?\s*\.(set|remove|update)\(/.test(body);
}

function contractNameFromPath(file) {
  const parts = file.split(path.sep);
  const idx = parts.lastIndexOf('contracts');
  if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
  return path.basename(path.dirname(file));
}

function shouldIgnoreFn(name) {
  return ['default_config', 'is_terminal', 'from_code'].includes(name);
}

// Scan contract entrypoints (lib.rs). Module helpers should be pub(crate) and are not external API.
const files = walk(CONTRACTS_DIR).filter((f) => f.endsWith('/src/lib.rs'));
const findings = [];

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const contract = contractNameFromPath(file);
  for (const fn of parseFns(source)) {
    if (shouldIgnoreFn(fn.name)) continue;
    const mut = mutatesStorage(fn.body);
    const auth = detectsAuth(fn.body, fn.sig);
    let status;
    if (auth.protected) status = '✅ Protected';
    else if (auth.partial) status = '⚠️ Partial';
    else status = mut ? '❌ Missing' : '✅ Protected';

    const authType = auth.kind === 'none' ? (mut ? 'none' : 'n/a (read-only)') : auth.kind;
    if (!auth.protected && !mut) {
      findings.push({ contract, function: fn.name, authType: 'n/a (read-only)', status: '✅ Protected', mutatesStorage: mut, file: path.relative(ROOT, file), line: fn.line });
      continue;
    }
    // Permissionless mutating functions must be explicitly marked and are reported as Protected (permissionless).
    if (!auth.protected && mut && auth.permissionless) {
      findings.push({ contract, function: fn.name, authType: 'permissionless (explicit)', status: '✅ Protected', mutatesStorage: mut, file: path.relative(ROOT, file), line: fn.line });
      continue;
    }
    findings.push({ contract, function: fn.name, authType, status, mutatesStorage: mut, file: path.relative(ROOT, file), line: fn.line });
  }
}

findings.sort((a, b) => a.contract.localeCompare(b.contract) || a.file.localeCompare(b.file) || a.line - b.line);

const lines = [];
lines.push('# Auth Coverage Report');
lines.push('');
lines.push('Generated from a static scan of Soroban contract `pub fn` functions.');
lines.push('');
lines.push('Legend: ✅ Protected (require_auth/admin/allowlist+auth), ⚠️ Partial (allowlist without explicit auth), ❌ Missing (storage-mutating without auth).');
lines.push('');
lines.push('| Contract | Function | Auth Type | Mutates Storage | Status | Location |');
lines.push('|---|---|---|---:|---|---|');
for (const f of findings) {
  lines.push(`| ${f.contract} | ${f.function} | ${f.authType} | ${f.mutatesStorage ? 'yes' : 'no'} | ${f.status} | \`${f.file}:${f.line}\` |`);
}
lines.push('');
const missingMutating = findings.filter((f) => f.mutatesStorage && f.status === '❌ Missing');
const partial = findings.filter((f) => f.status === '⚠️ Partial');
lines.push('## Summary');
lines.push('');
lines.push(`- Total functions scanned: ${findings.length}`);
lines.push(`- Protected: ${findings.filter((f) => f.status === '✅ Protected').length}`);
lines.push(`- Partial: ${partial.length}`);
lines.push(`- Missing (storage-mutating): ${missingMutating.length}`);
lines.push('');
if (missingMutating.length > 0) {
  lines.push('### Missing auth on storage-mutating functions');
  lines.push('');
  for (const f of missingMutating) lines.push(`- ${f.contract}::${f.function} (${f.file}:${f.line})`);
  lines.push('');
}
if (partial.length > 0) {
  lines.push('### Partial (manual review)');
  lines.push('');
  for (const f of partial) lines.push(`- ${f.contract}::${f.function} (${f.file}:${f.line})`);
  lines.push('');
}

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, lines.join('\n') + '\n');

console.log(`Auth coverage report written to ${path.relative(ROOT, OUT_PATH)}`);
console.log(`Missing storage-mutating auth: ${missingMutating.length}`);
console.log(`Partial: ${partial.length}`);
if (missingMutating.length > 0) process.exit(1);
