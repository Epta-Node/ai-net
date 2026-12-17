import { test } from '@playwright/test';
import { THEMES, expectNoSeriousViolations, openPage } from './axe';

test.describe('a11y · Wallet (/wallet)', () => {
  for (const theme of THEMES) {
    test(`no critical or serious Axe violations in the ${theme} theme`, async ({ page }) => {
      await openPage(page, '/wallet', theme);
      await expectNoSeriousViolations(page);
    });
  }
});
