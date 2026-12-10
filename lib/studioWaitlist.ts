import { canonicalizeEmail, normalizeEmail } from '@/lib/auth';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import type { StoryLanguage } from '@/types/story';

export type StudioWaitlistTriggerSource =
  | 'quota_pill'
  | 'ai_limit'
  | 'story_limit'
  | 'final_slide_cta'
  | 'brand_theme'
  | 'hide_branding'
  | 'allowed_embed_domains'
  | 'landing_pricing'
  | 'unknown';

const VALID_TRIGGER_SOURCES = new Set<StudioWaitlistTriggerSource>([
  'quota_pill',
  'ai_limit',
  'story_limit',
  'final_slide_cta',
  'brand_theme',
  'hide_branding',
  'allowed_embed_domains',
  'landing_pricing',
  'unknown',
]);

export interface StudioWaitlistRecord {
  id: string;
  userId: string | null;
  email: string;
  canonicalEmail: string;
  name: string;
  triggerSource: StudioWaitlistTriggerSource;
  currency: string;
  countryCode: string;
  language: StoryLanguage;
  organization: string;
  createdAt: string;
}

declare global {
  var __scrollyMemoryStudioWaitlist: StudioWaitlistRecord[] | undefined;
}

function getMemoryStudioWaitlist(): StudioWaitlistRecord[] {
  if (!globalThis.__scrollyMemoryStudioWaitlist) {
    globalThis.__scrollyMemoryStudioWaitlist = [];
  }
  return globalThis.__scrollyMemoryStudioWaitlist;
}

export function listMemoryStudioWaitlistEntries(): StudioWaitlistRecord[] {
  return [...getMemoryStudioWaitlist()];
}

export function sanitizeTriggerSource(raw: unknown): StudioWaitlistTriggerSource {
  const clean = String(raw || '')
    .trim()
    .toLowerCase() as StudioWaitlistTriggerSource;
  return VALID_TRIGGER_SOURCES.has(clean) ? clean : 'unknown';
}

export async function createStudioWaitlistEntry(input: {
  userId?: string | null;
  email: string;
  name?: string | null;
  triggerSource?: unknown;
  currency?: unknown;
  countryCode?: unknown;
  language?: unknown;
  organization?: unknown;
}): Promise<StudioWaitlistRecord> {
  const email = normalizeEmail(input.email).slice(0, 180);
  const canonicalEmail = canonicalizeEmail(email).slice(0, 180);
  const userId =
    typeof input.userId === 'string' && input.userId.trim()
      ? input.userId.trim().slice(0, 128)
      : null;
  const name = sanitizeDisplayText(input.name ?? '', 120);
  const triggerSource = sanitizeTriggerSource(input.triggerSource);
  const rawCurrency = String(input.currency || 'USD')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 8);
  const currency = rawCurrency.length === 3 ? rawCurrency : 'USD';
  const rawCountry = String(input.countryCode || 'US')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
  const countryCode = rawCountry.length >= 2 ? rawCountry : 'US';
  const language: StoryLanguage = input.language === 'en' ? 'en' : 'tr';
  const organization = sanitizeDisplayText(input.organization ?? '', 140);
  const nowIso = new Date().toISOString();

  if (!hasDatabaseUrl()) {
    const list = getMemoryStudioWaitlist();
    const record: StudioWaitlistRecord = {
      id: String(list.length + 1),
      userId,
      email,
      canonicalEmail,
      name,
      triggerSource,
      currency,
      countryCode,
      language,
      organization,
      createdAt: nowIso,
    };
    list.push(record);
    return record;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{ id: string | number; created_at: Date | string }>(
    `INSERT INTO studio_pro_waitlist (
       user_id, email, canonical_email, name, trigger_source, currency, country_code, language, organization
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, created_at`,
    [
      userId,
      email,
      canonicalEmail,
      name,
      triggerSource,
      currency,
      countryCode,
      language,
      organization,
    ]
  );

  const row = res.rows[0];
  return {
    id: String(row?.id ?? ''),
    userId,
    email,
    canonicalEmail,
    name,
    triggerSource,
    currency,
    countryCode,
    language,
    organization,
    createdAt:
      row?.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row?.created_at || nowIso),
  };
}
