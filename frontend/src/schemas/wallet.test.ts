import { describe, expect, it } from 'vitest';
import { isValidStellarAddress, walletTransferSchema } from './wallet';

const destination = 'GCKQTK6ZM3LEH44YPTHFXMXCKEN2TDLGEEKHYPSYHME4U43WBSJNZ4Z3';

describe('isValidStellarAddress', () => {
  it('accepts a valid Stellar account ID', () => expect(isValidStellarAddress(destination)).toBe(true));
  it.each([
    ['', 'not-an-address'],
    ['bad checksum', `${destination.slice(0, -1)}2`],
    ['truncated', destination.slice(0, -1)],
    ['lowercased', destination.toLowerCase()],
    ['contract address', 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE'],
  ])('rejects %s', (_label, address) => expect(isValidStellarAddress(address)).toBe(false));
});

describe('walletTransferSchema destination', () => {
  it('accepts a valid address, trimming whitespace', () => {
    expect(walletTransferSchema.parse({ destination: `  ${destination}  `, amount: 1 }).destination).toBe(destination);
  });
  it('rejects an invalid address with a field error', () => {
    const result = walletTransferSchema.safeParse({ destination: 'GNOTAREALADDRESS', amount: 1 });
    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors.destination).toEqual(['Invalid Stellar address']);
  });
});

describe('wallet transfer memo validation', () => {
  it('accepts text memos within the 28-byte limit', () => {
    expect(walletTransferSchema.safeParse({ destination, amount: 1, memoType: 'text', memo: 'payment-123' }).success).toBe(true);
    expect(walletTransferSchema.safeParse({ destination, amount: 1, memoType: 'text', memo: '😀'.repeat(8) }).success).toBe(false);
  });

  it('requires numeric values for ID memos', () => {
    expect(walletTransferSchema.safeParse({ destination, amount: 1, memoType: 'id', memo: '12345' }).success).toBe(true);
    expect(walletTransferSchema.safeParse({ destination, amount: 1, memoType: 'id', memo: 'abc123' }).success).toBe(false);
  });
});
