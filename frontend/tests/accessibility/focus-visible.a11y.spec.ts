import { expect, test } from '@playwright/test';
import { THEMES, openPage } from './axe';

/**
 * Axe cannot see focus indicators, so walk the tab order instead: every
 * element keyboard focus lands on must draw a visible outline (#1024), in
 * both themes, including controls whose own CSS sets `outline: none`.
 */
const PAGES = ['/dashboard', '/agents', '/tasks/history', '/tasks/new', '/wallet'];
const TAB_STOPS = 30;

for (const theme of THEMES) {
  for (const path of PAGES) {
    test(`every tab stop on ${path} shows a focus ring in the ${theme} theme`, async ({ page }) => {
      await openPage(page, path, theme);

      const missing: string[] = [];
      let visited = 0;
      for (let i = 0; i < TAB_STOPS; i += 1) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          const label = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
          const visible = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
          return { label, visible };
        });
        if (!stop) continue;
        visited += 1;
        if (!stop.visible) missing.push(stop.label);
      }

      expect(visited, 'tab order reached interactive elements').toBeGreaterThan(5);
      expect(missing, `focused without a visible ring:\n${missing.join('\n')}`).toEqual([]);
    });
  }
}
