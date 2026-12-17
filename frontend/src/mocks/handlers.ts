import { http, HttpResponse, ws } from 'msw';
import {
  createMockAgents,
  createMockAgentHealth,
  createMockAgentReputation,
  createMockAuthTokens,
  createMockFeatureFlags,
  createMockPlatformCosts,
  createMockQuarantinedAgents,
  createMockStats,
  createMockTaskCost,
  createMockTaskDetail,
  createMockTasks,
  createMockTokenRefresh,
  createMockVersions,
  createMockWatchdogAlerts,
  mockMeta,
  paginateFixtures,
} from './fixtures';

const MOCK_TASKS = createMockTasks(120);

function sseResponse(event: unknown): HttpResponse<ReadableStream<Uint8Array>> {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.close();
    },
  });
  return new HttpResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}


function queryNumber(value: string | null, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function taskListResponse(
  request: Request,
  requestedWallet?: string,
) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status');
  const q = (url.searchParams.get('q') || url.searchParams.get('search') || '').toLowerCase();
  const cursor = url.searchParams.get('cursor');
  const limit = queryNumber(url.searchParams.get('limit'), 50);

  let tasks = MOCK_TASKS;
  if (requestedWallet) {
    tasks = tasks.map((task) => ({
      ...task,
      walletPublicKey: requestedWallet,
    }));
  }
  if (status && status !== 'all') {
    tasks = tasks.filter((task) => task.status === status);
  }
  if (q) {
    tasks = tasks.filter(
      (task) =>
        task.prompt.toLowerCase().includes(q) ||
        task.taskId.toLowerCase().includes(q),
    );
  }

  const page = paginateFixtures(tasks, cursor, limit);
  return HttpResponse.json({
    data: page,
    _meta: mockMeta(),
    _links: {
      self: requestedWallet
        ? `/api/wallets/${requestedWallet}/tasks`
        : '/api/tasks',
      ...(page.pagination.nextCursor
        ? { next: `/api/tasks?cursor=${page.pagination.nextCursor}&limit=${limit}` }
        : {}),
    },
  });
}

const streamLink = ws
  .link(/\/api\/tasks\/[^/]+\/stream(?:\?.*)?$/)
  .addEventListener('connection', ({ client }) => {
    client.send(
      JSON.stringify({
        type: 'node_completed',
        taskId: 'mock-task-e2e-123',
        nodeId: 'node-research',
        timestamp: new Date().toISOString(),
        seq: 1,
        payload: { summary: 'Research completed in offline mock mode.' },
      }),
    );
  });

