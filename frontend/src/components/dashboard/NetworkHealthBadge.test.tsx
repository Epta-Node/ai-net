/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NetworkHealthBadge, NETWORK_HEALTH_THRESHOLDS, networkHealthColor } from './NetworkHealthBadge';

describe('NetworkHealthBadge thresholds', () => {
  it.each([
    [100, 'green'], [NETWORK_HEALTH_THRESHOLDS.healthy, 'green'],
    [NETWORK_HEALTH_THRESHOLDS.degraded, 'yellow'], [94.999, 'red'],
  ] as const)('maps %s uptime to %s', (value, expected) => {
    expect(networkHealthColor(value)).toBe(expected);
  });

  it('exposes an accessible state label', () => {
    render(<NetworkHealthBadge uptimePercent={94.999} />);
    expect(screen.getByRole('img', { name: 'red network health' })).toBeInTheDocument();
  });
});
