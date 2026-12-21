import { parseSplitRecord, PaymentSplitterSDK, PaymentSplitterError } from '../src/payment/paymentSplitter';

describe('PaymentSplitter TS client', () => {
  it('parses SplitRecord with agent addresses and allocated amounts', () => {
    const raw = {
      task_id: 7,
      coordinator: 'GCOORD',
      token: 'CTOKEN',
      total_amount: '1000',
      recipients: [
        { agent: 'GA1', weight_bps: 2000, amount: '200', paid: false },
        { agent: 'GA2', weight_bps: 8000, amount: '800', paid: true },
      ],
      completed: true,
      released: false,
      refunded: false,
    };

    const rec = parseSplitRecord(raw);
    expect(rec.task_id).toBe(7);
    expect(rec.coordinator).toBe('GCOORD');
    expect(rec.total_amount).toBe(1000n);
    expect(rec.recipients).toHaveLength(2);
    expect(rec.recipients[0]).toEqual({ agent: 'GA1', weight_bps: 2000, amount: 200n, paid: false });
    expect(rec.recipients[1].agent).toBe('GA2');
    expect(rec.recipients[1].amount).toBe(800n);
    expect(rec.completed).toBe(true);
  });

  it('SDK maps createSplit args to contract call', async () => {
    const calls: any[] = [];
    const client = {
      create_split: (args: any) => ({ signAndSend: async () => { calls.push(['create', args]); }, simulate: async () => null }),
      mark_completed: (args: any) => ({ signAndSend: async () => { calls.push(['mark', args]); }, simulate: async () => null }),
      release_split: (args: any) => ({ signAndSend: async () => { calls.push(['release', args]); }, simulate: async () => null }),
      refund_split: (args: any) => ({ signAndSend: async () => { calls.push(['refund', args]); }, simulate: async () => null }),
      get_split: (args: any) => ({ signAndSend: async () => null, simulate: async () => ({
        task_id: args.task_id, coordinator: 'GC', token: 'CT', total_amount: '10',
        recipients: [{ agent: 'GA', weight_bps: 10000, amount: '10', paid: false }],
        completed: false, released: false, refunded: false,
      }) }),
    };
    const sdk = new PaymentSplitterSDK(client as any);
    await sdk.createSplit({ taskId: 1, coordinator: 'GC', token: 'CT', recipients: [{ agent: 'GA', weightBps: 10000 }], totalAmount: 10n });
    expect(calls[0][0]).toBe('create');
    expect(calls[0][1].recipients[0]).toEqual({ agent: 'GA', weight_bps: 10000 });

    const got = await sdk.getSplit(1);
    expect(got?.recipients[0].agent).toBe('GA');
  });

  it('exposes error codes', () => {
    expect(PaymentSplitterError.WeightsMustSum10000).toBe(3);
    expect(PaymentSplitterError.PartiallyReleased).toBe(4);
  });
});
