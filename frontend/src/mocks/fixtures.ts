import type {
  AgentRecord,
  AgentWatchdogAlert,
  CursorPage,
  NetworkStats,
  QuarantinedAgent,
  TaskCost,
  TaskResponse,
  TaskNodeCost,
  TimePoint,
  DAGNode,
} from '../types/api';
import type { AgentReputation } from '../types/agent';

export const MOCK_WALLET_ADDRESS =
  'GBXV37U3P5SIH46YI77XQ6WPAUXF3C2EDTYO54PBYU11A7T5F2TY4S25';

export const MOCK_AGENTS: AgentRecord[] = [
  {
    id: 'agent-1',
    name: 'Research Specialist',
    capabilities: ['research', 'report'],
    price: 0.5,
    reputation: 4.8,
    status: 'active',
  },
  {
    id: 'agent-2',
    name: 'Smart Contract Dev',
    capabilities: ['coding'],
    price: 1.2,
    reputation: 4.9,
    status: 'active',
  },
  {
    id: 'agent-3',
    name: 'QA Audit Agent',
    capabilities: ['coding', 'audit'],
    price: 0.8,
    reputation: 4.2,
    status: 'inactive',
  },
];

export function createMockAgents(): AgentRecord[] {
  return MOCK_AGENTS.map((agent) => ({
    ...agent,
    capabilities: [...agent.capabilities],
  }));
}

export function mockMeta(now = new Date()) {
  return {
    version: '2.0',
    timestamp: now.toISOString(),
    requestId: null,
    apiVersion: '2.0',
  };
}

export function createMockAgentHealth(agentId = 'agent-1') {
  return {
    agentId,
    status: 'healthy' as const,
    latencyMs: 42,
  };
}

export function createMockAgentReputation(agentId = 'agent-1'): AgentReputation {
  const today = new Date();
  const history = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getTime() - (6 - index) * 86_400_000);
    return {
      date: date.toISOString().slice(0, 10),
      score: Number((4.2 + index * 0.1).toFixed(2)),
    };
  });
  return {
    id: agentId,
    dimensions: { quality: 4.8, speed: 4.5, reliability: 4.7, cost: 4.2 },
    history,
  };
}

function buildDag(agentTypes: string[], status: TaskResponse['status']): DAGNode[] {
  return agentTypes.map((agentType, index) => ({
    nodeId: `node-${agentType}-${index + 1}`,
    agentType,
    prompt: `${agentType} step for task`,
    dependsOn: index === 0 ? [] : [`node-${agentTypes[index - 1]}-${index}`],
    status:
      status === 'completed'
        ? 'completed'
        : status === 'failed' && index === agentTypes.length - 1
          ? 'failed'
          : status === 'running' && index === 0
            ? 'running'
            : 'pending',
  }));
}

const AGENT_TYPE_CYCLE = ['research', 'coding', 'report', 'design', 'risk'];

export function createMockTasks(count = 120, now = new Date()): TaskResponse[] {
  return Array.from({ length: count }, (_, index) => {
    const taskId = `task-hist-${String(index + 1).padStart(3, '0')}`;
    const status = (['completed', 'failed', 'running', 'queued'] as const)[
      index % 4
    ];
    const createdAt = new Date(now.getTime() - index * 60 * 60 * 1000);
    const updatedAt = new Date(createdAt.getTime() + 5 * 60 * 1000);
    const primaryType = AGENT_TYPE_CYCLE[index % AGENT_TYPE_CYCLE.length];
    const secondaryType = AGENT_TYPE_CYCLE[(index + 1) % AGENT_TYPE_CYCLE.length];
    return {
      taskId,
      prompt: `Task ${index + 1}: summarize ${primaryType} findings for the Stellar network`,
      walletPublicKey: MOCK_WALLET_ADDRESS,
      status,
      dag: buildDag([primaryType, secondaryType], status),
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
    };
  });
}

