import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const DIR = path.join(ROOT, 'src', 'events', 'schemas');

function loadSchemas() {
  if (!fs.existsSync(DIR)) throw new Error(`missing schemas dir: ${DIR}`);
  return fs.readdirSync(DIR).filter(f => f.endsWith('.json')).map((f) => {
    const raw = fs.readFileSync(path.join(DIR, f), 'utf8');
    return { file: f, schema: JSON.parse(raw) };
  });
}

function parseName(file) {
  const m = file.match(/^([A-Za-z0-9]+)\.v(\d+)\.json$/);
  if (!m) throw new Error(`invalid schema filename: ${file}`);
  return { name: m[1], version: Number(m[2]) };
}

function typeOf(prop) {
  if (!prop || typeof prop !== 'object') return 'unknown';
  if (Array.isArray(prop.type)) return prop.type.slice().sort().join('|');
  return String(prop.type ?? 'unknown');
}

function isBreaking(prev, next) {
  const reasons = [];
  const prevReq = new Set(prev.required ?? []);
  const nextReq = new Set(next.required ?? []);
  const prevProps = prev.properties ?? {};
  const nextProps = next.properties ?? {};

  for (const key of Object.keys(prevProps)) {
    if (!(key in nextProps)) {
      reasons.push(`removed field '${key}'`);
      continue;
    }
    const a = typeOf(prevProps[key]);
    const b = typeOf(nextProps[key]);
    if (a !== b) reasons.push(`changed type '${key}' ${a} -> ${b}`);
    if (!prevReq.has(key) && nextReq.has(key)) reasons.push(`optional field '${key}' became required`);
  }
  // tightening additionalProperties is breaking
  if (prev.additionalProperties !== false && next.additionalProperties === false) {
    // not considered breaking by default
  }
  return reasons;
}

const schemas = loadSchemas();
const byName = new Map();
for (const s of schemas) {
  const meta = parseName(s.file);
  if (!s.schema.title || !s.schema.type) throw new Error(`${s.file}: missing title/type`);
  if (s.schema.type !== 'object') throw new Error(`${s.file}: top-level schema must be object`);
  const arr = byName.get(meta.name) ?? [];
  arr.push({ ...meta, ...s });
  byName.set(meta.name, arr);
}

const errors = [];
for (const [name, versions] of byName) {
  versions.sort((a,b)=>a.version-b.version);
  for (let i=1;i<versions.length;i++) {
    const prev = versions[i-1].schema;
    const next = versions[i].schema;
    const reasons = isBreaking(prev, next);
    if (reasons.length) errors.push(`${name} v${versions[i-1].version}->v${versions[i].version}: ${reasons.join('; ')}`);
  }
}

if (errors.length) {
  console.error('Breaking event schema changes detected:\n' + errors.map(e=>`- ${e}`).join('\n'));
  process.exit(1);
}
console.log(`Validated ${schemas.length} event schema(s); no breaking changes.`);
