import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const DIR = path.join(ROOT, 'src', 'events', 'schemas');
const OUT = path.join(ROOT, 'src', 'events', 'types.ts');

function tsType(prop) {
  if (!prop) return 'unknown';
  if (prop.enum) return prop.enum.map((v)=>JSON.stringify(v)).join(' | ');
  const t = prop.type;
  if (t === 'string') return 'string';
  if (t === 'integer' || t === 'number') return 'number';
  if (t === 'boolean') return 'boolean';
  if (t === 'object') {
    const ap = prop.additionalProperties;
    if (ap && typeof ap === 'object') return `Record<string, ${tsType(ap)}>`;
    return 'Record<string, unknown>';
  }
  if (t === 'array') return `${tsType(prop.items)}[]`;
  return 'unknown';
}

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f=>f.endsWith('.json')).sort() : [];
const blocks = [];
blocks.push('// GENERATED FILE - run `npm run events:codegen`. Do not hand-edit.');
blocks.push('');
for (const f of files) {
  const schema = JSON.parse(fs.readFileSync(path.join(DIR,f),'utf8'));
  const name = schema.title || f.replace(/\.json$/,'').replace(/[^A-Za-z0-9]/g,'_');
  const req = new Set(schema.required ?? []);
  const props = schema.properties ?? {};
  blocks.push(`export interface ${name} {`);
  for (const [k,v] of Object.entries(props)) {
    const opt = req.has(k) ? '' : '?';
    blocks.push(`  ${k}${opt}: ${tsType(v)};`);
  }
  blocks.push('}');
  blocks.push('');
}
const union = files.map(f=> {
  const schema = JSON.parse(fs.readFileSync(path.join(DIR,f),'utf8'));
  return schema.title;
}).filter(Boolean);
blocks.push(`export type ContractEventPayload = ${union.length ? union.join(' | ') : 'never'};`);
blocks.push('');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, blocks.join('\n'));
console.log(`Generated ${path.relative(ROOT, OUT)} from ${files.length} schema(s).`);
