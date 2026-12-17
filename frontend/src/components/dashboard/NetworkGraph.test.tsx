import { Profiler, type ProfilerOnRenderCallback } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkGraph } from './NetworkGraph';
import type { AgentRecord } from '../../types/api';

vi.mock('../../services/api', () => ({
  getAgents: vi.fn(),
  getAgentReputation: vi.fn(() => new Promise(() => {})),
}));

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const agent = (
  id: string,
  name: string,
  reputation: number,
  capabilities: string[]
): AgentRecord => ({
  id,
  name,
  capabilities,
  price: 1,
  reputation,
  status: 'active',
});

const AGENTS = [
  agent('agent-1', 'Research Specialist', 4.8, ['research', 'report']),
  agent('agent-2', 'Smart Contract Dev', 2.1, ['coding']),
  agent('agent-3', 'Risk Desk', 3.5, ['risk']),
];

const renderGraph = (agents: AgentRecord[] = AGENTS, onRender?: ProfilerOnRenderCallback) =>
  render(
    <MemoryRouter>
      <Profiler id="network-graph" onRender={onRender ?? (() => {})}>
        <NetworkGraph url="ws://test/network/events" loadAgents={() => Promise.resolve(agents)} />
      </Profiler>
    </MemoryRouter>
  );

describe('NetworkGraph', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders one node per registered agent plus the coordinator', async () => {
    renderGraph();
    expect(screen.getByRole('status')).toHaveTextContent('Loading agent network');
    for (const a of AGENTS) {
      expect(await screen.findByTestId(`network-node-${a.id}`)).toHaveTextContent(a.name);
    }
    expect(screen.getByTestId('network-node-coordinator')).toHaveTextContent('Coordinator');
    expect(screen.getByTestId('network-node-agent-1')).toHaveTextContent('research, report');
    expect(screen.getByTestId('network-node-load-agent-1')).toHaveTextContent('0');
  });

  it('sizes nodes by reputation and colors them by agent type', async () => {
    renderGraph();
    const high = await screen.findByTestId('network-node-agent-1');
    const low = screen.getByTestId('network-node-agent-2');
    expect(Number(high.dataset.size)).toBeGreaterThan(Number(low.dataset.size));
    expect(high.style.width).toBe(`${high.dataset.size}px`);
    expect(high.dataset.agentType).toBe('research');
    expect(high.style.getPropertyValue('--node-color')).not.toBe(
      low.style.getPropertyValue('--node-color')
    );
  });

  it('renders zoom controls, a fit view button and a bottom-right minimap', async () => {
    const { container } = renderGraph();
    await screen.findByTestId('network-node-agent-1');
    expect(container.querySelector('.react-flow__controls')).not.toBeNull();
    expect(container.querySelector('.react-flow__minimap.bottom.right')).not.toBeNull();
    const fit = screen.getByRole('button', { name: 'Fit view' });
    expect(() => fireEvent.click(fit)).not.toThrow();
  });

  it('opens AgentDetailModal with the clicked agent', async () => {
    renderGraph();
    fireEvent.click(await screen.findByTestId('network-node-agent-2'));
    const modal = await screen.findByTestId('agent-detail-modal');
    expect(within(modal).getByRole('heading', { name: 'Smart Contract Dev' })).toBeInTheDocument();
    expect(within(modal).getByText('agent-2')).toBeInTheDocument();
  });

  it('shows the live load indicator from dispatch events', async () => {
    renderGraph();
    await screen.findByTestId('network-node-agent-3');
    const ws = MockWebSocket.instances[0];
    act(() => {
      ws.onopen?.();
      ws.emit({ type: 'dispatch_started', dispatchId: 'd1', agentId: 'agent-3' });
      ws.emit({ type: 'dispatch_started', dispatchId: 'd2', agentId: 'agent-3' });
    });
    expect(screen.getByTestId('network-node-load-agent-3')).toHaveTextContent('2');
    expect(screen.getByTestId('network-graph-status')).toHaveTextContent('Live');
  });

  it('shows an error with retry when agents fail to load', async () => {
    const loadAgents = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(AGENTS);
    render(
      <MemoryRouter>
        <NetworkGraph url="ws://test/network/events" loadAgents={loadAgents} />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('network-node-agent-1')).toBeInTheDocument();
  });

  it('shows an empty state when no agents are registered', async () => {
    renderGraph([]);
    expect(await screen.findByText('No agents are registered yet.')).toBeInTheDocument();
  });

  it('closes the stream on unmount', async () => {
    const { unmount } = renderGraph();
    await screen.findByTestId('network-node-agent-1');
    const ws = MockWebSocket.instances[0];
    unmount();
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it('re-renders 20 agent nodes on a live update within one frame (16ms)', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) =>
      agent(`agent-${i}`, `Agent ${i}`, i % 6, [['research', 'coding', 'risk', 'audit'][i % 4]])
    );
    const durations: number[] = [];
    renderGraph(twenty, (_id, phase, actualDuration) => {
      if (phase === 'update') durations.push(actualDuration);
    });
    await screen.findByTestId('network-node-agent-19');
    expect(document.querySelectorAll('[data-testid^="network-node-agent-"]')).toHaveLength(20);

    // Warm up, then measure a burst of dispatch updates as the user would see them.
    const ws = MockWebSocket.instances[0];
    act(() => ws.emit({ type: 'dispatch_started', dispatchId: 'warm', agentId: 'agent-0' }));
    durations.length = 0;
    for (let i = 1; i < 20; i++) {
      act(() => ws.emit({ type: 'dispatch_started', dispatchId: `d${i}`, agentId: `agent-${i}` }));
    }
    await waitFor(() =>
      expect(screen.getByTestId('network-node-load-agent-19')).toHaveTextContent('1')
    );

    const frame = await new Promise<number>((resolve) => {
      const start = performance.now();
      requestAnimationFrame(() => resolve(performance.now() - start));
    });
    const sorted = [...durations].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    expect(median).toBeLessThan(16);
    expect(frame).toBeLessThan(50); // jsdom rAF is a ~16ms timer; a blocked loop would overshoot it
  });
});
