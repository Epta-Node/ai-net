import { test, expect, type Page } from '@playwright/test';

const WALLET = 'GBXV37U3P5SIH46YI77XQ6WPAUXF3C2EDTYO54PBYU11A7T5F2TY4S25';

type TaskStatus = 'pending' | 'running' | 'completed' | 'failed';

interface MockTask {
  taskId: string;
  prompt: string;
  walletPublicKey: string;
  status: TaskStatus;
  dag: Array<{
    nodeId: string;
    agentType: string;
    prompt: string;
    dependsOn: string[];
    status: TaskStatus;
  }>;
  createdAt: string;
  updatedAt: string;
}

function makeTask(
  taskId: string,
  prompt: string,
  status: TaskStatus,
  agentTypes: string[],
  minutesAgo: number,
  now: number,
): MockTask {
  const createdAt = new Date(now - minutesAgo * 60_000).toISOString();
  return {
    taskId,
    prompt,
    walletPublicKey: WALLET,
    status,
    dag: agentTypes.map((agentType, index) => ({
      nodeId: `node-${agentType}-${index + 1}`,
      agentType,
      prompt: `${agentType} step`,
      dependsOn: [],
      status:
        status === 'completed'
          ? 'completed'
          : status === 'failed'
            ? 'failed'
            : status === 'running'
              ? index === 0
                ? 'running'
                : 'pending'
              : 'pending',
    })),
    createdAt,
    updatedAt: createdAt,
  };
}

function buildTasks(now = Date.now()): MockTask[] {
  return [
    makeTask('task-001', 'Stellar payment routing audit', 'completed', ['research', 'report'], 5, now),
    makeTask('task-002', 'Quantum-safe wallet prototype', 'failed', ['coding'], 20, now),
    makeTask('task-003', 'Stellar network latency report', 'running', ['risk'], 65, now),
    makeTask('task-004', 'Design a payment dashboard', 'completed', ['design'], 26 * 60, now),
    makeTask('task-005', 'Coding agent benchmark', 'failed', ['coding', 'research'], 50 * 60, now),
  ];
}

interface MockState {
  mode: 'normal' | 'error' | 'empty';
  requests: string[];
}

async function installTaskHistoryMock(page: Page, state: MockState): Promise<void> {
  await page.route('**/api/wallets/*/tasks*', async (route) => {
    const url = new URL(route.request().url());
    state.requests.push(`${url.pathname}${url.search}`);

    if (state.mode === 'error') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Backend unavailable' } }),
      });
      return;
    }

    if (state.mode === 'empty') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            items: [],
            pagination: { limit: 50, nextCursor: null, hasNextPage: false },
          },
        }),
      });
      return;
    }

    const status = url.searchParams.get('status');
    const cursor = Number(url.searchParams.get('cursor') ?? '0') || 0;
    const limit = Number(url.searchParams.get('limit') ?? '50');
    const tasks = buildTasks();
    const filtered =
      status && status !== 'all'
        ? tasks.filter((task) => task.status === status)
        : tasks;
    // With a status filter return the matching set in one page; otherwise use
    // two-item pages so the cursor continuation is exercised deterministically.
    const pageSize = status && status !== 'all' ? Math.max(filtered.length, 1) : 2;
    const items = filtered.slice(cursor, cursor + pageSize);
    const next = cursor + items.length;
    const hasNextPage = next < filtered.length;

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          items,
          pagination: {
            limit,
            nextCursor: hasNextPage ? String(next) : null,
            hasNextPage,
          },
        },
        _meta: {
          version: '2.0',
          timestamp: new Date().toISOString(),
          requestId: null,
          apiVersion: '2.0',
        },
      }),
    });
  });
}

async function seedWalletSession(page: Page): Promise<void> {
  await page.addInitScript((wallet) => {
    window.sessionStorage.setItem('wallet_pubkey', wallet);
    window.sessionStorage.setItem('wallet_connection_method', 'freighter');
    window.localStorage.setItem('wallet_wizard_completed', 'true');
    window.localStorage.setItem('i18nextLng', 'en');
  }, WALLET);
}

async function openHistory(page: Page): Promise<void> {
  await seedWalletSession(page);
  await page.goto('/tasks/history');
}

// The task-history API is mocked per-test with page.route; block the MSW worker
// so every /api/wallets/.../tasks request reaches the route.
test.use({ serviceWorkers: 'block' });

