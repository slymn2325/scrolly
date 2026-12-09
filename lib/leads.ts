import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import type { StoryNewsletterLead } from '@/types/story';

const LEAD_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

declare global {
  var __scrollyMemoryStoryLeads: Map<string, StoryNewsletterLead> | undefined;
}

function getMemoryStoryLeadsMap(): Map<string, StoryNewsletterLead> {
  if (!globalThis.__scrollyMemoryStoryLeads) {
    globalThis.__scrollyMemoryStoryLeads = new Map<string, StoryNewsletterLead>();
  }
  return globalThis.__scrollyMemoryStoryLeads;
}

export function resetMemoryLeadsForTests(): void {
  globalThis.__scrollyMemoryStoryLeads = new Map<string, StoryNewsletterLead>();
}

export function normalizeLeadEmail(
  raw: unknown
): { email: string; subscriberDomain: string } | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase().slice(0, 160);
  if (!clean || !LEAD_EMAIL_REGEX.test(clean)) return null;
  const atIndex = clean.lastIndexOf('@');
  const subscriberDomain = atIndex > 0 ? clean.slice(atIndex + 1) : '';
  if (!subscriberDomain) return null;
  return { email: clean, subscriberDomain };
}

export async function recordStoryNewsletterLead(input: {
  storyId: string;
  ownerUserId: string;
  email: string;
  slideIndex?: number;
}): Promise<{ ok: boolean; inserted: boolean }> {
  const storyId = String(input.storyId || '').trim();
  const ownerUserId = String(input.ownerUserId || '').trim();
  const normalized = normalizeLeadEmail(input.email);
  if (!storyId || !ownerUserId || !normalized) {
    return { ok: false, inserted: false };
  }

  const slideIndex = Number.isFinite(Number(input.slideIndex))
    ? Math.max(0, Math.min(20, Math.floor(Number(input.slideIndex))))
    : 0;

  if (!hasDatabaseUrl()) {
    const map = getMemoryStoryLeadsMap();
    const dedupeKey = `${storyId}::${normalized.email}`;
    if (map.has(dedupeKey)) {
      return { ok: true, inserted: false };
    }
    const lead: StoryNewsletterLead = {
      id: `lead_${map.size + 1}_${Date.now()}`,
      storyId,
      ownerUserId,
      email: normalized.email,
      subscriberDomain: normalized.subscriberDomain,
      slideIndex,
      createdAt: new Date().toISOString(),
    };
    map.set(dedupeKey, lead);
    return { ok: true, inserted: true };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{ id: string | number }>(
    `INSERT INTO story_newsletter_leads (
       story_id, owner_user_id, email, subscriber_domain, slide_index
     )
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (story_id, email) DO NOTHING
     RETURNING id`,
    [storyId, ownerUserId, normalized.email, normalized.subscriberDomain, slideIndex]
  );

  return { ok: true, inserted: (res.rowCount ?? 0) > 0 };
}

interface LeadDbRow {
  id: string | number;
  story_id: string;
  owner_user_id: string;
  email: string;
  subscriber_domain: string | null;
  slide_index: number | null;
  created_at: Date | string | null;
}

export async function listStoryNewsletterLeads(
  storyId: string,
  ownerUserId: string
): Promise<StoryNewsletterLead[]> {
  const cleanStoryId = String(storyId || '').trim();
  const cleanOwnerId = String(ownerUserId || '').trim();
  if (!cleanStoryId || !cleanOwnerId) return [];

  if (!hasDatabaseUrl()) {
    return Array.from(getMemoryStoryLeadsMap().values())
      .filter((lead) => lead.storyId === cleanStoryId && lead.ownerUserId === cleanOwnerId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<LeadDbRow>(
    `SELECT id, story_id, owner_user_id, email, subscriber_domain, slide_index, created_at
     FROM story_newsletter_leads
     WHERE story_id = $1 AND owner_user_id = $2
     ORDER BY created_at DESC
     LIMIT 2000`,
    [cleanStoryId, cleanOwnerId]
  );

  return res.rows.map((row) => ({
    id: String(row.id),
    storyId: row.story_id,
    ownerUserId: row.owner_user_id,
    email: row.email,
    subscriberDomain: row.subscriber_domain || '',
    slideIndex: Math.max(0, Number(row.slide_index) || 0),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at || new Date().toISOString()),
  }));
}

export function deleteMemoryLeadsForStory(storyId: string): void {
  const map = globalThis.__scrollyMemoryStoryLeads;
  if (!map) return;
  const prefix = `${storyId}::`;
  for (const key of Array.from(map.keys())) {
    if (key.startsWith(prefix)) {
      map.delete(key);
    }
  }
}

const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r]/;

export function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  str = str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (FORMULA_TRIGGER_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeLeadsToCsv(leads: StoryNewsletterLead[]): string {
  const header = ['email', 'subscriber_domain', 'slide_index', 'created_at'].join(',');
  const lines = leads.map((lead) =>
    [
      escapeCsvCell(lead.email),
      escapeCsvCell(lead.subscriberDomain),
      escapeCsvCell(lead.slideIndex),
      escapeCsvCell(lead.createdAt),
    ].join(',')
  );
  return [header, ...lines].join('\r\n') + '\r\n';
}
