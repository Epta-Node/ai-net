#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS_DIR = path.join(ROOT, 'contracts');
const OUTPUT_PATH = path.join(ROOT, 'docs', 'CONTRACT_FUNCTION_REFERENCE.md');

function collectRustFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === 'target') continue;
      out.push(...collectRustFiles(full));
    } else if (entry.name.endsWith('.rs') && !/test/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

function stripCfgTestBlocks(source) {
  const lines = source.split('\n');
  const out = [];
  let skipDepth = null;
  let braceDepth = 0;

  for (const line of lines) {
    if (skipDepth !== null) {
      for (const ch of line) {
        if (ch === '{') braceDepth++;
        else if (ch === '}') {
          braceDepth--;
          if (braceDepth === 0) {
            skipDepth = null;
            break;
          }
        }
      }
      continue;
    }
    if (/^\s*#\[cfg\(test\)\]\s*$/.test(line)) {
      skipDepth = 0;
      braceDepth = 0;
      continue;
    }
    out.push(line);
  }
  return out;
}

function stripLineComment(line) {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString && ch === '/' && line[i + 1] === '/') {
      return line.slice(0, i);
    }
  }
  return line;
}

function extractFunctions(lines) {
  const functions = [];
  let docs = [];
  let pendingDocs = [];
  let signatureLines = [];
  let inSignature = false;
  let angleDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  const flushSignature = () => {
    if (signatureLines.length === 0) return;
    const raw = signatureLines.map(stripLineComment).join(' ').replace(/\s+/g, ' ').trim();
    const match = raw.match(/^pub\s+(?:const\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (match) {
      const name = match[1];
      const bodyIdx = raw.indexOf('{');
      const head = (bodyIdx === -1 ? raw : raw.slice(0, bodyIdx)).trim();
      const openParen = head.indexOf('(', match.index + match[0].length);
      let depth = 0;
      let closeParen = -1;
      for (let i = openParen; i < head.length; i++) {
        if (head[i] === '(') depth++;
        else if (head[i] === ')') {
          depth--;
          if (depth === 0) {
            closeParen = i;
            break;
          }
        }
      }
      if (openParen !== -1 && closeParen !== -1) {
        const prefix = head.slice(0, openParen).replace(/\s+/g, ' ').trim();
        const params = head.slice(openParen + 1, closeParen).replace(/\s+/g, ' ').trim();
        const ret = head.slice(closeParen + 1).replace(/\s+/g, ' ').trim();
        const signature = [`${prefix}(${params})`, ret].filter(Boolean).join(' ');
        functions.push({ name, signature, docs: docs.join('\n').trim() });
      }
    }
    signatureLines = [];
    inSignature = false;
    angleDepth = 0;
    parenDepth = 0;
    bracketDepth = 0;
    docs = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (inSignature) {
      signatureLines.push(trimmed);
      const clean = stripLineComment(trimmed);
      for (const ch of clean) {
        if (ch === '<') angleDepth++;
        else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
        else if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
        else if (ch === '[') bracketDepth++;
        else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      }
      if (clean.includes('{') && parenDepth === 0 && angleDepth === 0 && bracketDepth === 0) {
        flushSignature();
      }
      continue;
    }

    if (trimmed.startsWith('///')) {
      pendingDocs.push(trimmed.slice(3).replace(/^ ?/, ''));
      continue;
    }

    if (/^pub\s+(?:const\s+)?fn\s+/.test(trimmed)) {
      docs = pendingDocs;
      pendingDocs = [];
      signatureLines = [trimmed];
      const clean = stripLineComment(trimmed);
      for (const ch of clean) {
        if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
        else if (ch === '<') angleDepth++;
        else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
        else if (ch === '[') bracketDepth++;
        else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      }
      if (clean.includes('{') && parenDepth === 0 && angleDepth === 0 && bracketDepth === 0) {
        flushSignature();
      } else {
        inSignature = true;
      }
      continue;
    }

    if (trimmed === '' || trimmed.startsWith('#[')) continue;
    pendingDocs = [];
  }
  flushSignature();
  return functions;
}

const byContract = new Map();
for (const contractDir of fs.readdirSync(CONTRACTS_DIR, { withFileTypes: true })) {
  if (!contractDir.isDirectory()) continue;
  const srcDir = path.join(CONTRACTS_DIR, contractDir.name, 'src');
  const functions = [];
  for (const file of collectRustFiles(srcDir)) {
    const source = fs.readFileSync(file, 'utf8');
    functions.push(...extractFunctions(stripCfgTestBlocks(source)));
  }
  if (functions.length > 0) {
    functions.sort((a, b) => a.name.localeCompare(b.name) || a.signature.localeCompare(b.signature));
    byContract.set(contractDir.name, functions);
  }
}

const sections = ['# Contract Function Reference', '', 'Generated from Rust `pub fn` signatures and doc comments by `npm run docs:contracts`.', ''];
for (const contract of [...byContract.keys()].sort()) {
  sections.push(`## ${contract}`, '');
  for (const fn of byContract.get(contract)) {
    sections.push(`### ${fn.name}`, '', '```rust', fn.signature, '```', '');
    if (fn.docs) {
      sections.push(...fn.docs.split('\n').map((line) => (line ? `> ${line}` : '>')), '');
    }
  }
}

fs.writeFileSync(OUTPUT_PATH, `${sections.join('\n').trimEnd()}\n`);
console.log(`Generated ${OUTPUT_PATH} (${byContract.size} contracts).`);
