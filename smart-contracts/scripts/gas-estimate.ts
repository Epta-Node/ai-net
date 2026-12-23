#!/usr/bin/env node
/**
 * gas-estimate.ts
 *
 * Simulates a Soroban contract invocation via RPC simulateTransaction and
 * prints compute units, memory, ledger I/O and estimated XLM fee.
 *
 * Usage:
 *   npx ts-node scripts/gas-estimate.ts --contract registry --function registerAgent --args '{"id":"a1"}'
 *   npx ts-node scripts/gas-estimate.ts --contract registry --function registerAgent --xdr <base64-tx>
 *
 * Notes:
 * - If --xdr is provided it is used directly for simulateTransaction.
 * - Otherwise this tool prints a template and exits non-zero asking for --xdr,
 *   because building a full invokeHostFunction XDR requires contract-specific
 *   bindings and a funded/source account. CI uses recorded baselines instead.
 */

import { GasEstimator, checkComputeLimit } from '../src/utils/gasEstimator';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

async function main() {
  const contract = arg('contract');
  const fn = arg('function');
  const xdr = arg('xdr');
  const rpcUrl = arg('rpc') || process.env.SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';

  if (!contract || !fn) {
    console.error('Usage: gas-estimate.ts --contract <name> --function <name> [--xdr <base64>] [--rpc <url>]');
    process.exit(2);
  }

  if (!xdr) {
    console.error('No --xdr provided. Supply a base64 invokeHostFunction TransactionEnvelope XDR to simulate.');
    console.error('Example: --xdr AAAA...  (build via stellar-sdk / soroban-cli)');
    process.exit(2);
  }

  const estimator = new GasEstimator({ rpcUrl });
  const estimate = await estimator.estimateFromXdr({ contract, fn, xdrTransaction: xdr });
  const limit = checkComputeLimit(estimate.cpuInstructions);

  console.log(`Contract: ${estimate.contract}`);
  console.log(`Function: ${estimate.fn}`);
  console.log(`CPU instructions: ${estimate.cpuInstructions}`);
  console.log(`Memory bytes: ${estimate.memoryBytes}`);
  console.log(`Ledger read bytes: ${estimate.ledgerReadBytes}`);
  console.log(`Ledger write bytes: ${estimate.ledgerWriteBytes}`);
  console.log(`Estimated fee (XLM): ${estimate.estimatedFeeXlm}`);
  if (limit.warning) console.log(limit.warning);
  if (!limit.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
