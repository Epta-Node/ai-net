import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';

// Dashboard network graph (Issue #1022). Agents come from the MSW mock
// (`npm run dev:mock`); the `/network/events` stream is mocked here.
const PUBLIC_KEY = 'GDEUVS2EDX2ENN2RYHFIWJXT6XHXMOXI7EUKMU2YDF637JLJAOX4UT3J';

async function openDashboard(page: Page): Promise<() => WebSocketRoute> {
  let stream: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/network\/events$/, (ws) => {
    stream = ws;
  });

  // The dashboard is wallet-gated: restore a connected session the same way
  // WalletContext does after a refresh (services/walletSession.ts).
  await page.addInitScript((publicKey) => {
    sessionStorage.setItem('wallet_pubkey', publicKey);
    sessionStorage.setItem('wallet_connection_method', 'secret-key');
  }, PUBLIC_KEY);

  await page.goto('/dashboard');
  await expect(page.getByTestId('network-node-agent-1')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => stream !== undefined).toBe(true);
  return () => stream!;
}

const zoomLevel = async (page: Page) =>
  page.locator('[data-testid="network-graph-canvas"] .react-flow__viewport').evaluate((el) => {
    return new DOMMatrixReadOnly(getComputedStyle(el).transform).a;
  });

/** True when every agent node lies inside the visible canvas. */
const allNodesVisible = async (page: Page) =>
  page.getByTestId('network-graph-canvas').evaluate((canvas) => {
    const box = canvas.getBoundingClientRect();
    const nodes = Array.from(canvas.querySelectorAll('[data-testid^="network-node-"]'));
    return (
      nodes.length > 0 &&
      nodes.every((n) => {
        const r = n.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      })
    );
  });

test.describe('Dashboard network graph', () => {
  test('renders every registered agent with controls and a minimap', async ({ page }) => {
    await openDashboard(page);
    for (const id of ['agent-1', 'agent-2', 'agent-3']) {
      await expect(page.getByTestId(`network-node-${id}`)).toBeVisible();
    }
    await expect(page.locator('.react-flow__controls')).toBeVisible();
    await expect(page.locator('.react-flow__minimap.bottom.right')).toBeVisible();
  });

  test('zoom controls and Fit view work', async ({ page }) => {
    await openDashboard(page);
    await expect.poll(() => allNodesVisible(page)).toBe(true);
    const initial = await zoomLevel(page);

    const zoomIn = page.locator('.react-flow__controls-zoomin');
    for (let i = 0; i < 4; i++) await zoomIn.click();
    await expect.poll(() => zoomLevel(page)).toBeGreaterThan(initial * 1.5);
    await expect.poll(() => allNodesVisible(page)).toBe(false);

    await page.getByTestId('network-graph-fit-view').click();
    await expect.poll(() => allNodesVisible(page)).toBe(true);
    await expect.poll(() => zoomLevel(page)).toBeCloseTo(initial, 1);

    await page.locator('.react-flow__controls-zoomout').click();
    await expect.poll(() => zoomLevel(page)).toBeLessThan(initial);
  });

  test('dispatch edges animate and disappear 2s after completion', async ({ page }) => {
    const stream = await openDashboard(page);
    const edge = page.locator('.react-flow__edge[data-testid="rf__edge-dispatch-d1"]');

    stream().send(JSON.stringify({ type: 'dispatch_started', dispatchId: 'd1', agentId: 'agent-2' }));
    await expect(edge).toHaveClass(/animated/);
    await expect(page.getByTestId('network-node-load-agent-2')).toHaveText('1');

    stream().send(JSON.stringify({ type: 'dispatch_completed', dispatchId: 'd1', agentId: 'agent-2' }));
    await expect(edge).not.toHaveClass(/animated/);
    await expect(edge).toHaveCount(0, { timeout: 4000 });
  });

  test('clicking an agent opens its details', async ({ page }) => {
    await openDashboard(page);
    await page.getByTestId('network-node-agent-2').click();
    const modal = page.getByTestId('agent-detail-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('heading', { name: 'Smart Contract Dev' })).toBeVisible();
  });
});
