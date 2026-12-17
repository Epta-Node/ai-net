import { describe, it, expect } from 'vitest'
import {
  formatBytes,
  formatCompact,
  formatDate,
  formatDateTime,
  formatDecimal,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTime,
  formatXlm,
  roundTo,
} from '@utils/format'

// Midday UTC, so the calendar date is the same in nearly every timezone.
const SAMPLE = '2026-08-22T12:00:00.000Z'

// The assertions below match *patterns* rather than exact strings on purpose:
// without a `timeZone` option these helpers use the machine's timezone, and
// pinning the hour would make the suite pass locally and fail in CI.
const EN_DATE = /^\d{1,2}\/\d{1,2}\/2026$/
const ZH_DATE = /^2026\/\d{1,2}\/\d{1,2}$/

describe('formatDate', () => {
  it('orders the parts by locale', () => {
    expect(formatDate(SAMPLE, 'en')).toMatch(EN_DATE)
    expect(formatDate(SAMPLE, 'zh')).toMatch(ZH_DATE)
    expect(formatDate(SAMPLE, 'en')).not.toBe(formatDate(SAMPLE, 'zh'))
  })

  it('accepts a Date, a string or a timestamp', () => {
    const expected = formatDate(SAMPLE, 'en')
    expect(formatDate(new Date(SAMPLE), 'en')).toBe(expected)
    expect(formatDate(Date.parse(SAMPLE), 'en')).toBe(expected)
  })
})

describe('formatDateTime', () => {
  it('includes the time and follows the locale', () => {
    expect(formatDateTime(SAMPLE, 'en')).toMatch(/^\d{1,2}\/\d{1,2}\/2026, \d{1,2}:\d{2}:\d{2}\s.M$/)
    expect(formatDateTime(SAMPLE, 'zh')).toMatch(/^2026\/\d{1,2}\/\d{1,2} \d{2}:\d{2}:\d{2}$/)
  })
})

