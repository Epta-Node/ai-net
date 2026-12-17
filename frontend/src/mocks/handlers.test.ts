import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { server } from './server';

const BASE = 'http://localhost:3000';

describe('msw handlers', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('serves paginated agents with the v2 envelope', async () => {
    const res = await fetch(`${BASE}/api/agents?limit=2`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.items).toHaveLength(2);
    expect(body.data.pagination).toEqual({
      limit: 2,
      nextCursor: '2',
      hasNextPage: true,
    });
  });

  it('filters agents by capability and status', async () => {
    const res = await fetch(`${BASE}/api/agents?status=inactive`);
    const body = await res.json();
    expect(body.data.items.map((agent: { id: string }) => agent.id)).toEqual(['agent-3']);
  });

  it('serves agent detail, health and reputation', async () => {
    const detail = await (await fetch(`${BASE}/api/agents/agent-1`)).json();
    expect(detail.name).toBe('Research Specialist');

    const health = await (await fetch(`${BASE}/api/agents/agent-1/health`)).json();
    expect(health.status).toBe('healthy');

    const rep = await (await fetch(`${BASE}/api/agents/agent-1/reputation`)).json();
    expect(rep.id).toBe('agent-1');
    expect(rep.dimensions.quality).toBeTypeOf('number');
  });

  it('returns 404 for an unknown agent', async () => {
    const res = await fetch(`${BASE}/api/agents/missing`);
    expect(res.status).toBe(404);
  });

  it('serves task detail and cost', async () => {
    const detail = await (await fetch(`${BASE}/api/tasks/mock-task-e2e-123`)).json();
    expect(detail.status).toBe('running');
    expect(detail.dag).toHaveLength(3);

    const cost = await (await fetch(`${BASE}/api/tasks/mock-task-e2e-123/cost`)).json();
    expect(cost.taskId).toBe('mock-task-e2e-123');
    expect(cost.currency).toBe('USD');
  });

  it('paginates task history with cursor continuation and status filtering', async () => {
    const first = await (
      await fetch(`${BASE}/api/wallets/GTEST/tasks?limit=50`)
    ).json();
    expect(first.data.items).toHaveLength(50);
    expect(first.data.pagination.hasNextPage).toBe(true);
    const cursor = first.data.pagination.nextCursor as string;
    expect(cursor).toBe('50');

    const second = await (
      await fetch(`${BASE}/api/wallets/GTEST/tasks?limit=50&cursor=${cursor}`)
    ).json();
    expect(second.data.items).toHaveLength(50);
    expect(second.data.items[0].taskId).not.toBe(first.data.items[0].taskId);

    const failed = await (
      await fetch(`${BASE}/api/wallets/GTEST/tasks?limit=10&status=failed`)
    ).json();
    expect(failed.data.items.length).toBeGreaterThan(0);
    expect(
      failed.data.items.every((task: { status: string }) => task.status === 'failed'),
    ).toBe(true);
  });

  it('serves stats, platform costs, versions, flags and watchdog data', async () => {
    const stats = await (await fetch(`${BASE}/api/stats/stats`)).json();
    expect(stats.totalXLMTransacted).toBeTypeOf('number');
    expect((await (await fetch(`${BASE}/api/stats`)).json()).uptimePercent).toBeGreaterThan(0);

    const costs = await (await fetch(`${BASE}/api/costs`)).json();
    expect(costs.data.totals.costUsd).toBeGreaterThan(0);

    const versions = await (await fetch(`${BASE}/api/versions`)).json();
    expect(versions.latestVersion).toBe('2.0');

    const flags = await (await fetch(`${BASE}/api/admin/flags`)).json();
    expect(flags.flags.streaming_responses.enabled).toBe(true);
    expect((await (await fetch(`${BASE}/api/flags`)).json()).flags).toBeTruthy();

    const alerts = await (await fetch(`${BASE}/api/agent-watchdog/alerts`)).json();
    expect(Array.isArray(alerts)).toBe(true);
    const quarantine = await (
      await fetch(`${BASE}/api/agent-watchdog/quarantine`)
    ).json();
    expect(quarantine[0].agentId).toBe('agent-2');
  });

  it('issues mock auth tokens and rotates them', async () => {
    const tokenRes = await fetch(`${BASE}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'device-test' }),
    });
    const tokens = await tokenRes.json();
    expect(tokens.tokenType).toBe('Bearer');
    expect(tokens.session.deviceId).toBe('device-test');

    const refreshed = await (
      await fetch(`${BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      })
    ).json();
    expect(refreshed.accessToken).toContain('rotated');
  });

  it('returns a dagPreview when submitting a task', async () => {
    const res = await fetch(`${BASE}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'test' }),
    });
    const body = await res.json();
    expect(body.taskId).toBe('mock-task-e2e-123');
    expect(body.dagPreview.nodes).toHaveLength(3);
    expect(body.dagPreview.edges).toHaveLength(2);
  });
});
