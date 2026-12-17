import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

export type ThemeMode = 'light' | 'dark';
export const THEMES: ThemeMode[] = ['dark', 'light'];

/** WCAG 2.1 A and AA rules: the bar #1024 sets for the first public release. */
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Impacts that fail the suite. Moderate/minor findings are reported, not fatal. */
const BLOCKING = new Set(['critical', 'serious']);

const FIRST_LOAD_TIMEOUT = 20_000;

/** A valid testnet public key with no secret anywhere: a read-only session. */
const TEST_PUBLIC_KEY = 'GCXUL6HBRTBHDSDEUA5HPFVMU4ROVQKUQD5MQGB67OEXGQQEW34N5ZEG';
const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

/**
 * Theme, a connected (read-only) wallet and reduced motion, set before the
 * app's first script runs. Every app page sits behind `ProtectedRoute`.
 */
export async function prepare(page: Page, theme: ThemeMode): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(
    ({ theme, pubkey, network }) => {
      window.localStorage.setItem('ainet.theme', theme);
      window.localStorage.setItem('wallet_wizard_completed', 'true');
      // services/walletSession.ts keeps the session in sessionStorage.
      window.sessionStorage.setItem('wallet_pubkey', pubkey);
      // Not 'freighter': without the extension that session is dropped on load.
      window.sessionStorage.setItem('wallet_connection_method', 'secret-key');
      window.sessionStorage.setItem('wallet_network', network);
    },
    { theme, pubkey: TEST_PUBLIC_KEY, network: TESTNET_PASSPHRASE },
  );
}

/**
 * Endpoints the dev MSW handlers do not cover. Unhandled, the Vite dev server
 * answers them with index.html and the panel that reads them throws, so the
 * audit would cover an error boundary instead of the page. Routed on the
 * context so requests the MSW worker passes through are caught too.
 */
async function stubUnmockedEndpoints(page: Page): Promise<void> {
  const context = page.context();
  await context.route(/\/api\/agent-watchdog\/(alerts|quarantine)/, (route) => route.fulfill({ json: [] }));
  await context.route(/\/api\/tasks\/[^/]+\/cost$/, (route) => {
    const taskId = new URL(route.request().url()).pathname.split('/')[3];
    return route.fulfill({
      json: {
        taskId,
        budgetTokens: 20000,
        usedTokens: 6400,
        remainingTokens: 13600,
        costUsd: 0.0192,
        currency: 'USD',
        exceeded: false,
        calls: 3,
        inProgress: false,
        agents: [
          {
            nodeId: 'node-1',
            agentId: 'agent-1',
            agentType: 'research',
            model: 'test-model',
            calls: 3,
            promptTokens: 4200,
            completionTokens: 2200,
            totalTokens: 6400,
            costUsd: 0.0192,
            trimmed: false,
            budgetExhausted: false,
          },
        ],
      },
    });
  });
}

/** Open an app page and wait until its loading skeletons have resolved. */
export async function openPage(page: Page, path: string, theme: ThemeMode): Promise<void> {
  await prepare(page, theme);
  await stubUnmockedEndpoints(page);
  await page.goto(path);
  // ProtectedRoute bounces to the landing page if the session did not take;
  // auditing that instead would pass for the wrong reason.
  await expect(page).toHaveURL(new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  await expect(page.locator('#main-content')).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  await expect(page.locator('#main-content [aria-busy="true"]')).toHaveCount(0, { timeout: FIRST_LOAD_TIMEOUT });
  // An error boundary is not the page under audit.
  await expect(page.locator('#error-code')).toHaveCount(0);
  // Entrance transitions honour reduced motion but some framer springs do not.
  await page.waitForTimeout(500);
}

/** Run Axe over the whole document and fail on any critical or serious violation. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();

  // Full results (every impact) ride along with the report for triage.
  const info = test.info();
  const file = info.outputPath('axe-violations.json');
  writeFileSync(file, JSON.stringify(violations, null, 2));
  await info.attach('axe-violations', { path: file, contentType: 'application/json' });

  const blocking = violations.filter((v) => v.impact && BLOCKING.has(v.impact));
  const report = blocking
    .map((v) => {
      const nodes = v.nodes
        .slice(0, 5)
        .map((n) => `      ${n.target.join(' ')}\n        ${n.failureSummary?.split('\n').join('\n        ') ?? ''}`)
        .join('\n');
      return `  [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))\n${nodes}`;
    })
    .join('\n');

  expect(blocking, `Axe found critical/serious WCAG 2.1 AA violations:\n${report}`).toEqual([]);
}
