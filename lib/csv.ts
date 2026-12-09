import type { StorySubscriberRecord } from '@/types/story';

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula injection
 * by prefixing leading `=`, `+`, `-`, `@`, tab, or CR characters with a single quote.
 */
export function escapeCsvCell(raw: string): string {
  const str = String(raw ?? '');
  const neutralized = FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(neutralized) || neutralized !== str) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildSubscribersCsv(subscribers: StorySubscriberRecord[]): string {
  const lines = ['email,subscribed_at'];
  for (const sub of subscribers) {
    lines.push(`${escapeCsvCell(sub.email)},${escapeCsvCell(sub.subscribedAt)}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}
