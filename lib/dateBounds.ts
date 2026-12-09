/**
 * Pure UTC date-bound helpers shared across quiz submission and auth merge logic.
 */

export function sanitizeIsoDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

/**
 * Returns true if `dateStr` (YYYY-MM-DD) is within +/- 42 hours of current UTC time,
 * preserving UTC +/- 1 day tolerance for players across timezones while rejecting
 * far-past or future dates.
 */
export function isDateNearUtc(dateStr: string, nowMs = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(nowMs - parsed) <= 42 * 60 * 60 * 1000;
}

/**
 * Returns true if `dateStr` (YYYY-MM-DD) is not more than 1 day ahead of UTC now
 * (allowing eastern timezones up to UTC+14 while preserving historical past dates
 * and rejecting fabricated future dates).
 */
export function isDateNotInFutureUtc(dateStr: string, nowMs = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs + 24 * 60 * 60 * 1000;
}