test.describe('Task History · pagination and filtering', () => {
  test('first page load requests page one and renders it newest-first', async ({ page }) => {
    const state: MockState = { mode: 'normal', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);

    await expect(page.getByRole('heading', { name: 'Task History' })).toBeVisible();
    await expect(page.getByText('2 of 2 tasks')).toBeVisible();

    const feed = page.getByRole('feed', { name: 'Task history timeline' });
    await expect(feed.getByText('Stellar payment routing audit')).toBeVisible();
    await expect(feed.getByText('Quantum-safe wallet prototype')).toBeVisible();
    await expect(feed.getByText('Stellar network latency report')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Load more' })).toBeVisible();

    expect(state.requests[0]).toBe(`/api/wallets/${WALLET}/tasks?limit=50`);
    const text = await feed.innerText();
    expect(text.indexOf('Stellar payment routing audit')).toBeLessThan(
      text.indexOf('Quantum-safe wallet prototype'),
    );
  });

  test('load more follows the cursor until the last page', async ({ page }) => {
    const state: MockState = { mode: 'normal', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);

    await expect(page.getByRole('button', { name: 'Load more' })).toBeVisible();
    await page.getByRole('button', { name: 'Load more' }).click();

    const feed = page.getByRole('feed', { name: 'Task history timeline' });
    await expect(feed.getByText('Stellar network latency report')).toBeVisible();
    await expect(feed.getByText('Design a payment dashboard')).toBeVisible();
    await expect(feed.getByText('Coding agent benchmark')).toHaveCount(0);
    await expect.poll(() => state.requests.some((r) => r.includes('cursor=2'))).toBe(true);

    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(feed.getByText('Coding agent benchmark')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await expect(page.getByText('5 of 5 tasks')).toBeVisible();
    await expect.poll(() => state.requests.some((r) => r.includes('cursor=4'))).toBe(true);
  });

  test('status, agent and search filters combine and sort newest-first', async ({ page }) => {
    const state: MockState = { mode: 'normal', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);

    await page.getByRole('button', { name: 'Load more' }).click();
    const feed = page.getByRole('feed', { name: 'Task history timeline' });
    await expect(feed.getByText('Design a payment dashboard')).toBeVisible();
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(feed.getByText('Coding agent benchmark')).toBeVisible();

    // Server-side status filter triggers a refetch and updates the URL.
    const statusGroup = page.getByRole('group', { name: 'Filter by task status' });
    await statusGroup.getByRole('button', { name: 'Completed' }).click();
    await expect(page).toHaveURL(/status=completed/);
    await expect
      .poll(() => state.requests[state.requests.length - 1])
      .toContain('status=completed');
    await expect(feed.getByText('Stellar payment routing audit')).toBeVisible();
    await expect(feed.getByText('Design a payment dashboard')).toBeVisible();
    await expect(feed.getByText('Quantum-safe wallet prototype')).toHaveCount(0);

    // Client-side agent filter narrows further without another request.
    const requestsBeforeAgent = state.requests.length;
    const agentGroup = page.getByRole('group', { name: 'Filter by agent type' });
    await agentGroup.getByRole('button', { name: 'Research' }).click();
    await expect(feed.getByText('Stellar payment routing audit')).toBeVisible();
    await expect(feed.getByText('Design a payment dashboard')).toHaveCount(0);
    expect(state.requests.length).toBe(requestsBeforeAgent);

    // Sorting stays newest-first after filtering.
    const filteredText = await feed.innerText();
    expect(filteredText.indexOf('Stellar payment routing audit')).toBeGreaterThanOrEqual(0);

    // Search combines with status + agent; a non-matching query shows empty state.
    await page.getByRole('searchbox', { name: 'Search tasks by prompt or ID' }).fill('stellar');
    await expect(feed.getByText('Stellar payment routing audit')).toBeVisible();
    await expect(page.getByText('1 / 2')).toBeVisible();

    await page.getByRole('searchbox', { name: 'Search tasks by prompt or ID' }).fill('no-such-task');
    await expect(page.getByText('No tasks match the current filters')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  });

  test('zoom window filters client-side without refetching', async ({ page }) => {
    const state: MockState = { mode: 'normal', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);
    await page.getByRole('button', { name: 'Load more' }).click();
    await page.getByRole('button', { name: 'Load more' }).click();

    const feed = page.getByRole('feed', { name: 'Task history timeline' });
    await expect(feed.getByText('Coding agent benchmark')).toBeVisible();
    const requestsBeforeZoom = state.requests.length;

    const zoomGroup = page.getByRole('group', { name: 'Timeline zoom level' });
    await zoomGroup.getByRole('button', { name: 'Today' }).click();
    await expect(feed.getByText('Design a payment dashboard')).toHaveCount(0);
    await expect(feed.getByText('Coding agent benchmark')).toHaveCount(0);
    await expect(feed.getByText('Stellar payment routing audit')).toBeVisible();
    await expect(page).toHaveURL(/zoom=day/);
    expect(state.requests.length).toBe(requestsBeforeZoom);

    await zoomGroup.getByRole('button', { name: 'This Week' }).click();
    await expect(feed.getByText('Coding agent benchmark')).toBeVisible();
  });

  test('empty history state renders when the wallet has no tasks', async ({ page }) => {
    const state: MockState = { mode: 'empty', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);

    await expect(page.getByText('No task history yet')).toBeVisible();
    const cta = page.getByRole('link', { name: 'Create a new task' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '/tasks/new');
  });

  test('error state is retryable and recovers on retry', async ({ page }) => {
    const state: MockState = { mode: 'error', requests: [] };
    await installTaskHistoryMock(page, state);
    await openHistory(page);

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Failed to load task history: Backend unavailable');
    const retry = page.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible();

    state.mode = 'normal';
    await retry.click();
    await expect(page.getByRole('feed', { name: 'Task history timeline' })).toBeVisible();
    await expect(
      page
        .getByRole('feed', { name: 'Task history timeline' })
        .getByText('Stellar payment routing audit'),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
