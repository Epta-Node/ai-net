/**
 * Live agent network graph model (Issue #1022).
 *
 * Pure helpers shared by `useNetworkGraph` and `NetworkGraph`: parsing the
 * `/network/events` stream, folding events into live state, and projecting
 * agents + live state into positioned graph nodes and edges. Kept free of
 * React and reactflow so the layout and sizing rules are unit-testable.
 */
import type { AgentRecord } from '../types/api';

/** Event types published on the `/network/events` stream. */
export const NETWORK_EVENT_TYPES = [
  'agent_activated',
  'agent_deactivated',
  'dispatch_started',
  'dispatch_completed',
] as const;

export type NetworkEventType = (typeof NETWORK_EVENT_TYPES)[number];

export type NetworkEvent =
  | { type: 'agent_activated' | 'agent_deactivated'; agentId: string }
  | {
      type: 'dispatch_started' | 'dispatch_completed';
      dispatchId: string;
      agentId: string;
      coordinatorId: string;
      taskId?: string;
    };

/** Node id used for the coordinator when an event does not name one. */
export const DEFAULT_COORDINATOR_ID = 'coordinator';

/** How long a completed dispatch edge stays visible before it is removed. */
export const DISPATCH_EDGE_LINGER_MS = 2000;

/** Reputation is a 0-5 rating (see `ReputationStars`). */
export const MAX_REPUTATION = 5;
export const MIN_NODE_SIZE = 56;
export const MAX_NODE_SIZE = 112;

export interface Dispatch {
  id: string;
  coordinatorId: string;
  agentId: string;
  taskId?: string;
  state: 'running' | 'completed';
}

export interface NetworkLiveState {
  /** Activation state reported by the stream; wins over the REST snapshot. */
  statusOverrides: Record<string, 'active' | 'inactive'>;
  dispatches: Record<string, Dispatch>;
}

export const EMPTY_LIVE_STATE: NetworkLiveState = { statusOverrides: {}, dispatches: {} };

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * Parses one stream message. Accepts camelCase or snake_case field names and
 * the `node_completed` alias for `dispatch_completed`. Returns null for
 * malformed or unrelated messages so a bad frame never breaks the graph.
 */
export function parseNetworkEvent(raw: unknown): NetworkEvent | null {
  let msg: unknown = raw;
  if (typeof raw === 'string') {
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== 'object') return null;
  const m = msg as Record<string, unknown>;
  const payload =
    m.payload && typeof m.payload === 'object' ? (m.payload as Record<string, unknown>) : m;
  let type = str(m.type) ?? str(m.event);
  if (type === 'node_completed') type = 'dispatch_completed';

  const agentId = str(payload.agentId) ?? str(payload.agent_id);
  if (!type || !agentId) return null;

  if (type === 'agent_activated' || type === 'agent_deactivated') {
    return { type, agentId };
  }
  if (type === 'dispatch_started' || type === 'dispatch_completed') {
    const taskId = str(payload.taskId) ?? str(payload.task_id);
    const coordinatorId =
      str(payload.coordinatorId) ?? str(payload.coordinator_id) ?? DEFAULT_COORDINATOR_ID;
    const dispatchId =
      str(payload.dispatchId) ??
      str(payload.dispatch_id) ??
      `${coordinatorId}:${taskId ?? 'task'}:${agentId}`;
    return { type, dispatchId, agentId, coordinatorId, taskId };
  }
  return null;
}

/** Folds one event into the live state. Returns the same object when nothing changes. */
export function applyNetworkEvent(state: NetworkLiveState, event: NetworkEvent): NetworkLiveState {
  switch (event.type) {
    case 'agent_activated':
    case 'agent_deactivated': {
      const status = event.type === 'agent_activated' ? 'active' : 'inactive';
      if (state.statusOverrides[event.agentId] === status) return state;
      return { ...state, statusOverrides: { ...state.statusOverrides, [event.agentId]: status } };
    }
    case 'dispatch_started': {
      const { dispatchId, agentId, coordinatorId, taskId } = event;
      return {
        // A dispatch implies the agent is online.
        statusOverrides:
          state.statusOverrides[agentId] === 'active'
            ? state.statusOverrides
            : { ...state.statusOverrides, [agentId]: 'active' },
        dispatches: {
          ...state.dispatches,
          [dispatchId]: { id: dispatchId, agentId, coordinatorId, taskId, state: 'running' },
        },
      };
    }
    case 'dispatch_completed': {
      const existing = state.dispatches[event.dispatchId];
      if (existing?.state === 'completed') return state;
      const { dispatchId, agentId, coordinatorId, taskId } = event;
      return {
        ...state,
        dispatches: {
          ...state.dispatches,
          [dispatchId]: {
            ...(existing ?? { id: dispatchId, agentId, coordinatorId, taskId }),
            state: 'completed',
          },
        },
      };
    }
  }
}

