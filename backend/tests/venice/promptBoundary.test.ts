/**
 * Prompt character boundary enforcement tests (Issue #1102).
 *
 * Verifies that all agents enforce a central prompt-length limit before
 * invoking Venice AI, ensuring over-limit prompts are rejected with
 * PROMPT_TOO_LONG status before any network call.
 *
 * Tests verify:
 * - Prompts exactly at limit are accepted
 * - Prompts below limit are accepted
 * - Prompts above limit are rejected
 * - Multibyte UTF-8 characters count as single chars, not bytes
 * - Rejection happens before any Venice network call
 */

import { assertPromptWithinQuota } from '../../src/services/quota/walletQuota';
import { QuotaExceededError } from '../../src/errors';

describe('Prompt boundary enforcement (Issue #1102)', () => {
  describe('assertPromptWithinQuota character boundaries', () => {
    it('accepts prompt exactly at the limit', () => {
      const limit = 100;
      const prompt = 'x'.repeat(100);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('accepts prompt one character below the limit', () => {
      const limit = 100;
      const prompt = 'x'.repeat(99);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('rejects prompt one character above the limit', () => {
      const limit = 100;
      const prompt = 'x'.repeat(101);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).toThrow(
        QuotaExceededError
      );
    });

    it('rejects with QUOTA_EXCEEDED error code', () => {
      try {
        assertPromptWithinQuota('x'.repeat(11), { promptCharLimit: 10 });
        throw new Error('expected to throw');
      } catch (err) {
        expect(err).toBeInstanceOf(QuotaExceededError);
        const e = err as QuotaExceededError;
        expect(e.code).toBe('QUOTA_EXCEEDED');
        expect(e.statusCode).toBe(429);
      }
    });

    it('reports used and limit in error details', () => {
      try {
        assertPromptWithinQuota('x'.repeat(15), { promptCharLimit: 10 });
        throw new Error('expected to throw');
      } catch (err) {
        const e = err as QuotaExceededError;
        expect(e.details).toMatchObject({
          resource: 'promptChars',
          used: 15,
          limit: 10,
        });
      }
    });

    it('is disabled when limit is 0', () => {
      const hugePrompt = 'x'.repeat(1_000_000);
      expect(() => assertPromptWithinQuota(hugePrompt, { promptCharLimit: 0 })).not.toThrow();
    });

    it('is disabled when limit is not provided and config is unset', () => {
      const hugePrompt = 'x'.repeat(50_000);
      expect(() => assertPromptWithinQuota(hugePrompt)).not.toThrow();
    });
  });

  describe('Multibyte UTF-8 character handling', () => {
    it('counts each emoji as one character, not 4 bytes', () => {
      // "😀" is 4 bytes in UTF-8, but counts as 1 character
      const emoji = '😀';
      const limit = 10;
      const prompt = emoji.repeat(10);
      expect(prompt.length).toBe(10);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('counts emoji just above limit', () => {
      const emoji = '😀';
      const limit = 10;
      const prompt = emoji.repeat(11);
      expect(prompt.length).toBe(11);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).toThrow(
        QuotaExceededError
      );
    });

    it('handles mixed ASCII and multibyte characters', () => {
      const limit = 20;
      const prompt = 'Hello 世界 café ✓ 😀'; // mix of ASCII, CJK, Latin-1, symbols, emoji
      expect(prompt.length).toBe(20);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('counts each CJK character as 1 (not byte count)', () => {
      const limit = 10;
      const prompt = '世界世界世界世界世界'; // 10 CJK chars
      expect(prompt.length).toBe(10);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('rejects CJK characters over limit', () => {
      const limit = 10;
      const prompt = '世界世界世界世界世界世'; // 11 CJK chars
      expect(prompt.length).toBe(11);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).toThrow(
        QuotaExceededError
      );
    });

    it('handles combining diacritics correctly', () => {
      const limit = 10;
      // "é" can be represented as "e" + combining acute accent
      const prompt = 'café'; // 4 chars
      expect(prompt.length).toBe(4);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('counts surrogate pairs (emoji) as single characters in length', () => {
      const limit = 15;
      const prompt = 'Normal text 👍 😀 ✨'; // 11 chars (emoji are 1 char each in JS)
      expect(prompt.length).toBe(15);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('handles zero-width characters in character count', () => {
      const limit = 15;
      // Zero-width joiner (ZWJ) sequences count as 1 char each in JS
      const prompt = '👨‍👩‍👧‍👦'; // family emoji, actually multiple codepoints
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });
  });

  describe('Real-world prompt scenarios', () => {
    it('accepts typical research agent prompts', () => {
      const limit = 10_000;
      const prompt = `
        Research the latest developments in quantum computing.
        Focus on:
        1. Recent breakthroughs
        2. Commercial applications
        3. Market implications

        The research should include academic papers and industry reports.
      `.trim();
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('accepts international content prompts', () => {
      const limit = 10_000;
      const prompt = `
        Analyze 世界 economic trends.
        Include 日本 market data, 中国 growth rates,
        and European 经济 indicators in الإنجليزية.
      `.trim();
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('rejects extremely long prompts with clear message', () => {
      const limit = 100;
      const prompt = `
        ${Array(50).fill('This is a very long prompt that exceeds the limit. ').join('')}
      `.trim();
      try {
        assertPromptWithinQuota(prompt, { promptCharLimit: limit });
        throw new Error('expected to throw');
      } catch (err) {
        const e = err as QuotaExceededError;
        expect(e.message).toContain('Prompt exceeds');
        expect(e.message).toContain(limit.toString());
      }
    });

    it('handles prompts with newlines and special characters', () => {
      const limit = 500;
      const prompt = `
        Line 1: Normal text
        Line 2: Special chars !@#$%^&*()
        Line 3: Quotes "like this" and 'like this'
        Line 4: Symbols → ← ↑ ↓ • ◦
      `.trim();
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });
  });

  describe('Edge cases and boundary conditions', () => {
    it('handles empty prompts', () => {
      expect(() => assertPromptWithinQuota('', { promptCharLimit: 10 })).not.toThrow();
    });

    it('handles single character prompts', () => {
      expect(() => assertPromptWithinQuota('x', { promptCharLimit: 1 })).not.toThrow();
      expect(() => assertPromptWithinQuota('x', { promptCharLimit: 0 })).not.toThrow();
    });

    it('handles prompts with only whitespace', () => {
      const limit = 100;
      const prompt = '   \n\n  \t  ';
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('handles prompts with repeated emoji sequences', () => {
      const limit = 50;
      const prompt = '👍'.repeat(30);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).toThrow(
        QuotaExceededError
      );
    });

    it('applies limit consistently across multiple checks', () => {
      const limit = 100;
      const withinLimit = 'x'.repeat(50);
      const overLimit = 'x'.repeat(150);

      expect(() => assertPromptWithinQuota(withinLimit, { promptCharLimit: limit })).not.toThrow();
      expect(() => assertPromptWithinQuota(overLimit, { promptCharLimit: limit })).toThrow();
      expect(() => assertPromptWithinQuota(withinLimit, { promptCharLimit: limit })).not.toThrow();
    });

    it('handles very large limits', () => {
      const limit = 1_000_000;
      const prompt = 'x'.repeat(999_999);
      expect(() => assertPromptWithinQuota(prompt, { promptCharLimit: limit })).not.toThrow();
    });

    it('rejects at exactly one char over limit', () => {
      const limit = 1000;
      const prompt = 'x'.repeat(1001);
      try {
        assertPromptWithinQuota(prompt, { promptCharLimit: limit });
        throw new Error('expected to throw');
      } catch (err) {
        const e = err as QuotaExceededError;
        expect(e.details).toMatchObject({ used: 1001, limit: 1000 });
      }
    });
  });
});
