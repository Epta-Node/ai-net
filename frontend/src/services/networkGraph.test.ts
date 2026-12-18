import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COORDINATOR_ID,
  EMPTY_LIVE_STATE,
  MAX_NODE_SIZE,
  MIN_NODE_SIZE,
  applyNetworkEvent,
  buildNetworkGraph,
  colorForAgentType,
  nodeSizeForReputation,
  parseNetworkEvent,
  removeDispatch,
  type AgentNodeData,
  type NetworkLiveState,
} from './networkGraph';
import type { AgentRecord } from '../types/api';

const agent = (id: string, overrides: Partial<AgentRecord> = {}): AgentRecord => ({
  id,
  name: `Agent ${id}`,
  capabilities: ['research'],
  price: 1,
  reputation: 3,
  status: 'active',
  ...overrides,
});

describe('parseNetworkEvent', () => {
  it('parses JSON strings and snake_case payloads', () => {
    expect(
      parseNetworkEvent(
        JSON.stringify({
          type: 'dispatch_started',
          agent_id: 'a1',
          task_id: 't1',
          dispatch_id: 'd1',
        })
      )
    ).toEqual({
      type: 'dispatch_started',
      agentId: 'a1',
      taskId: 't1',
      dispatchId: 'd1',
      coordinatorId: DEFAULT_COORDINATOR_ID,
    });
  });

  it('reads a nested payload and derives a dispatch id from the task', () => {
    expect(
      parseNetworkEvent({ event: 'dispatch_completed', payload: { agentId: 'a1', taskId: 't9' } })
    ).toMatchObject({ type: 'dispatch_completed', dispatchId: 'coordinator:t9:a1' });
  });

  it('treats node_completed as dispatch_completed', () => {
    expect(
      parseNetworkEvent({ type: 'node_completed', agentId: 'a1', dispatchId: 'd1' })
    ).toMatchObject({
      type: 'dispatch_completed',
      dispatchId: 'd1',
    });
  });

  it('parses activation events', () => {
    expect(parseNetworkEvent({ type: 'agent_deactivated', agentId: 'a1' })).toEqual({
      type: 'agent_deactivated',
      agentId: 'a1',
    });
  });

  it.each([
    ['not json', '{oops'],
    ['unknown type', { type: 'heartbeat', agentId: 'a1' }],
    ['missing agent', { type: 'agent_activated' }],
    ['non-object', 42],
    ['null', null],
  ])('ignores %s', (_label, raw) => {
    expect(parseNetworkEvent(raw)).toBeNull();
  });
});

describe('applyNetworkEvent', () => {
  it('tracks a dispatch from running to completed and removal', () => {
    let s: NetworkLiveState = applyNetworkEvent(EMPTY_LIVE_STATE, {
      type: 'dispatch_started',
      dispatchId: 'd1',
      agentId: 'a1',
      coordinatorId: 'coordinator',
    });
    expect(s.dispatches.d1.state).toBe('running');
    expect(s.statusOverrides.a1).toBe('active');

    s = applyNetworkEvent(s, {
      type: 'dispatch_completed',
      dispatchId: 'd1',
      agentId: 'a1',
      coordinatorId: 'coordinator',
    });
    expect(s.dispatches.d1.state).toBe('completed');

    s = removeDispatch(s, 'd1');
    expect(s.dispatches).toEqual({});
  });

  it('returns the same state for no-op events', () => {
    const s = applyNetworkEvent(EMPTY_LIVE_STATE, { type: 'agent_activated', agentId: 'a1' });
    expect(applyNetworkEvent(s, { type: 'agent_activated', agentId: 'a1' })).toBe(s);
    expect(removeDispatch(s, 'missing')).toBe(s);
  });
});

describe('node sizing and color', () => {
  it('grows with reputation and clamps to the size range', () => {
    expect(nodeSizeForReputation(0)).toBe(MIN_NODE_SIZE);
    expect(nodeSizeForReputation(5)).toBe(MAX_NODE_SIZE);
    expect(nodeSizeForReputation(99)).toBe(MAX_NODE_SIZE);
    expect(nodeSizeForReputation(-1)).toBe(MIN_NODE_SIZE);
    expect(nodeSizeForReputation(Number.NaN)).toBe(MIN_NODE_SIZE);
    expect(nodeSizeForReputation(4.5)).toBeGreaterThan(nodeSizeForReputation(2));
  });

  it('colors known types consistently and hashes unknown ones', () => {
    expect(colorForAgentType('research')).not.toBe(colorForAgentType('coding'));
    expect(colorForAgentType('translation')).toBe(colorForAgentType('translation'));
    expect(colorForAgentType('translation')).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('buildNetworkGraph', () => {
  const agents = [
    agent('a1', { reputation: 4.9, capabilities: ['coding', 'audit'] }),
    agent('a2', { reputation: 1, status: 'inactive', capabilities: [] }),
  ];

  it('creates a coordinator plus one node per agent', () => {
    const { nodes, edges } = buildNetworkGraph(agents, EMPTY_LIVE_STATE);
    expect(nodes.map((n) => n.id)).toEqual(['coordinator', 'a1', 'a2']);
    expect(edges).toEqual([]);
    const [a1, a2] = nodes.slice(1).map((n) => n.data as AgentNodeData);
    expect(a1.size).toBeGreaterThan(a2.size);
    expect(a1.agentType).toBe('coding');
    expect(a1.capability).toBe('coding, audit');
    expect(a2.agentType).toBe('general');
    expect(a2.active).toBe(false);
  });

  it('adds animated edges and load for running dispatches only', () => {
    const live: NetworkLiveState = {
      statusOverrides: { a2: 'active' },
      dispatches: {
        d1: { id: 'd1', agentId: 'a1', coordinatorId: 'coordinator', state: 'running' },
        d2: { id: 'd2', agentId: 'a1', coordinatorId: 'coord-2', state: 'completed' },
        d3: { id: 'd3', agentId: 'ghost', coordinatorId: 'coordinator', state: 'running' },
      },
    };
    const { nodes, edges } = buildNetworkGraph(agents, live);
    expect(edges).toEqual([
      { id: 'dispatch-d1', source: 'coordinator', target: 'a1', animated: true, running: true },
      { id: 'dispatch-d2', source: 'coord-2', target: 'a1', animated: false, running: false },
    ]);
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n.data]));
    expect(byId['coord-2']).toMatchObject({ kind: 'coordinator' });
    expect(byId.a1).toMatchObject({ load: 1 });
    expect(byId.coordinator).toMatchObject({ load: 1 });
    expect(byId.a2).toMatchObject({ active: true });
  });

  it('builds a 20-agent graph well inside one frame budget', () => {
    const many = Array.from({ length: 20 }, (_, i) => agent(`a${i}`, { reputation: i % 6 }));
    const live: NetworkLiveState = {
      statusOverrides: {},
      dispatches: Object.fromEntries(
        many.map((a, i) => [
          `d${i}`,
          { id: `d${i}`, agentId: a.id, coordinatorId: 'coordinator', state: 'running' as const },
        ])
      ),
    };
    const start = performance.now();
    const { nodes, edges } = buildNetworkGraph(many, live);
    expect(performance.now() - start).toBeLessThan(16);
    expect(nodes).toHaveLength(21);
    expect(edges).toHaveLength(20);
  });
});