export const restHandlers = [
  // ── Agents ────────────────────────────────────────────────────────────────
  http.get('/api/agents', ({ request }) => {
    const url = new URL(request.url);
    const capability = url.searchParams.get('capability');
    const status = url.searchParams.get('status');
    const cursor = url.searchParams.get('cursor');
    const limit = queryNumber(url.searchParams.get('limit'), 100);

    let agents = createMockAgents();
    if (capability) {
      agents = agents.filter((agent) => agent.capabilities.includes(capability));
    }
    if (status) {
      agents = agents.filter((agent) => agent.status === status);
    }

    const page = paginateFixtures(agents, cursor, limit);
    return HttpResponse.json({
      data: page,
      _links: { self: '/api/agents' },
    });
  }),

  http.get('/api/agents/:id/health', ({ params }) => {
    return HttpResponse.json(createMockAgentHealth(String(params.id)));
  }),

  http.get('/api/agents/:id/reputation', ({ params }) => {
    return HttpResponse.json(createMockAgentReputation(String(params.id)));
  }),

  http.get('/api/agents/:id', ({ params }) => {
    const agent = createMockAgents().find((item) => item.id === params.id);
    if (!agent) {
      return HttpResponse.json(
        { error: { message: `Agent ${String(params.id)} not found` } },
        { status: 404 },
      );
    }
    return HttpResponse.json(agent);
  }),

  http.post('/api/agents/register', async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return HttpResponse.json(
      {
        id: (body.id as string) || 'agent-mock-registered',
        name: (body.name as string) || 'Mock Registered Agent',
        capabilities: (body.capabilities as string[]) || ['research'],
        price: Number(body.price) || 0.5,
        reputation: 0,
        status: 'active',
        endpoint: (body.endpoint as string) || 'https://agent.example.test',
      },
      { status: 201 },
    );
  }),

  // ── Tasks ─────────────────────────────────────────────────────────────────
  http.get('/api/tasks', ({ request }) => taskListResponse(request)),

  http.get('/api/tasks/quota', () => {
    return HttpResponse.json({
      wallet: 'mock-wallet',
      dailyQuota: 100,
      usedToday: 0,
      remaining: 100,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
  }),

  http.post('/api/tasks', async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as { prompt?: string };
    return HttpResponse.json({
      taskId: 'mock-task-e2e-123',
      status: 'pending',
      dagPreview: {
        nodes: createMockTaskDetail().dag,
        edges: [
          { source: 'node-research', target: 'node-coding' },
          { source: 'node-coding', target: 'node-report' },
        ],
      },
      prompt: body.prompt,
    });
  }),

  http.get('/api/tasks/:id/cost', ({ params }) => {
    return HttpResponse.json(createMockTaskCost(String(params.id)));
  }),

  http.get('/api/tasks/:id', ({ params }) => {
    return HttpResponse.json(createMockTaskDetail(String(params.id)));
  }),

  // ── Task history for the connected wallet ─────────────────────────────────
  http.get('/api/wallets/:address/tasks', ({ request, params }) => {
    return taskListResponse(request, String(params.address));
  }),

  // ── Stats & costs ─────────────────────────────────────────────────────────
  http.get('/api/stats/stats', () => HttpResponse.json(createMockStats())),
  http.get('/api/stats', () => HttpResponse.json(createMockStats())),

  http.get('/api/costs', () => {
    return HttpResponse.json({
      data: createMockPlatformCosts(),
      _meta: mockMeta(),
    });
  }),

  // ── Watchdog ──────────────────────────────────────────────────────────────
  http.get('/api/agent-watchdog/alerts', () => {
    return HttpResponse.json(createMockWatchdogAlerts());
  }),

  http.get('/api/agent-watchdog/quarantine', () => {
    return HttpResponse.json(createMockQuarantinedAgents());
  }),

  // ── Auth ──────────────────────────────────────────────────────────────────
  http.post('/api/auth/token', async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as { deviceId?: string };
    return HttpResponse.json(
      createMockAuthTokens(body.deviceId || 'device_offline_dev'),
    );
  }),

  http.post('/api/auth/refresh', () => {
    return HttpResponse.json(createMockTokenRefresh());
  }),

  http.post('/api/auth/revoke', () => {
    return HttpResponse.json({ data: { revoked: true }, _meta: mockMeta() });
  }),

  // ── Versions & feature flags ──────────────────────────────────────────────
  http.get('/api/versions', () => HttpResponse.json(createMockVersions())),

  http.get('/api/admin/flags', () => {
    return HttpResponse.json(createMockFeatureFlags());
  }),

  http.get('/api/flags', () => {
    return HttpResponse.json(createMockFeatureFlags());
  }),

  // ── SSE stream simulation ─────────────────────────────────────────────────
  http.get('/api/tasks/:id/events/stream', ({ params }) =>
    sseResponse({
      type: 'node_started',
      taskId: String(params.id),
      nodeId: 'node-research',
      timestamp: new Date().toISOString(),
      seq: 1,
      payload: { status: 'running' },
    }),
  ),

  http.get('/api/tasks/:id/events', ({ params }) =>
    sseResponse({
      type: 'node_started',
      taskId: String(params.id),
      nodeId: 'node-research',
      timestamp: new Date().toISOString(),
      seq: 1,
      payload: { status: 'running' },
    }),
  ),
];

export const handlers = [...restHandlers, streamLink];
