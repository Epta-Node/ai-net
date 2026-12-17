/**
 * Locale-aware date and number formatting.
 *
 * These helpers take the locale as an argument instead of reading `i18n.language`
 * themselves, so they stay pure functions with no dependency on the i18n
 * instance: callers pass `i18n.language` from `useTranslation()`.
 *
 * They replace bare `toLocaleString()` / `toLocaleDateString()` calls, which
 * silently use the *browser's* locale and so ignored the language the user
 * picked in the switcher.
 */

const FALLBACK_LOCALE = 'en'

/** The option bags that reproduce the legacy `toLocale*` defaults exactly. */
const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
}

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
}

/**
 * Constructing an `Intl` formatter is expensive relative to formatting with
 * one, and these run once per table row, so keep them keyed by locale+options.
 */
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>()
const numberFormatters = new Map<string, Intl.NumberFormat>()

/**
 * `Intl` throws a `RangeError` on a malformed language tag, and the locale
 * ultimately comes from the browser through the language detector, so it is not
 * guaranteed to be well formed. A bad tag must not take the page down.
 */
function getDateTimeFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  const cached = dateTimeFormatters.get(key)
  if (cached) return cached

  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat(locale, options)
  } catch {
    formatter = new Intl.DateTimeFormat(FALLBACK_LOCALE, options)
  }
  dateTimeFormatters.set(key, formatter)
  return formatter
}

function getNumberFormatter(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options ?? {})}`
  const cached = numberFormatters.get(key)
  if (cached) return cached

  let formatter: Intl.NumberFormat
  try {
    formatter = new Intl.NumberFormat(locale, options)
  } catch {
    formatter = new Intl.NumberFormat(FALLBACK_LOCALE, options)
  }
  numberFormatters.set(key, formatter)
  return formatter
}

export type DateInput = Date | string | number

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value)
}

/**
 * Unlike `date.toLocaleString()`, which returns the string `"Invalid Date"`,
 * `Intl.DateTimeFormat.format()` *throws* on an invalid date. The API can send a
 * malformed timestamp, so every formatter below goes through this guard and
 * falls back to showing the raw value rather than crashing the render.
 */
function formatDateWith(
  value: DateInput,
  locale: string,
  options: Intl.DateTimeFormatOptions
): string {
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : String(value)
  }
  return getDateTimeFormatter(locale, options).format(date)
}

/** Date and time, matching the shape `toLocaleString()` used to produce. */
export function formatDateTime(value: DateInput, locale: string): string {
  return formatDateWith(value, locale, DATE_TIME_OPTIONS)
}

/** Date only, matching the shape `toLocaleDateString()` used to produce. */
export function formatDate(
  value: DateInput,
  locale: string,
  options: Intl.DateTimeFormatOptions = DATE_OPTIONS
): string {
  return formatDateWith(value, locale, options)
}

/** Time only. Callers pass the precision they want (hour/minute/second). */
export function formatTime(
  value: DateInput,
  locale: string,
  options: Intl.DateTimeFormatOptions
): string {
  return formatDateWith(value, locale, options)
}

/**
 * Grouped number formatting.
 *
 * Deliberately not used for XLM amounts: Stellar balances are fixed-precision
 * (7 decimals) and grouping or rounding them would be wrong for the domain.
 */
export function formatNumber(value: number, locale: string, options?: Intl.NumberFormatOptions): string {
  if (!Number.isFinite(value)) return String(value)
  return getNumberFormatter(locale, options).format(value)
}

/**
 * Fixed-precision decimal, the locale-aware replacement for `toFixed()`.
 *
 * `useGrouping` is off so the output matches the `toFixed()` it replaces (no
 * thousands separators), while the decimal separator still follows the locale.
 */
export function formatDecimal(value: number, locale: string, digits = 2): string {
  if (!Number.isFinite(value)) return String(value)
  return getNumberFormatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(value)
}

/**
 * Stellar amounts are fixed at 7 decimal places. This keeps that precision and
 * adds locale grouping, which is the main reason not to use `toFixed(7)`.
 */
export function formatXlm(
  value: number,
  locale: string,
  options: { fractionDigits?: number } = {}
): string {
  if (!Number.isFinite(value)) return String(value)
  const digits = options.fractionDigits ?? 7
  return getNumberFormatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/**
 * Formats a value that is already a percentage (e.g. `99.95` → `"99.95%"`).
 * `digits` fixes the fractional precision, matching the `toFixed(n) + '%'` it
 * replaces. The percent sign placement follows the locale.
 */
export function formatPercent(value: number, locale: string, digits = 1): string {
  if (!Number.isFinite(value)) return String(value)
  return getNumberFormatter(locale, {
    style: 'unit',
    unit: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** Compact notation for large counts (`1200` → `"1.2K"`). */
export function formatCompact(value: number, locale: string): string {
  if (!Number.isFinite(value)) return String(value)
  return getNumberFormatter(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'] as const

/** Human-readable byte count using binary (1024) units. */
export function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes)) return String(bytes)
  const sign = bytes < 0 ? '-' : ''
  let value = Math.abs(bytes)
  let unit = 0
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : 1
  const formatted = getNumberFormatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
  return `${sign}${formatted} ${BYTE_UNITS[unit]}`
}

const RELATIVE_UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
  ['second', 1],
]

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>()

function getRelativeFormatter(locale: string): Intl.RelativeTimeFormat {
  const cached = relativeFormatters.get(locale)
  if (cached) return cached

  let formatter: Intl.RelativeTimeFormat
  try {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  } catch {
    formatter = new Intl.RelativeTimeFormat(FALLBACK_LOCALE, { numeric: 'auto' })
  }
  relativeFormatters.set(locale, formatter)
  return formatter
}

/**
 * Relative time from `now` (`"2 days ago"`, `"in 5 minutes"`). Invalid dates
 * fall back to the raw value, mirroring the other formatters.
 */
export function formatRelativeTime(
  value: DateInput,
  locale: string,
  now: Date = new Date()
): string {
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : String(value)
  }

  const deltaSeconds = Math.round((date.getTime() - now.getTime()) / 1000)
  const magnitude = Math.abs(deltaSeconds)
  const [unit, secondsPerUnit] =
    RELATIVE_UNITS.find(([, seconds]) => magnitude >= seconds) ?? RELATIVE_UNITS[RELATIVE_UNITS.length - 1]

  return getRelativeFormatter(locale).format(
    Math.round(deltaSeconds / secondsPerUnit),
    unit
  )
}

/** Rounds to `digits` decimals without going through `toFixed()`. */
export function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