export function createMockTaskDetail(
  taskId = 'mock-task-e2e-123',
  now = new Date(),
): TaskResponse {
  const createdAt = new Date(now.getTime() - 60_000).toISOString();
  return {
    taskId,
    prompt: 'Build a decentralized agent network testing suite.',
    walletPublicKey: MOCK_WALLET_ADDRESS,
    status: 'running',
    dag: [
      {
        nodeId: 'node-research',
        agentType: 'research',
        prompt: 'Research Agent',
        dependsOn: [],
        status: 'running',
      },
      {
        nodeId: 'node-coding',
        agentType: 'coding',
        prompt: 'Code Generator',
        dependsOn: ['node-research'],
        status: 'pending',
      },
      {
        nodeId: 'node-report',
        agentType: 'report',
        prompt: 'Report Writer',
        dependsOn: ['node-coding'],
        status: 'pending',
      },
    ],
    createdAt,
    updatedAt: createdAt,
  };
}

export function createMockTaskCost(taskId = 'mock-task-e2e-123'): TaskCost {
  const agents: TaskNodeCost[] = [
    {
      nodeId: 'node-research',
      agentId: 'agent-1',
      agentType: 'research',
      model: 'llama-3.3-70b',
      calls: 1,
      promptTokens: 800,
      completionTokens: 200,
      totalTokens: 1000,
      costUsd: 0.001,
      trimmed: false,
      budgetExhausted: false,
    },
    {
      nodeId: 'node-coding',
      agentId: 'agent-2',
      agentType: 'coding',
      model: 'qwen-2.5-coder',
      calls: 1,
      promptTokens: 400,
      completionTokens: 150,
      totalTokens: 550,
      costUsd: 0.00055,
      trimmed: false,
      budgetExhausted: false,
    },
  ];
  return {
    taskId,
    budgetTokens: 10_000,
    usedTokens: 1550,
    remainingTokens: 8450,
    costUsd: 0.00155,
    currency: 'USD',
    exceeded: false,
    calls: 2,
    inProgress: false,
    agents,
  };
}

function series(
  now: Date,
  base: number,
  step: number,
  points: number,
  hours: number,
): TimePoint[] {
  return Array.from({ length: points }, (_, index) => ({
    timestamp: new Date(
      now.getTime() - (points - 1 - index) * hours * 3_600_000,
    ).toISOString(),
    value: Number((base + index * step).toFixed(2)),
  }));
}

export function createMockStats(now = new Date()): NetworkStats {
  return {
    totalAgents: 12,
    totalTasks: 48,
    totalXLMTransacted: 156.75,
    uptimePercent: 99.95,
    tasksLast24h: series(now, 2, 1, 8, 3),
    xlmLast24h: series(now, 4, 2, 8, 3),
    tasksLast7d: series(now, 10, 3, 7, 24),
    xlmLast7d: series(now, 20, 5, 7, 24),
    cost: {
      tasks: 42,
      calls: 96,
      promptTokens: 125_000,
      completionTokens: 30_000,
      totalTokens: 155_000,
      costUsd: 1.2345,
      overBudgetTasks: 2,
      costLast7d: series(now, 0.2, 0.05, 7, 24),
    },
  };
}

export function createMockPlatformCosts(now = new Date()) {
  return {
    totals: {
      tasks: 42,
      calls: 96,
      promptTokens: 125_000,
      completionTokens: 30_000,
      totalTokens: 155_000,
      costUsd: 1.2345,
      overBudgetTasks: 2,
    },
    byAgent: [
      {
        agentId: 'agent-1',
        agentType: 'research',
        model: 'llama-3.3-70b',
        taskCount: 10,
        calls: 24,
        promptTokens: 50_000,
        completionTokens: 12_000,
        totalTokens: 62_000,
        costUsd: 0.62,
      },
    ],
    breakdown: [
      {
        agentId: 'agent-1',
        agentType: 'research',
        model: 'llama-3.3-70b',
        day: now.toISOString().slice(0, 10),
        calls: 8,
        promptTokens: 16_000,
        completionTokens: 4000,
        totalTokens: 20_000,
        costUsd: 0.2,
      },
    ],
    recent: [
      {
        taskId: 'task-hist-001',
        walletPublicKey: MOCK_WALLET_ADDRESS,
        usedTokens: 1550,
        budgetTokens: 10_000,
        costUsd: 0.00155,
        exceeded: false,
        settledAt: now.toISOString(),
      },
    ],
  };
}

