import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, filtersFromSearchParams, filtersToSearchParams } from './agentRegistry';

describe('agent filter URL round trips', () => {
  it.each([
    ['capability set', 'caps=research%2Caudit', { capabilities: ['research', 'audit'] }],
    ['price range', 'pmin=0.5&pmax=1.2', { priceMin: 0.5, priceMax: 1.2 }],
    ['status', 'status=inactive', { status: 'inactive' }],
    ['table sort', 'sort=price&dir=asc', { sortKey: 'price', sortDir: 'asc' }],
    ['card sort', 'sortBy=price_desc', { sortBy: 'price_desc' }],
    ['search', 'q=research', { query: 'research' }],
  ] as const)('%s restores and serializes exactly', (_name, query, expected) => {
    const restored = filtersFromSearchParams(new URLSearchParams(query));
    expect(restored).toMatchObject(expected);
    expect(new URLSearchParams(filtersToSearchParams(restored)).toString()).toBe(query);
  });

  it('restores combined params and omits all defaults', () => {
    const query =
      'q=audit&caps=coding%2Caudit&pmin=0.5&pmax=1.2&status=inactive&sortBy=price_asc&sort=price&dir=asc';
    const restored = filtersFromSearchParams(new URLSearchParams(query));
    expect(new URLSearchParams(filtersToSearchParams(restored)).toString()).toBe(query);
    expect(filtersToSearchParams(DEFAULT_FILTERS)).toEqual({});
    expect(
      filtersToSearchParams({
        ...DEFAULT_FILTERS,
        status: 'all',
        sortBy: 'relevance',
        priceMin: null,
        priceMax: null,
      })
    ).toEqual({});
  });
});
