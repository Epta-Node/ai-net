import { test } from '@playwright/test';
import type { WebSocketServer } from 'ws';
import { MOCK_TASK_ID } from '../visual/utils';
import { startMockTaskSocket, stopMockTaskSocket } from '../visual/mockTaskSocket';
import { THEMES, expectNoSeriousViolations, openPage } from './axe';

test.describe('a11y · Task detail (/tasks/:id)', () => {
  // The page streams over ws://localhost:3001; a listener keeps the status
  // chip settled instead of cycling through reconnect states mid-audit.
  let wss: WebSocketServer;
  test.beforeAll(async () => {
    wss = await startMockTaskSocket();
  });
  test.afterAll(async () => {
    await stopMockTaskSocket(wss);
  });

  for (const theme of THEMES) {
    test(`no critical or serious Axe violations in the ${theme} theme`, async ({ page }) => {
      await openPage(page, `/tasks/${MOCK_TASK_ID}`, theme);
      await expectNoSeriousViolations(page);
    });
  }
});
