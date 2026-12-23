#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOYMENTS_DIR = path.join(ROOT, 'deployments');

const ALLOWED_CONTRACTS = new Set([
  'agent-registry',
  'agent-bidding',
  'task-store',
  'error-resolver',
  'error-registry',
]);

const REQUIRED_TOP_LEVEL = [
  'network',
  'rpc_url',
  'horizon_url',
  'deployed_at',
  'contracts',
  'upgrade_verification',
  'deployment_history',
];

const REQUIRED_CONTRACT_FIELDS = [
  'contract_id',
  'wasm_hash',
  'version',
  'admin',
  'upgrade_function',
  'version_function',
];

const REQUIRED_UPGRADE_FIELDS = [
  'script',
  'network',
  'verification_network',
  'requires_live_testnet',
  'contracts',
];

const NETWORKS = new Set(['testnet', 'futurenet', 'mainnet']);
const HEX_64 = /^[a-f0-9]{64}$/i;
const STELLAR_CONTRACT_ID = /^C[A-Z2-7]{55}$/;

function fail(file, field, message) {
  return `${file}: ${field} ${message}`;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isChecksumId(value) {
  return HEX_64.test(value) || STELLAR_CONTRACT_ID.test(value);
}

function validateContractEntry(file, name, entry, errors) {
  const prefix = `contracts.${name}`;
  if (!ALLOWED_CONTRACTS.has(name)) {
    errors.push(fail(file, prefix, `unknown contract name '${name}'`));
    return;
  }
  if (!isObject(entry)) {
    errors.push(fail(file, prefix, 'must be an object'));
    return;
  }
  for (const field of REQUIRED_CONTRACT_FIELDS) {
    if (!(field in entry)) {
      errors.push(fail(file, `${prefix}.${field}`, 'is required'));
    }
  }
  for (const key of Object.keys(entry)) {
    if (!REQUIRED_CONTRACT_FIELDS.includes(key)) {
      errors.push(fail(file, `${prefix}.${key}`, 'is not an allowed field'));
    }
  }

  if ('contract_id' in entry) {
    const v = entry.contract_id;
    if (v !== null && (typeof v !== 'string' || !isChecksumId(v))) {
      errors.push(fail(file, `${prefix}.contract_id`, 'must be null or a checksum-shaped contract id'));
    }
  }
  if ('wasm_hash' in entry) {
    const v = entry.wasm_hash;
    if (v !== null && (typeof v !== 'string' || !HEX_64.test(v))) {
      errors.push(fail(file, `${prefix}.wasm_hash`, 'must be null or a 64-char hex checksum'));
    }
  }
  if ('version' in entry && (typeof entry.version !== 'string' || entry.version.length === 0)) {
    errors.push(fail(file, `${prefix}.version`, 'must be a non-empty string'));
  }
  if ('admin' in entry) {
    const v = entry.admin;
    if (v !== null && (typeof v !== 'string' || v.length === 0)) {
      errors.push(fail(file, `${prefix}.admin`, 'must be null or a non-empty string'));
    }
  }
  for (const f of ['upgrade_function', 'version_function']) {
    if (f in entry && (typeof entry[f] !== 'string' || entry[f].length === 0)) {
      errors.push(fail(file, `${prefix}.${f}`, 'must be a non-empty string'));
    }
  }
}

function validateManifest(filePath) {
  const file = path.relative(ROOT, filePath);
  const errors = [];
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    return [fail(file, 'json', `is not valid JSON: ${err.message}`)];
  }

  if (!isObject(manifest)) return [fail(file, 'manifest', 'must be a JSON object')];

  for (const field of REQUIRED_TOP_LEVEL) {
    if (!(field in manifest)) errors.push(fail(file, field, 'is required'));
  }
  for (const key of Object.keys(manifest)) {
    if (!REQUIRED_TOP_LEVEL.includes(key)) {
      errors.push(fail(file, key, 'is not an allowed field'));
    }
  }

  if ('network' in manifest) {
    if (typeof manifest.network !== 'string' || !NETWORKS.has(manifest.network)) {
      errors.push(fail(file, 'network', "must be one of: testnet, futurenet, mainnet"));
    }
  }
  for (const f of ['rpc_url', 'horizon_url']) {
    if (f in manifest && (typeof manifest[f] !== 'string' || !/^https?:\/\/.+/.test(manifest[f]))) {
      errors.push(fail(file, f, 'must be an http(s) URL'));
    }
  }
  if ('deployed_at' in manifest) {
    const v = manifest.deployed_at;
    if (v !== null && (typeof v !== 'string' || Number.isNaN(Date.parse(v)))) {
      errors.push(fail(file, 'deployed_at', 'must be null or an ISO date string'));
    }
  }
  if ('deployment_history' in manifest && !Array.isArray(manifest.deployment_history)) {
    errors.push(fail(file, 'deployment_history', 'must be an array'));
  }

  if ('contracts' in manifest) {
    if (!isObject(manifest.contracts)) {
      errors.push(fail(file, 'contracts', 'must be an object'));
    } else {
      for (const [name, entry] of Object.entries(manifest.contracts)) {
        validateContractEntry(file, name, entry, errors);
      }
    }
  }

  if ('upgrade_verification' in manifest) {
    const uv = manifest.upgrade_verification;
    const prefix = 'upgrade_verification';
    if (!isObject(uv)) {
      errors.push(fail(file, prefix, 'must be an object'));
    } else {
      for (const field of REQUIRED_UPGRADE_FIELDS) {
        if (!(field in uv)) errors.push(fail(file, `${prefix}.${field}`, 'is required'));
      }
      for (const key of Object.keys(uv)) {
        if (!REQUIRED_UPGRADE_FIELDS.includes(key)) {
          errors.push(fail(file, `${prefix}.${key}`, 'is not an allowed field'));
        }
      }
      if ('script' in uv && (typeof uv.script !== 'string' || uv.script.length === 0)) {
        errors.push(fail(file, `${prefix}.script`, 'must be a non-empty string'));
      }
      for (const f of ['network', 'verification_network']) {
        if (f in uv && (typeof uv[f] !== 'string' || !NETWORKS.has(uv[f]))) {
          errors.push(fail(file, `${prefix}.${f}`, 'must be one of: testnet, futurenet, mainnet'));
        }
      }
      if ('requires_live_testnet' in uv && typeof uv.requires_live_testnet !== 'boolean') {
        errors.push(fail(file, `${prefix}.requires_live_testnet`, 'must be a boolean'));
      }
      if ('contracts' in uv) {
        if (!Array.isArray(uv.contracts)) {
          errors.push(fail(file, `${prefix}.contracts`, 'must be an array'));
        } else {
          uv.contracts.forEach((name, i) => {
            if (typeof name !== 'string' || !ALLOWED_CONTRACTS.has(name)) {
              errors.push(fail(file, `${prefix}.contracts[${i}]`, `unknown contract name '${name}'`));
            }
          });
        }
      }
      if ('network' in manifest && 'network' in uv && manifest.network !== uv.network) {
        errors.push(fail(file, `${prefix}.network`, `must match top-level network '${manifest.network}'`));
      }
    }
  }

  return errors;
}

function collectManifestFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json') || name.endsWith('.json.template'))
    .sort()
    .map((name) => path.join(dir, name));
}

const files = collectManifestFiles(DEPLOYMENTS_DIR);
if (files.length === 0) {
  console.error(`No deployment manifests found in ${path.relative(ROOT, DEPLOYMENTS_DIR)}`);
  process.exit(1);
}

const errors = files.flatMap(validateManifest);
if (errors.length > 0) {
  console.error('Deployment manifest validation failed:');
  for (const err of errors) console.error(`- ${err}`);
  process.exit(1);
}

console.log(`Validated ${files.length} deployment manifest(s).`);