export function removeDispatch(state: NetworkLiveState, dispatchId: string): NetworkLiveState {
  if (!state.dispatches[dispatchId]) return state;
  const dispatches = { ...state.dispatches };
  delete dispatches[dispatchId];
  return { ...state, dispatches };
}

/** Node diameter in px, linear in reputation and clamped to [MIN, MAX]. */
export function nodeSizeForReputation(reputation: number): number {
  const r = Number.isFinite(reputation) ? Math.min(Math.max(reputation, 0), MAX_REPUTATION) : 0;
  return Math.round(MIN_NODE_SIZE + (r / MAX_REPUTATION) * (MAX_NODE_SIZE - MIN_NODE_SIZE));
}

/** An agent's type is its primary (first) capability. */
export function agentType(agent: Pick<AgentRecord, 'capabilities'>): string {
  return agent.capabilities[0]?.toLowerCase() || 'general';
}

const TYPE_COLORS: Record<string, string> = {
  research: '#6366f1',
  coding: '#10b981',
  risk: '#f59e0b',
  audit: '#ef4444',
  analysis: '#0ea5e9',
  data: '#8b5cf6',
  report: '#ec4899',
  general: '#64748b',
};
const FALLBACK_COLORS = ['#14b8a6', '#f97316', '#a855f7', '#84cc16', '#06b6d4', '#e11d48'];

/** Stable color per agent type; unknown types hash into a fallback palette. */
export function colorForAgentType(type: string): string {
  const known = TYPE_COLORS[type];
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < type.length; i++) hash = (hash * 31 + type.charCodeAt(i)) >>> 0;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

export interface AgentNodeData {
  kind: 'agent';
  agent: AgentRecord;
  label: string;
  agentType: string;
  capability: string;
  color: string;
  size: number;
  /** Dispatches currently running on this agent. */
  load: number;
  active: boolean;
}

export interface CoordinatorNodeData {
  kind: 'coordinator';
  label: string;
  size: number;
  load: number;
}

export type NetworkNodeData = AgentNodeData | CoordinatorNodeData;

export interface NetworkGraphNode {
  id: string;
  type: 'agent' | 'coordinator';
  position: { x: number; y: number };
  data: NetworkNodeData;
}

export interface NetworkGraphEdge {
  id: string;
  source: string;
  target: string;
  animated: boolean;
  running: boolean;
}

const COORDINATOR_SIZE = 72;

/**
 * Lays agents out on a ring around the coordinator(s). Node positions are the
 * top-left corner, so each node is offset by half its size to stay centred.
 */
export function buildNetworkGraph(
  agents: AgentRecord[],
  live: NetworkLiveState
): { nodes: NetworkGraphNode[]; edges: NetworkGraphEdge[] } {
  const agentIds = new Set(agents.map((a) => a.id));
  const load = new Map<string, number>();
  const coordinatorIds: string[] = [DEFAULT_COORDINATOR_ID];
  const edges: NetworkGraphEdge[] = [];

  for (const d of Object.values(live.dispatches)) {
    if (!agentIds.has(d.agentId)) continue;
    const running = d.state === 'running';
    if (running) {
      load.set(d.agentId, (load.get(d.agentId) ?? 0) + 1);
      load.set(d.coordinatorId, (load.get(d.coordinatorId) ?? 0) + 1);
    }
    if (!agentIds.has(d.coordinatorId) && !coordinatorIds.includes(d.coordinatorId)) {
      coordinatorIds.push(d.coordinatorId);
    }
    edges.push({
      id: `dispatch-${d.id}`,
      source: d.coordinatorId,
      target: d.agentId,
      animated: running,
      running,
    });
  }

  const radius = Math.max(240, agents.length * 30);
  const nodes: NetworkGraphNode[] = coordinatorIds.map((id, i) => ({
    id,
    type: 'coordinator',
    position: {
      x: (i - (coordinatorIds.length - 1) / 2) * (COORDINATOR_SIZE + 40) - COORDINATOR_SIZE / 2,
      y: -COORDINATOR_SIZE / 2,
    },
    data: { kind: 'coordinator', label: id, size: COORDINATOR_SIZE, load: load.get(id) ?? 0 },
  }));

  agents.forEach((agent, i) => {
    const angle = (2 * Math.PI * i) / Math.max(agents.length, 1) - Math.PI / 2;
    const size = nodeSizeForReputation(agent.reputation);
    const type = agentType(agent);
    const status =
      live.statusOverrides[agent.id] ?? (agent.status === 'active' ? 'active' : 'inactive');
    nodes.push({
      id: agent.id,
      type: 'agent',
      position: {
        x: Math.round(radius * Math.cos(angle) - size / 2),
        y: Math.round(radius * Math.sin(angle) - size / 2),
      },
      data: {
        kind: 'agent',
        agent,
        label: agent.name,
        agentType: type,
        capability: agent.capabilities.join(', ') || type,
        color: colorForAgentType(type),
        size,
        load: load.get(agent.id) ?? 0,
        active: status === 'active',
      },
    });
  });

  return { nodes, edges };
}
