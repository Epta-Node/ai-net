import { describe, expect, it } from 'vitest';
import { isMockingEnabled } from './enabled';

describe('isMockingEnabled', () => {
  it('is off by default in development', () => {
    expect(isMockingEnabled({ MODE: 'development', PROD: false })).toBe(false);
  });

  it('turns on with VITE_MSW_ENABLED=true', () => {
    expect(
      isMockingEnabled({
        MODE: 'development',
        PROD: false,
        VITE_MSW_ENABLED: 'true',
      }),
    ).toBe(true);
    expect(
      isMockingEnabled({ MODE: 'development', PROD: false, VITE_MSW_ENABLED: true }),
    ).toBe(true);
  });

  it('is always on under Vitest', () => {
    expect(isMockingEnabled({ MODE: 'test', PROD: false })).toBe(true);
  });

  it('never turns on for production, even if the flag leaks in', () => {
    expect(
      isMockingEnabled({
        MODE: 'production',
        PROD: true,
        VITE_MSW_ENABLED: 'true',
      }),
    ).toBe(false);
    expect(isMockingEnabled({ PROD: true, VITE_MSW_ENABLED: 'true' })).toBe(false);
  });
});
