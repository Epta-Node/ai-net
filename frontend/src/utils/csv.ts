/**
 * RFC 4180 CSV serialisation shared by the task-history and agent-analytics
 * exports (#1017, #1018).
 *
 * - Records are separated by CRLF.
 * - A field is wrapped in double quotes when it contains a comma, double
 *   quote, CR or LF; embedded double quotes are doubled.
 * - Text cells that a spreadsheet would evaluate as a formula (leading `=`,
 *   `+`, `@`, tab or CR) are prefixed with `'`. Numbers are left untouched so
 *   negative values stay numeric.
 */

export type CsvValue = string | number | boolean | null | undefined;

const NEEDS_QUOTING = /[",\r\n]/;
const FORMULA_PREFIX = /^[=+@\t\r]/;

export function formatCsvField(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';

  const text = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return NEEDS_QUOTING.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise a header row plus data rows. Always ends with a trailing CRLF. */
export function toCsv(headers: readonly string[], rows: readonly CsvValue[][]): string {
  return [headers, ...rows].map((row) => row.map(formatCsvField).join(',')).join('\r\n') + '\r\n';
}

/** ISO 8601 for a date-ish value; empty string when it cannot be parsed. */
export function toIsoDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

/** Trim `text` to at most `max` characters, marking the cut with an ellipsis. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

export const CSV_MIME_TYPE = 'text/csv;charset=utf-8';
