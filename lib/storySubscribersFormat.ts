const EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const FORMULA_PREFIX_REGEX = /^[\t\r]*[=+\-@]|^[\t\r]/;

export interface CsvSubscriberRow {
  email: string;
  subscribedAt: string;
}

/**
 * Validates email syntax and returns canonical lowercase email, or null if invalid.
 */
export function normalizeSubscriberEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex > 64) return null;
  if (trimmed.includes('..')) return null;
  if (!EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

/**
 * Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) to prevent CSV injection
 * when exported files are opened in Excel or Google Sheets.
 */
export function neutralizeCsvCell(value: string): string {
  const safe = String(value ?? '').replace(/\0/g, '');
  if (!safe) return '';
  if (FORMULA_PREFIX_REGEX.test(safe)) {
    return `'${safe}`;
  }
  return safe;
}

/**
 * Escapes a single CSV field according to RFC 4180 after formula neutralization.
 */
export function formatCsvField(value: string): string {
  const neutralized = neutralizeCsvCell(value);
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * Builds a UTF-8 CSV string with columns: email, subscribed_at, story_title.
 */
export function buildSubscribersCsv(
  subscribers: ReadonlyArray<CsvSubscriberRow>,
  storyTitle: string
): string {
  const lines: string[] = ['email,subscribed_at,story_title'];
  for (const sub of subscribers) {
    lines.push(
      [
        formatCsvField(sub.email),
        formatCsvField(sub.subscribedAt),
        formatCsvField(storyTitle),
      ].join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Builds a safe ASCII filename slug for Content-Disposition attachment headers.
 */
export function buildSubscribersCsvFilename(storyId: string, storyTitle: string): string {
  const slug = String(storyTitle || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const safeId = String(storyId || 'story').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return slug ? `subscribers-${slug}-${safeId}.csv` : `subscribers-${safeId}.csv`;
}
