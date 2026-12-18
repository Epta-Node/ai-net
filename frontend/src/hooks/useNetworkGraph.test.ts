import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNetworkEventsUrl, useNetworkGraph } from './useNetworkGraph';
import type { AgentRecord } from '../types/api';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn(() => {
    this.onclose?.();
  });

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  open() {
    this.onopen?.();
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  drop() {
    this.onclose?.();
  }

  static latest() {
    return MockWebSocket.instances[MockWebSocket.instances.length - 1];
  }
}

const AGENTS: AgentRecord[] = [
  {
    id: 'a1',
    name: 'Research',
    capabilities: ['research'],
    price: 1,
    reputation: 4.8,
    status: 'active',
  },
  {
    id: 'a2',
    name: 'Coder',
    capabilities: ['coding'],
    price: 1,
    reputation: 2,
    status: 'inactive',
  },
];

const URL = 'ws://test/network/events';

describe('useNetworkGraph', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setup = (overrides = {}) =>
    renderHook(() =>
      useNetworkGraph({ url: URL, loadAgents: () => Promise.resolve(AGENTS), ...overrides })
    );

  it('defaults the stream to /network/events', () => {
    expect(getNetworkEventsUrl()).toMatch(/^wss?:\/\/.+\/network\/events$/);
  });

  it('loads agents into nodes and connects to the stream', async () => {
    const { result } = setup();
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.nodes.map((n) => n.id)).toEqual(['coordinator', 'a1', 'a2']);
    expect(MockWebSocket.latest().url).toBe(URL);
    expect(result.current.status).toBe('connecting');
    act(() => MockWebSocket.latest().open());
    expect(result.current.status).toBe('connected');
  });

  it('reports agent load errors and can reload', async () => {
    const loadAgents = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(AGENTS);
    const { result } = setup({ loadAgents });
    await waitFor(() => expect(result.current.error?.message).toBe('boom'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.agents).toHaveLength(2));
    expect(result.current.error).toBeNull();
  });

  it('adds an edge on dispatch_started and removes it 2s after dispatch_completed', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    const ws = MockWebSocket.latest();

    act(() => ws.emit({ type: 'dispatch_started', dispatchId: 'd1', agentId: 'a2', taskId: 't1' }));
    expect(result.current.edges).toEqual([
      expect.objectContaining({ source: 'coordinator', target: 'a2', animated: true }),
    ]);
    const a2 = result.current.nodes.find((n) => n.id === 'a2')!;
    expect(a2.data).toMatchObject({ load: 1, active: true });

    act(() => ws.emit({ type: 'dispatch_completed', dispatchId: 'd1', agentId: 'a2' }));
    expect(result.current.edges).toEqual([expect.objectContaining({ animated: false })]);

    act(() => vi.advanceTimersByTime(1999));
    expect(result.current.edges).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.edges).toHaveLength(0);
  });

  it('keeps a restarted dispatch alive after an earlier completion', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    const ws = MockWebSocket.latest();
    const d = { dispatchId: 'd1', agentId: 'a1' };

    act(() => ws.emit({ type: 'dispatch_started', ...d }));
    act(() => ws.emit({ type: 'dispatch_completed', ...d }));
    act(() => ws.emit({ type: 'dispatch_started', ...d }));
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.edges).toEqual([expect.objectContaining({ animated: true })]);
  });

  it('applies activation events and ignores malformed frames', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.loading).toBe(false));
    const ws = MockWebSocket.latest();
    act(() => {
      ws.emit({ type: 'agent_activated', agentId: 'a2' });
      ws.emit({ type: 'agent_deactivated', agentId: 'a1' });
      ws.onmessage?.({ data: 'not json' });
    });
    const byId = Object.fromEntries(result.current.nodes.map((n) => [n.id, n.data]));
    expect(byId.a1).toMatchObject({ active: false });
    expect(byId.a2).toMatchObject({ active: true });
  });

  it('reconnects with backoff after the socket drops', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    act(() => MockWebSocket.latest().drop());
    expect(result.current.status).toBe('disconnected');
    expect(MockWebSocket.instances).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it('closes the socket and cancels timers on unmount', async () => {
    const { result, unmount } = setup();
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    const ws = MockWebSocket.latest();
    act(() => ws.emit({ type: 'dispatch_completed', dispatchId: 'd1', agentId: 'a1' }));

    unmount();
    expect(ws.close).toHaveBeenCalledTimes(1);
    expect(ws.onmessage).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    // No reconnect is scheduled for a socket closed by the unmount.
    vi.advanceTimersByTime(60_000);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('does not connect when disabled', async () => {
    const { result } = setup({ enabled: false });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(MockWebSocket.instances).toHaveLength(0);
  });
});
