import { GasEstimator, checkComputeLimit } from '../src/utils/gasEstimator';
import { checkBaselines, parseGasReport } from '../src/utils/gasBaseline';

describe('GasEstimator', () => {
  it('parses simulateTransaction result', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        result: {
          minResourceFee: '12345',
          cost: { cpuInsns: '200000', memBytes: '50000' },
        },
      }),
      text: async () => '',
    }) as any;

    const est = new GasEstimator({ rpcUrl: 'http://localhost:9999', fetchImpl: mockFetch });
    const res = await est.estimateFromXdr({ contract: 'registry', fn: 'registerAgent', xdrTransaction: 'AAAA' });
    expect(res.cpuInstructions).toBe(200000);
    expect(res.memoryBytes).toBe(50000);
    expect(res.estimatedFeeXlm).toBe('0.0012345');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('warns at >=90% of 2M limit and fails above', () => {
    expect(checkComputeLimit(1_800_000).warning).toMatch(/>=90%/);
    expect(checkComputeLimit(2_000_001).ok).toBe(false);
    expect(checkComputeLimit(100).warning).toBeUndefined();
  });
});

describe('gas baseline check', () => {
  it('detects regression > tolerance', () => {
    const report = parseGasReport('GAS_MEASURE registry::register instructions=120 memory=10\n');
    const { failures, missing } = checkBaselines(report, {
      tolerance_percent: 10,
      entrypoints: { 'registry::register': { instructions: 100, memory_bytes: 10 } },
    });
    expect(missing).toEqual([]);
    expect(failures).toHaveLength(1);
    expect(failures[0].pctOver).toBeCloseTo(20);
  });

  it('passes within tolerance', () => {
    const report = parseGasReport('GAS_MEASURE registry::register instructions=105 memory=10\n');
    const { failures } = checkBaselines(report, {
      tolerance_percent: 10,
      entrypoints: { 'registry::register': { instructions: 100, memory_bytes: 10 } },
    });
    expect(failures).toHaveLength(0);
  });
});
