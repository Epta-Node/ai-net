import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// scripts/check-contrast.mjs is the CI gate for #1024; exercise it as CI does.
const script = path.resolve(__dirname, '../../scripts/check-contrast.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'contrast-'));

function run(...files: string[]): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [script, ...files], { encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status: number; stdout: string; stderr: string };
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
}

function tokens(darkMuted: string, extra = ''): string {
  const file = path.join(dir, `tokens-${Math.random().toString(36).slice(2)}.css`);
  const theme = (bg: string, fg: string, muted: string, ring: string) => `
  --surface-canvas: ${bg}; --surface-primary: ${bg}; --surface-secondary: ${bg};
  --surface-raised: ${bg}; --surface-elevated: ${bg};
  --text-primary: ${fg}; --text-secondary: ${fg}; --text-muted: ${muted};
  --text-subtle: ${fg}; --focus-ring-color: ${ring};
  --text-inverse: #ffffff; --primary-solid: #6d28d9; --primary-solid-hover: #5b21b6;
  --surface-sunken: var(--surface-secondary); --surface-sunken-hover: var(--surface-raised);`;
  writeFileSync(
    file,
    `:root,\n.theme-dark {${theme('#0a0e14', '#f5f7fa', darkMuted, '#a78bfa')}\n}\n` +
      `.theme-light {${theme('#ffffff', '#0a0e14', '#475569', '#6d28d9')}\n}\n${extra}`,
  );
  return file;
}

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('check-contrast.mjs', () => {
  it('passes on the shipped design tokens in both themes', () => {
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).not.toContain('FAIL');
    expect(out).toMatch(/dark .*--text-muted/);
    expect(out).toMatch(/light .*--text-muted/);
  });

  it('exits 1 and names the pair when muted text drops below 4.5:1', () => {
    const { code, out } = run(tokens('#3a4150'));
    expect(code).toBe(1);
    expect(out).toMatch(/FAIL dark\s+--text-muted\s+on --surface-canvas/);
  });

  it('composites translucent text over its surface before measuring', () => {
    // 60% slate on the dark canvas is ~3.4:1 even though the opaque colour passes.
    const { code, out } = run(tokens('rgba(148, 163, 184, 0.6)'));
    expect(code).toBe(1);
    expect(out).toMatch(/FAIL dark\s+--text-muted/);
  });

  it('applies later overrides the way the cascade does', () => {
    // A later dark-only rule fixes the dark theme and leaves light alone.
    expect(run(tokens('#3a4150', '.theme-dark { --text-muted: #94a3b8; }\n')).code).toBe(0);
    // A later :root rule matches <html> in the light theme too.
    const { code, out } = run(tokens('#94a3b8', ':root { --text-muted: #94a3b8; }\n'));
    expect(code).toBe(1);
    expect(out).toMatch(/FAIL light\s+--text-muted/);
    expect(out).not.toMatch(/FAIL dark/);
  });

  it('exits 2 when a token it checks is missing', () => {
    const file = path.join(dir, 'empty.css');
    writeFileSync(file, ':root { --text-primary: #fff; }\n.theme-light { }\n');
    expect(run(file).code).toBe(2);
  });
});
