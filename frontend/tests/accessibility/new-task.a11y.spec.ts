import { test } from '@playwright/test';
import { THEMES, expectNoSeriousViolations, openPage } from './axe';

test.describe('a11y · New task (/tasks/new)', () => {
  for (const theme of THEMES) {
    test(`no critical or serious Axe violations in the ${theme} theme`, async ({ page }) => {
      await openPage(page, '/tasks/new', theme);
      await expectNoSeriousViolations(page);
    });
  }
});