export interface MockAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
  session: {
    id: string;
    familyId: string;
    deviceId: string;
    deviceName: string | null;
    expiresAt: string;
  };
}

export function createMockAuthTokens(
  deviceId = 'device_offline_dev',
  now = new Date(),
): MockAuthTokens {
  const expiresAt = new Date(now.getTime() + 900_000).toISOString();
  return {
    accessToken: 'mock_access_token',
    refreshToken: 'mock_refresh_token',
    expiresIn: 900,
    tokenType: 'Bearer',
    session: {
      id: 'sess_mock_offline',
      familyId: 'fam_mock_offline',
      deviceId,
      deviceName: 'Offline dev browser',
      expiresAt,
    },
  };
}

export function createMockTokenRefresh() {
  return {
    accessToken: 'mock_access_token_rotated',
    refreshToken: 'mock_refresh_token_rotated',
    expiresIn: 900,
    tokenType: 'Bearer' as const,
  };
}

export function createMockVersions(now = new Date()) {
  const sunsetAt = new Date(now.getTime() + 180 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return {
    latestVersion: '2.0',
    defaultVersion: '2.0',
    policy: {
      deprecationNoticeMonths: 6,
      sunsetGracePeriodMonths: 12,
      policyUrl: '/docs#api-versioning',
    },
    versions: [
      {
        version: '1.0',
        status: 'deprecated',
        deprecatedAt: '2026-01-01',
        sunsetAt,
        breakingChanges: [],
        migratesTo: '2.0',
      },
      {
        version: '2.0',
        status: 'current',
        breakingChanges: [
          'Paginated list endpoints return { data, pagination } instead of a bare array.',
        ],
      },
    ],
  };
}

export function createMockFeatureFlags() {
  const defaults = {
    streaming_responses: true,
    dag_preview: false,
    experimental_agents: false,
    quality_scorer: true,
    reconciliation: true,
    agent_ownership_proof: true,
  };
  const flags = Object.fromEntries(
    Object.entries(defaults).map(([flag, enabled]) => [
      flag,
      { enabled, source: 'default' as const },
    ]),
  );
  return { flags, records: [] as unknown[] };
}

export function createMockWatchdogAlerts(now = new Date()): AgentWatchdogAlert[] {
  return [
    {
      id: 'alert-1',
      agentId: 'agent-2',
      type: 'heartbeat_stale',
      severity: 'warning',
      message: 'Agent agent-2 missed two heartbeats',
      lastSeenAt: new Date(now.getTime() - 180_000).toISOString(),
      detectedAt: new Date(now.getTime() - 120_000).toISOString(),
      resolvedAt: null,
      metadata: {},
    },
  ];
}

export function createMockQuarantinedAgents(
  now = new Date(),
): QuarantinedAgent[] {
  return [
    {
      agentId: 'agent-2',
      capabilities: ['coding'],
      endpoint: 'https://agent-2.example.test',
      lastSeenAt: new Date(now.getTime() - 180_000).toISOString(),
      silentForMs: 180_000,
      quarantinedSince: new Date(now.getTime() - 120_000).toISOString(),
      reputationScore: 4.9,
    },
  ];
}

export function paginateFixtures<T>(
  items: T[],
  cursor: string | null | undefined,
  limit = 50,
): CursorPage<T> {
  const start = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0);
  const safeLimit = Math.max(1, Math.min(limit, 200));
  const pageItems = items.slice(start, start + safeLimit);
  const nextStart = start + pageItems.length;
  const hasNextPage = nextStart < items.length;
  return {
    items: pageItems,
    pagination: {
      limit: safeLimit,
      nextCursor: hasNextPage ? String(nextStart) : null,
      hasNextPage,
    },
  };
}
