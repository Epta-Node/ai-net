/**
 * Gas estimation utility for Soroban contract calls (issue #1031).
 *
 * Uses the Soroban RPC `simulateTransaction` endpoint to estimate
 * resource consumption without submitting a transaction.
 */

export interface GasEstimate {
  contract: string;
  fn: string;
  cpuInstructions: number;
  memoryBytes: number;
  ledgerReadBytes: number;
  ledgerWriteBytes: number;
  readEntries: number;
  writeEntries: number;
  estimatedFeeXlm: string;
  raw?: unknown;
}

export interface GasEstimatorOptions {
  rpcUrl: string;
  /** Optional fetch implementation for testing */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface SimulateResult {
  minResourceFee?: string;
  cost?: {
    cpuInsns?: string;
    memBytes?: string;
  };
  transactionData?: string;
  latestLedger?: number;
  resources?: {
    instructions?: number;
    readBytes?: number;
    writeBytes?: number;
  };
}

export function stroopsToXlm(stroops: bigint): string {
  const s = stroops.toString().padStart(8, '0');
  return `${s.slice(0, s.length - 7)}.${s.slice(-7)}`;
}

export class GasEstimator {
  private rpcUrl: string;
  private fetchImpl: typeof fetch;
  private timeoutMs: number;

  constructor(opts: GasEstimatorOptions) {
    this.rpcUrl = opts.rpcUrl.replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 15000;
  }

  /**
   * Simulate a contract call and return gas/resource estimates.
   * `xdrTransaction` is a base64 TransactionEnvelope XDR for the invokeHostFunction op.
   */
  async estimateFromXdr(args: {
    contract: string;
    fn: string;
    xdrTransaction: string;
  }): Promise<GasEstimate> {
    const result = await this.simulateTransaction(args.xdrTransaction);
    return this.parseResult(args.contract, args.fn, result);
  }

  async simulateTransaction(transactionXdr: string): Promise<SimulateResult> {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(this.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'simulateTransaction',
          params: { transaction: transactionXdr },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`simulateTransaction HTTP ${res.status}: ${await res.text()}`);
      }
      const json: any = await res.json();
      if (json.error) throw new Error(`simulateTransaction RPC error: ${JSON.stringify(json.error)}`);
      return (json.result ?? {}) as SimulateResult;
    } finally {
      clearTimeout(t);
    }
  }

  parseResult(contract: string, fn: string, result: SimulateResult): GasEstimate {
    const cpu = Number(result.cost?.cpuInsns ?? result.resources?.instructions ?? 0);
    const mem = Number(result.cost?.memBytes ?? 0);
    const readBytes = Number(result.resources?.readBytes ?? 0);
    const writeBytes = Number(result.resources?.writeBytes ?? 0);
    const feeStroops = BigInt(result.minResourceFee ?? '0');
    return {
      contract,
      fn,
      cpuInstructions: cpu,
      memoryBytes: mem,
      ledgerReadBytes: readBytes,
      ledgerWriteBytes: writeBytes,
      readEntries: 0,
      writeEntries: 0,
      estimatedFeeXlm: stroopsToXlm(feeStroops),
      raw: result,
    };
  }
}

export const COMPUTE_UNIT_HARD_LIMIT = 2_000_000;
export const WARN_THRESHOLD_RATIO = 0.9;

export function checkComputeLimit(cpuInstructions: number): { ok: boolean; warning?: string } {
  if (cpuInstructions > COMPUTE_UNIT_HARD_LIMIT) {
    return { ok: false, warning: `cpuInstructions ${cpuInstructions} exceeds hard limit ${COMPUTE_UNIT_HARD_LIMIT}` };
  }
  if (cpuInstructions >= COMPUTE_UNIT_HARD_LIMIT * WARN_THRESHOLD_RATIO) {
    return { ok: true, warning: `warning: cpuInstructions ${cpuInstructions} is >=90% of ${COMPUTE_UNIT_HARD_LIMIT} limit` };
  }
  return { ok: true };
}
