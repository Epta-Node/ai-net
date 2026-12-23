#!/usr/bin/env node
/**
 * WCAG 2.1 AA contrast gate for the design tokens (#1024).
 *
 *   node scripts/check-contrast.mjs [stylesheet ...]
 *
 * Reads the dark and light token rules of src/styles/tokens.css and the
 * overrides in src/styles/global.css (in cascade order), resolves var()
 * references, composites translucent colours over the surface they sit on,
 * and checks every pair in PAIRS:
 *   - body text tokens on every page surface: 4.5:1 (SC 1.4.3)
 *   - white labels on filled primary buttons: 4.5:1
 *   - the keyboard focus ring on every page surface: 3:1 (SC 1.4.11)
 *
 * Prints a table and exits 1 if any pair falls below its threshold (2 if the
 * file cannot be parsed), so CI fails on a regression.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const TEXT_AA = 4.5;
export const NON_TEXT_AA = 3;

/**
 * The selectors <html> matches in each theme: always :root, plus the theme
 * class. Token rules are applied in source order, as the cascade does.
 */
export const THEMES = {
  dark: [':root', '.theme-dark'],
  light: [':root', '.theme-light'],
};

const ROOT_SELECTORS = new Set(Object.values(THEMES).flat());

/** Stylesheets that declare tokens, in the order global.css imports them. */
const TOKEN_FILES = ['../src/styles/tokens.css', '../src/styles/global.css'];

const SURFACES = [
  '--surface-canvas',
  '--surface-primary',
  '--surface-secondary',
  '--surface-raised',
  '--surface-elevated',
];

const TEXT = ['--text-primary', '--text-secondary', '--text-muted', '--text-subtle'];

/** [foreground, background, minimum ratio] */
export const PAIRS = [
  ...TEXT.flatMap((fg) => SURFACES.map((bg) => [fg, bg, TEXT_AA])),
  ...SURFACES.map((bg) => ['--focus-ring-color', bg, NON_TEXT_AA]),
  // White labels on filled primary buttons, at rest and hovered.
  ['--text-inverse', '--primary-solid', TEXT_AA],
  ['--text-inverse', '--primary-solid-hover', TEXT_AA],
  // Text on recessed panels.
  ...TEXT.flatMap((fg) => ['--surface-sunken', '--surface-sunken-hover'].map((bg) => [fg, bg, TEXT_AA])),
];

/** Custom properties a theme ends up with after the cascade over `css`. */
export function collectTheme(css, selectors) {
  const vars = {};
  let matched = false;
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const list = rule[1].split(',').map((sel) => sel.trim());
    // Only root-level token rules; `.theme-light .card {}` and the like are not tokens.
    if (!list.every((sel) => ROOT_SELECTORS.has(sel))) continue;
    // Like the browser: the rule applies when any of its selectors matches <html>.
    if (!list.some((sel) => selectors.includes(sel))) continue;
    matched = true;
    for (const m of rule[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  }
  if (!matched) throw new Error(`no token rules for ${selectors.join(' + ')}`);
  return vars;
}

function resolveVar(vars, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`circular token reference: ${name}`);
  seen.add(name);
  const raw = vars[name];
  if (raw === undefined) throw new Error(`token not defined: ${name}`);
  const ref = raw.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (!ref) return raw;
  if (vars[ref[1]] === undefined && ref[2]) return ref[2].trim();
  return resolveVar(vars, ref[1], seen);
}

/** Parse #rgb, #rrggbb, #rrggbbaa, rgb() or rgba() into [r, g, b, a]. */
export function parseColor(value) {
  const v = value.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let hex = m[1];
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
    if (hex.length !== 6 && hex.length !== 8) throw new Error(`bad colour: ${value}`);
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1];
  }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }
  throw new Error(`unsupported colour: ${value}`);
}

/** Source-over composite of `fg` on an opaque `bg`. */
export function composite([r, g, b, a], [br, bg, bb]) {
  return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1];
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(fg, bg) {
  const [l1, l2] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Every pair in every theme with its ratio and whether it passes. */
export function checkTokens(css, pairs = PAIRS, themes = THEMES) {
  const results = [];
  for (const [theme, selectors] of Object.entries(themes)) {
    const vars = collectTheme(css, selectors);
    for (const [fgName, bgName, min] of pairs) {
      const bgRaw = parseColor(resolveVar(vars, bgName));
      // Page surfaces are opaque; a translucent one would sit on the canvas.
      const bg = bgRaw[3] < 1 ? composite(bgRaw, parseColor(resolveVar(vars, '--surface-canvas'))) : bgRaw;
      const fg = composite(parseColor(resolveVar(vars, fgName)), bg);
      const ratio = contrastRatio(fg, bg);
      results.push({ theme, fg: fgName, bg: bgName, ratio, min, pass: ratio >= min });
    }
  }
  return results;
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const files = process.argv.length > 2 ? process.argv.slice(2) : TOKEN_FILES.map((f) => resolve(here, f));
  let results;
  try {
    results = checkTokens(files.map((f) => readFileSync(resolve(f), 'utf8')).join('\n'));
  } catch (err) {
    console.error(`check-contrast: ${err.message}`);
    process.exit(2);
  }
  const failures = results.filter((r) => !r.pass);
  for (const r of results) {
    const mark = r.pass ? 'ok  ' : 'FAIL';
    console.log(`${mark} ${r.theme.padEnd(5)} ${r.fg.padEnd(20)} on ${r.bg.padEnd(19)} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min}:1)`);
  }
  if (failures.length) {
    console.error(`\n${failures.length} token pair(s) below the WCAG AA threshold.`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length} token pairs meet WCAG AA.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