describe('formatTime', () => {
  it('honours the precision the caller asks for', () => {
    const withSeconds = formatTime(SAMPLE, 'zh', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    expect(withSeconds).toMatch(/^\d{2}:\d{2}:\d{2}$/)

    const withoutSeconds = formatTime(SAMPLE, 'zh', { hour: '2-digit', minute: '2-digit' })
    expect(withoutSeconds).toMatch(/^\d{2}:\d{2}$/)
  })
})

describe('formatNumber', () => {
  it('groups digits using the locale separators', () => {
    expect(formatNumber(1234567, 'en')).toBe('1,234,567')
    // Not a language the app ships, but it proves the locale reaches Intl
    // instead of the helper always grouping the English way.
    expect(formatNumber(1234567, 'de')).toBe('1.234.567')
  })

  it('passes options through', () => {
    expect(formatNumber(0.5, 'en', { style: 'percent' })).toBe('50%')
  })
})

describe('invalid input', () => {
  // `Intl.DateTimeFormat.format()` throws on an invalid date, where the
  // `toLocaleString()` these helpers replaced returned "Invalid Date". A bad
  // timestamp from the API must not crash the render.
  it('falls back to the raw value for an unparseable date', () => {
    expect(formatDate('not-a-date', 'en')).toBe('not-a-date')
    expect(formatDateTime('not-a-date', 'en')).toBe('not-a-date')
    expect(formatTime('not-a-date', 'en', { hour: '2-digit' })).toBe('not-a-date')
  })

  // The locale reaches these helpers from the browser via the language
  // detector, so a malformed tag is possible and also throws in Intl.
  it('falls back to English for a malformed locale tag', () => {
    expect(formatDate(SAMPLE, 'en_US')).toMatch(EN_DATE)
    expect(formatNumber(1234567, 'en_US')).toBe('1,234,567')
  })

  it('does not try to format a non-finite number', () => {
    expect(formatNumber(Number.NaN, 'en')).toBe('NaN')
    expect(formatNumber(Number.POSITIVE_INFINITY, 'en')).toBe('Infinity')
  })
})

describe('formatDecimal', () => {
  it('keeps a fixed precision without grouping', () => {
    expect(formatDecimal(1234.5, 'en', 2)).toBe('1234.50')
    expect(formatDecimal(0, 'en', 2)).toBe('0.00')
    expect(formatDecimal(-0.5, 'en', 1)).toBe('-0.5')
  })

  it('follows the locale decimal separator', () => {
    expect(formatDecimal(1234.5, 'de', 2)).toBe('1234,50')
  })

  it('handles invalid numbers', () => {
    expect(formatDecimal(Number.NaN, 'en', 2)).toBe('NaN')
    expect(formatDecimal(Number.NEGATIVE_INFINITY, 'en', 2)).toBe('-Infinity')
  })
})

describe('formatXlm', () => {
  it('always renders seven decimals by default', () => {
    expect(formatXlm(0, 'en')).toBe('0.0000000')
    expect(formatXlm(6, 'en')).toBe('6.0000000')
    expect(formatXlm(0.00001, 'en')).toBe('0.0000100')
  })

  it('handles negatives, huge values and grouping', () => {
    expect(formatXlm(-1.5, 'en')).toBe('-1.5000000')
    expect(formatXlm(12_345_678.1234567, 'en')).toBe('12,345,678.1234567')
  })

  it('can use a custom precision', () => {
    expect(formatXlm(1.2345, 'en', { fractionDigits: 2 })).toBe('1.23')
  })

  it('handles invalid values', () => {
    expect(formatXlm(Number.NaN, 'en')).toBe('NaN')
  })
})

describe('formatPercent', () => {
  it('formats an already-percentage value with fixed precision', () => {
    expect(formatPercent(99.95, 'en', 2)).toBe('99.95%')
    expect(formatPercent(99.98, 'en', 1)).toBe('100.0%')
    expect(formatPercent(0, 'en', 0)).toBe('0%')
  })

  it('handles negatives, huge values and invalid input', () => {
    expect(formatPercent(-12.5, 'en', 1)).toBe('-12.5%')
    expect(formatPercent(1e9, 'en', 0)).toBe('1,000,000,000%')
    expect(formatPercent(Number.NaN, 'en', 1)).toBe('NaN')
  })
})

describe('formatCompact', () => {
  it('shortens large numbers', () => {
    expect(formatCompact(1200, 'en')).toBe('1.2K')
    expect(formatCompact(1_500_000, 'en')).toBe('1.5M')
  })

  it('handles zero, negatives and invalid values', () => {
    expect(formatCompact(0, 'en')).toBe('0')
    expect(formatCompact(-2500, 'en')).toBe('-2.5K')
    expect(formatCompact(Number.POSITIVE_INFINITY, 'en')).toBe('Infinity')
  })
})

describe('formatBytes', () => {
  it('scales using binary units', () => {
    expect(formatBytes(0, 'en')).toBe('0 B')
    expect(formatBytes(512, 'en')).toBe('512 B')
    expect(formatBytes(1024, 'en')).toBe('1.0 KB')
    expect(formatBytes(1536, 'en')).toBe('1.5 KB')
    expect(formatBytes(1024 ** 3, 'en')).toBe('1.0 GB')
  })

  it('handles negatives, huge values and invalid input', () => {
    expect(formatBytes(-1536, 'en')).toBe('-1.5 KB')
    expect(formatBytes(1024 ** 6, 'en')).toBe('1.0 EB')
    expect(formatBytes(Number.NaN, 'en')).toBe('NaN')
  })
})

describe('formatRelativeTime', () => {
  const NOW = new Date('2026-08-22T12:00:00.000Z')

  it('formats past and future times', () => {
    expect(formatRelativeTime(new Date('2026-08-20T12:00:00.000Z'), 'en', NOW)).toBe('2 days ago')
    expect(formatRelativeTime(new Date('2026-08-22T12:05:00.000Z'), 'en', NOW)).toBe('in 5 minutes')
    expect(formatRelativeTime(new Date('2026-08-22T11:59:30.000Z'), 'en', NOW)).toBe('30 seconds ago')
  })

  it('handles zero, negative and invalid input', () => {
    expect(formatRelativeTime(NOW, 'en', NOW)).toBe('now')
    expect(formatRelativeTime(new Date('2025-08-22T12:00:00.000Z'), 'en', NOW)).toBe('last year')
    expect(formatRelativeTime('not-a-date', 'en', NOW)).toBe('not-a-date')
  })

  it('follows the locale', () => {
    const formatted = formatRelativeTime(new Date('2026-08-20T12:00:00.000Z'), 'de', NOW)
    expect(formatted).not.toBe('2 days ago')
  })
})

describe('roundTo', () => {
  it('rounds to the requested precision', () => {
    expect(roundTo(1.23456, 2)).toBe(1.23)
    expect(roundTo(1.235, 2)).toBe(1.24)
    expect(roundTo(0, 2)).toBe(0)
    expect(roundTo(-1.005, 2)).toBe(-1)
  })
})
