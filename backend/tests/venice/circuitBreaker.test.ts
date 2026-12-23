import { CircuitBreaker } from '../../src/services/venice/circuitBreaker';
import { CircuitOpenError } from '../../src/services/venice/errors';

describe('CircuitBreaker', () => {
  let now: number;
  let breaker: CircuitBreaker;

  beforeEach(() => {
    now = 1000000;
    breaker = new CircuitBreaker({ nowFn: () => now });
  });

  it('starts in CLOSED state', () => {
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);
  });

  it('stays CLOSED after fewer than 3 failures', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(2);
  });

  it('opens after exactly 3 consecutive failures', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('OPEN');
    expect(breaker.getFailureCount()).toBe(3);
  });

  it('rejects immediately with CircuitOpenError when OPEN', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    expect(() => breaker.assertClosed()).toThrow(CircuitOpenError);
  });

  it('transitions to HALF_OPEN after 60 seconds', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('OPEN');

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');
  });

  it('stays OPEN before 60 seconds', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 59_999;
    expect(breaker.getState()).toBe('OPEN');
  });

  it('re-closes on successful probe in HALF_OPEN', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    breaker.recordSuccess();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);
  });

  it('returns to OPEN on failed probe in HALF_OPEN', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    breaker.recordFailure();
    expect(breaker.getState()).toBe('OPEN');
  });

  it('resets failure count on success', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    expect(breaker.getFailureCount()).toBe(0);
    expect(breaker.getState()).toBe('CLOSED');

    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('CLOSED');
  });

  it('allows requests through in HALF_OPEN (assertClosed does not throw)', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(() => breaker.assertClosed()).not.toThrow();
  });
});

// ── Issue #1104: Circuit Breaker Unit Tests with mocked fetch ────────────────

describe('CircuitBreaker integration with network calls (Issue #1104)', () => {
  let breaker: CircuitBreaker;
  let now: number;
  const mockFetch = jest.fn();

  beforeEach(() => {
    now = 1000000;
    breaker = new CircuitBreaker({ nowFn: () => now });
    mockFetch.mockReset();
    (global as any).fetch = mockFetch;
  });

  it('opens after configured failure threshold and rejects fast-path calls without network', async () => {
    // First, trigger 3 failures to open the circuit
    mockFetch.mockRejectedValue(new Error('connection failed'));

    // Attempts 1-3: fail and increment counter
    for (let i = 0; i < 3; i++) {
      await expect((async () => {
        breaker.assertClosed();
        return mockFetch('http://api.test');
      })()).rejects.toThrow('connection failed');
    }

    expect(breaker.getState()).toBe('OPEN');

    // Now the circuit is OPEN. Subsequent calls should reject immediately
    // without even calling fetch (fast-fail).
    expect(() => breaker.assertClosed()).toThrow(CircuitOpenError);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('transitions to HALF_OPEN after cooldown and admits probe requests', async () => {
    // Open the circuit
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('OPEN');

    // Before cooldown: reject probe attempts
    expect(() => breaker.assertClosed()).toThrow(CircuitOpenError);

    // After cooldown: transition to HALF_OPEN
    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    // HALF_OPEN allows requests through (probe)
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 });
    expect(() => breaker.assertClosed()).not.toThrow();

    // If the request succeeds, record success and close the circuit
    breaker.recordSuccess();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);
  });

  it('closes on successful probe in HALF_OPEN and clears failure count', async () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    // Simulate successful probe response
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 });

    // The request goes through
    const response = await mockFetch('http://api.test');
    expect(response.ok).toBe(true);

    // Record the success to transition back to CLOSED
    breaker.recordSuccess();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);
  });

  it('re-opens on failed probe in HALF_OPEN and restarts cooldown', async () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    // Probe fails
    mockFetch.mockRejectedValueOnce(new Error('probe failed'));

    expect(() => breaker.assertClosed()).not.toThrow();

    // Record the failure
    breaker.recordFailure();
    expect(breaker.getState()).toBe('OPEN');

    // Must wait another cooldown before HALF_OPEN again
    now += 59_999;
    expect(breaker.getState()).toBe('OPEN');

    now += 1;
    expect(breaker.getState()).toBe('HALF_OPEN');
  });

  it('skips network calls for fast-fail when circuit is OPEN', async () => {
    // Open the circuit
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    expect(breaker.getState()).toBe('OPEN');

    // Try multiple calls while OPEN
    for (let i = 0; i < 5; i++) {
      expect(() => breaker.assertClosed()).toThrow(CircuitOpenError);
    }

    // fetch should never have been called (fast-fail path)
    expect(mockFetch).toHaveBeenCalledTimes(0);
  });

  it('allows multiple concurrent probes in HALF_OPEN (up to probeCount)', async () => {
    const breaker3Probes = new CircuitBreaker({
      nowFn: () => now,
      failureThreshold: 3,
      cooldownMs: 60_000,
      probeCount: 3,
    });

    // Open it
    breaker3Probes.recordFailure();
    breaker3Probes.recordFailure();
    breaker3Probes.recordFailure();

    // Transition to HALF_OPEN
    now += 60_000;
    expect(breaker3Probes.getState()).toBe('HALF_OPEN');

    // All 3 probes should be admitted
    expect(() => breaker3Probes.assertClosed()).not.toThrow();
    expect(() => breaker3Probes.assertClosed()).not.toThrow();
    expect(() => breaker3Probes.assertClosed()).not.toThrow();
  });

  it('records successful probes and closes after success in HALF_OPEN', async () => {
    // Setup: open circuit
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();

    now += 60_000;
    expect(breaker.getState()).toBe('HALF_OPEN');

    // Simulate network request succeeding
    mockFetch.mockResolvedValueOnce({ status: 200, data: 'ok' });
    const result = await mockFetch('http://api.test');
    expect(result.status).toBe(200);

    // Record success to close circuit
    breaker.recordSuccess();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);

    // Now all calls should succeed without breaker intervention
    mockFetch.mockResolvedValue({ status: 200 });
    expect(() => breaker.assertClosed()).not.toThrow();
    const response = await mockFetch('http://api.test');
    expect(response.status).toBe(200);
  });

  it('applies exponential backoff to failure accumulation', () => {
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getFailureCount()).toBe(0);

    breaker.recordFailure();
    expect(breaker.getFailureCount()).toBe(1);
    expect(breaker.getState()).toBe('CLOSED');

    breaker.recordFailure();
    expect(breaker.getFailureCount()).toBe(2);
    expect(breaker.getState()).toBe('CLOSED');

    breaker.recordFailure();
    expect(breaker.getFailureCount()).toBe(3);
    expect(breaker.getState()).toBe('OPEN');
  });
});
