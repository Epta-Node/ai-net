import { test } from '@playwright/test';
import { THEMES, expectNoSeriousViolations, openPage } from './axe';

test.describe('a11y · Task history (/tasks/history)', () => {
  for (const theme of THEMES) {
    test(`no critical or serious Axe violations in the ${theme} theme`, async ({ page }) => {
      await openPage(page, '/tasks/history', theme);
      await expectNoSeriousViolations(page);
    });
  }
});
