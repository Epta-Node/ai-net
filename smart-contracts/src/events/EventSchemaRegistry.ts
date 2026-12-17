import fs from 'node:fs';
import path from 'node:path';

export type JsonSchema = {
  title?: string;
  type?: string;
  required?: string[];
  properties?: Record<string, { type?: string | string[]; additionalProperties?: unknown; items?: unknown }>;
  additionalProperties?: boolean;
};

export class EventSchemaRegistry {
  private schemas = new Map<string, JsonSchema>();

  constructor(private dir: string) {
    this.load();
  }

  private load() {
    for (const f of fs.readdirSync(this.dir).filter((x) => x.endsWith('.json'))) {
      const schema = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as JsonSchema;
      const m = f.match(/^([A-Za-z0-9]+)\.v(\d+)\.json$/);
      if (!m || !schema.title) continue;
      this.schemas.set(`${m[1]}.v${m[2]}`, schema);
      this.schemas.set(m[1], schema); // latest alias by load order; files sorted by caller if needed
    }
  }

  validate(payload: unknown, eventName: string): { valid: boolean; errors: string[] } {
    const schema = this.schemas.get(eventName);
    if (!schema) return { valid: false, errors: [`unknown event schema: ${eventName}`] };
    const errors: string[] = [];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, errors: ['payload must be an object'] };
    }
    const rec = payload as Record<string, unknown>;
    for (const req of schema.required ?? []) {
      if (!(req in rec)) errors.push(`missing required field: ${req}`);
    }
    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(rec)) {
      const p = props[k];
      if (!p) { if (schema.additionalProperties === false) errors.push(`unexpected field: ${k}`); continue; }
      const t = Array.isArray(p.type) ? p.type : [p.type];
      if (t[0] && typeof v !== t[0]) errors.push(`field ${k} expected ${t.join('|')}`);
    }
    return { valid: errors.length === 0, errors };
  }
}
