import { randomInt } from 'node:crypto';
import { getUserPlanById, normalizeAccountPlan } from '@/lib/auth';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { normalizeSubscriberEmail } from '@/lib/storySubscribersFormat';
import {
  DEFAULT_STORY_THEME,
  STORY_GRADIENT_PRESETS,
  type StoryAnalyticsSummary,
  type StoryBrandTheme,
  type StoryCardItem,
  type StoryCtaConfig,
  type StoryFontStyle,
  type StoryLanguage,
  type StoryMediaChoice,
  type StoryPlan,
  type StoryPlanFeatures,
  type StoryQuotaSummary,
  type StoryRecord,
  type StorySubscriberRecord,
  type StorySurfaceStyle,
  type StoryTextAlign,
  type StoryTheme,
} from '@/types/story';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export const STARTER_MONTHLY_AI_LIMIT = 2;
export const STARTER_ACTIVE_STORIES_LIMIT = 3;
export const PRO_MONTHLY_AI_LIMIT = 200;
export const PRO_ACTIVE_STORIES_LIMIT = 100;

export type ProFeatureKey =
  | 'final_slide_cta'
  | 'brand_theme'
  | 'hide_branding'
  | 'allowed_embed_domains';

export function getStoryPlanFeatures(plan: StoryPlan): StoryPlanFeatures {
  const isPro = plan === 'pro';
  return {
    customCta: isPro,
    whiteLabelBranding: isPro,
    hideScrollyFooter: isPro,
    allowedEmbedDomains: isPro,
  };
}

export function detectProFeatureUsage(params: {
  ctaConfig?: StoryCtaConfig | null;
  brandTheme?: StoryBrandTheme | null;
  allowedEmbedDomains?: string[] | null;
}): ProFeatureKey | null {
  if (params.ctaConfig?.enabled) {
    return 'final_slide_cta';
  }
  if (params.brandTheme?.hideBranding) {
    return 'hide_branding';
  }
  if (
    (typeof params.brandTheme?.logoUrl === 'string' && params.brandTheme.logoUrl.trim().length > 0) ||
    (typeof params.brandTheme?.brandName === 'string' &&
      params.brandTheme.brandName.trim().length > 0)
  ) {
    return 'brand_theme';
  }
  if (Array.isArray(params.allowedEmbedDomains) && params.allowedEmbedDomains.length > 0) {
    return 'allowed_embed_domains';
  }
  return null;
}

const STORY_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const STORY_ID_REGEX = /^[a-zA-Z0-9_-]{4,40}$/;
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const DOMAIN_HOSTNAME_REGEX =
  /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const VALID_GRADIENT_IDS = new Set(STORY_GRADIENT_PRESETS.map((g) => g.id));

export function sanitizeAllowedEmbedDomains(raw: unknown): string[] {
  let entries: string[] = [];
  if (Array.isArray(raw)) {
    entries = raw.filter((v): v is string => typeof v === 'string');
  } else if (typeof raw === 'string') {
    entries = raw.split(/[\s,;]+/);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of entries) {
    const trimmed = item.trim().toLowerCase();
    if (!trimmed) continue;
    let candidate = trimmed;
    if (candidate.includes('://')) {
      try {
        candidate = new URL(candidate).hostname.toLowerCase();
      } catch {
        continue;
      }
    }
    candidate = candidate.replace(/\/.*$/, '').replace(/:\d+$/, '');
    if (!DOMAIN_HOSTNAME_REGEX.test(candidate)) continue;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      out.push(candidate);
    }
    if (out.length >= 20) break;
  }
  return out;
}

export type StoryEventType =
  | 'slide_view'
  | 'guess_answer'
  | 'cta_click'
  | 'newsletter_signup'
  | 'story_complete';

export interface StoryMemoryEvent {
  storyId: string;
  deviceId: string | null;
  slideIndex: number;
  eventType: StoryEventType;
  meta: Record<string, unknown>;
  createdAt: string;
}

declare global {
  var __scrollyMemoryStories: Map<string, StoryRecord> | undefined;
  var __scrollyMemoryStoryUsage: Map<string, number> | undefined;
  var __scrollyMemoryStoryEvents: StoryMemoryEvent[] | undefined;
  var __scrollyMemoryStorySubscribers: Map<string, StorySubscriberRecord[]> | undefined;
  var __scrollyMemorySubscriberSeq: number | undefined;
}

function getMemoryStoriesMap(): Map<string, StoryRecord> {
  if (!globalThis.__scrollyMemoryStories) {
    globalThis.__scrollyMemoryStories = new Map<string, StoryRecord>();
  }
  return globalThis.__scrollyMemoryStories;
}

function getMemoryStoryUsageMap(): Map<string, number> {
  if (!globalThis.__scrollyMemoryStoryUsage) {
    globalThis.__scrollyMemoryStoryUsage = new Map<string, number>();
  }
  return globalThis.__scrollyMemoryStoryUsage;
}

function getMemoryStoryEventsList(): StoryMemoryEvent[] {
  if (!globalThis.__scrollyMemoryStoryEvents) {
    globalThis.__scrollyMemoryStoryEvents = [];
  }
  return globalThis.__scrollyMemoryStoryEvents;
}

function getMemoryStorySubscribersMap(): Map<string, StorySubscriberRecord[]> {
  if (!globalThis.__scrollyMemoryStorySubscribers) {
    globalThis.__scrollyMemoryStorySubscribers = new Map<string, StorySubscriberRecord[]>();
  }
  return globalThis.__scrollyMemoryStorySubscribers;
}

function nextMemorySubscriberId(): string {
  globalThis.__scrollyMemorySubscriberSeq = (globalThis.__scrollyMemorySubscriberSeq ?? 0) + 1;
  return String(globalThis.__scrollyMemorySubscriberSeq);
}

export function getMaxDailyAiGenerations(): number {
  const parsed = Number(process.env.MAX_DAILY_AI_STORY_GENERATIONS);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return Math.min(5000, Math.floor(parsed));
  }
  return 50;
}

function currentMonthBucketKey(userId: string): string {
  const ym = new Date().toISOString().slice(0, 7);
  return `user_month:${userId}:${ym}`;
}

function currentGlobalDayBucketKey(): string {
  const ymd = new Date().toISOString().slice(0, 10);
  return `global_day:${ymd}`;
}

export function generateStoryId(length = 8): string {
  const safeLen = Math.max(6, Math.min(12, Math.floor(length)));
  let suffix = '';
  for (let i = 0; i < safeLen; i += 1) {
    suffix += STORY_ID_ALPHABET[randomInt(0, STORY_ID_ALPHABET.length)];
  }
  return `st_${suffix}`;
}

export function isValidStoryId(raw: unknown): raw is string {
  return typeof raw === 'string' && STORY_ID_REGEX.test(raw.trim());
}

export function sanitizeStoryHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 800);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username !== '' || parsed.password !== '') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeStoryMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 800);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username !== '' || parsed.password !== '') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeStoryTheme(raw: unknown): StoryTheme {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STORY_THEME };
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === 'light' ? 'light' : 'dark';
  const accentRaw = typeof obj.accent === 'string' ? obj.accent.trim() : '';
  const accent = HEX_COLOR_REGEX.test(accentRaw) ? accentRaw.toUpperCase() : DEFAULT_STORY_THEME.accent;

  const surfaceStyle: StorySurfaceStyle =
    obj.surfaceStyle === 'solid' || obj.surfaceStyle === 'editorial' ? obj.surfaceStyle : 'glass';

  const rawOpacity = Number(obj.overlayOpacity);
  const overlayOpacity = Number.isFinite(rawOpacity)
    ? Math.max(20, Math.min(85, Math.round(rawOpacity)))
    : (DEFAULT_STORY_THEME.overlayOpacity ?? 58);

  const textAlign: StoryTextAlign = obj.textAlign === 'center' ? 'center' : 'left';
  const fontStyle: StoryFontStyle =
    obj.fontStyle === 'editorial' || obj.fontStyle === 'rounded' ? obj.fontStyle : 'modern';

  return { mode, accent, surfaceStyle, overlayOpacity, textAlign, fontStyle };
}

export function sanitizeStoryCtaConfig(raw: unknown): StoryCtaConfig {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return {};
  }
  const obj = candidate as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const type = obj.type === 'newsletter' ? 'newsletter' : 'link';
  const label = sanitizeDisplayText(obj.label, 80) || undefined;
  const url = sanitizeStoryHttpUrl(obj.url) || undefined;
  const placeholder = sanitizeDisplayText(obj.placeholder, 80) || undefined;
  const successMessage = sanitizeDisplayText(obj.successMessage, 140) || undefined;
  const description = sanitizeDisplayText(obj.description, 180) || undefined;

  return {
    enabled,
    type,
    ...(label ? { label } : {}),
    ...(url ? { url } : {}),
    ...(placeholder ? { placeholder } : {}),
    ...(successMessage ? { successMessage } : {}),
    ...(description ? { description } : {}),
  };
}

function sanitizeBrandLogoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 800);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !/[\s"'<>]/.test(trimmed)) {
    return trimmed;
  }
  const httpsOnly = sanitizeStoryMediaUrl(trimmed);
  return httpsOnly || undefined;
}

export function sanitizeStoryBrandTheme(raw: unknown): StoryBrandTheme {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return {};
  }
  const obj = candidate as Record<string, unknown>;
  const accentRaw = typeof obj.accent === 'string' ? obj.accent.trim() : '';
  const accent = HEX_COLOR_REGEX.test(accentRaw) ? accentRaw.toUpperCase() : undefined;
  const logoUrl = sanitizeBrandLogoUrl(obj.logoUrl);
  const brandName = sanitizeDisplayText(obj.brandName, 60) || undefined;
  const hideBranding = Boolean(obj.hideBranding);

  return {
    ...(accent ? { accent } : {}),
    ...(logoUrl ? { logoUrl } : {}),
    ...(brandName ? { brandName } : {}),
    ...(hideBranding ? { hideBranding: true } : {}),
  };
}

function sanitizeCardMediaAlternatives(raw: unknown): StoryMediaChoice[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StoryMediaChoice[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const url = sanitizeStoryMediaUrl(obj.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const posterUrl = sanitizeStoryMediaUrl(obj.posterUrl);
    const provider = sanitizeDisplayText(obj.provider, 32);
    const type = sanitizeDisplayText(obj.type, 24);
    out.push({
      url,
      ...(posterUrl ? { posterUrl } : {}),
      ...(provider ? { provider } : {}),
      ...(type ? { type } : {}),
    });
    if (out.length >= 6) break;
  }
  return out.length > 0 ? out : undefined;
}

export function sanitizeStoryCards(raw: unknown, lang: StoryLanguage): StoryCardItem[] {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];

  const seenIds = new Set<string>();
  const out: StoryCardItem[] = [];

  for (let idx = 0; idx < candidate.length; idx += 1) {
    const item = candidate[idx];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;

    const rawId = typeof obj.id === 'string' ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    let cardId = rawId.slice(0, 48) || `card-${idx + 1}`;
    if (seenIds.has(cardId)) {
      cardId = `${cardId}-${idx + 1}`;
    }

    const headline = sanitizeDisplayText(obj.headline, 140);
    const body = sanitizeDisplayText(obj.body, 520);
    if (!headline || !body) continue;

    const quizEnabled = obj.quizEnabled === false ? false : true;
    const rawQuestion = sanitizeDisplayText(obj.question, 220);
    const question =
      rawQuestion ||
      (quizEnabled
        ? ''
        : lang === 'tr'
          ? 'Hızlı Tahmin: Bu karttaki temel bulgu hangisidir?'
          : 'Quick Guess: What is the key takeaway of this card?');
    if (!question) continue;

    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    let options = rawOptions
      .slice(0, 4)
      .map((opt) => sanitizeDisplayText(opt, 120))
      .filter((opt) => Boolean(opt));
    if (options.length < 2) {
      if (quizEnabled) continue;
      options =
        lang === 'tr' ? ['Doğru Seçenek', 'Diğer Seçenek'] : ['Key Answer', 'Alternative'];
    }

    const rawIndex = Number(obj.correctIndex);
    const correctIndex =
      Number.isFinite(rawIndex) && rawIndex >= 0
        ? Math.min(options.length - 1, Math.floor(rawIndex))
        : 0;

    const sourceLabel =
      sanitizeDisplayText(obj.sourceLabel, 100) ||
      (lang === 'tr' ? 'Doğrulanmış Kaynak' : 'Verified Source');
    const mediaUrl = sanitizeStoryMediaUrl(obj.mediaUrl);

    const rawGradient = typeof obj.gradientId === 'string' ? obj.gradientId.trim() : '';
    const gradientId = VALID_GRADIENT_IDS.has(rawGradient)
      ? rawGradient
      : STORY_GRADIENT_PRESETS[out.length % STORY_GRADIENT_PRESETS.length].id;

    const ctaLabel = sanitizeDisplayText(obj.ctaLabel, 60) || undefined;
    const sanitizedCtaUrl = sanitizeStoryHttpUrl(obj.ctaUrl);
    const ctaUrl = ctaLabel && sanitizedCtaUrl ? sanitizedCtaUrl : undefined;
    const mediaAlternatives = sanitizeCardMediaAlternatives(obj.mediaAlternatives);

    seenIds.add(cardId);
    out.push({
      id: cardId,
      headline,
      body,
      question,
      options,
      correctIndex,
      sourceLabel,
      mediaUrl,
      gradientId,
      quizEnabled,
      ...(ctaLabel ? { ctaLabel } : {}),
      ...(ctaUrl ? { ctaUrl } : {}),
      ...(mediaAlternatives ? { mediaAlternatives } : {}),
    });

    if (out.length >= 12) break;
  }

  return out;
}

export function buildStoryEmbedArtifacts(
  id: string,
  title: string,
  origin?: string
): { embedUrl: string; iframeCode: string } {
  const safeBase =
    origin && /^https?:\/\//i.test(origin)
      ? origin.replace(/\/+$/, '')
      : PUBLIC_SITE_ORIGIN;
  const safeId = encodeURIComponent(id);
  const embedUrl = `${safeBase}/embed/${safeId}`;
  const safeTitle = sanitizeDisplayText(title, 100, 'Scrolly Story').replace(/"/g, '&quot;');
  const iframeCode = `<iframe src="${embedUrl}" title="${safeTitle}" width="100%" height="640" style="border:0;border-radius:20px;overflow:hidden;max-width:460px;" loading="lazy" allow="clipboard-write" allowfullscreen></iframe>`;
  return { embedUrl, iframeCode };
}

interface StoryDbRow {
  id: string;
  owner_user_id?: string | null;
  title: string;
  source_url: string | null;
  language: string | null;
  theme: unknown;
  cta_config?: unknown;
  brand_theme?: unknown;
  cards: unknown;
  is_public?: boolean | null;
  allow_embed?: boolean | null;
  allowed_embed_domains?: unknown;
  views_count: number | null;
  completions_count: number | null;
  created_at: Date | string | null;
  updated_at?: Date | string | null;
}

function rowToStoryRecord(row: StoryDbRow): StoryRecord {
  const language: StoryLanguage = row.language === 'en' ? 'en' : 'tr';
  return {
    id: row.id,
    ownerUserId: row.owner_user_id ?? null,
    title: sanitizeDisplayText(row.title, 140, 'Scrolly Story'),
    sourceUrl: sanitizeStoryHttpUrl(row.source_url),
    language,
    theme: sanitizeStoryTheme(row.theme),
    ctaConfig: sanitizeStoryCtaConfig(row.cta_config),
    brandTheme: sanitizeStoryBrandTheme(row.brand_theme),
    cards: sanitizeStoryCards(row.cards, language),
    isPublic: row.is_public !== false,
    allowEmbed: row.allow_embed !== false,
    allowedEmbedDomains: sanitizeAllowedEmbedDomains(row.allowed_embed_domains),
    viewsCount: Math.max(0, Number(row.views_count) || 0),
    completionsCount: Math.max(0, Number(row.completions_count) || 0),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at || new Date().toISOString()),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : row.updated_at
          ? String(row.updated_at)
          : undefined,
  };
}

export async function getStoryQuotaSummary(userId: string): Promise<StoryQuotaSummary> {
  const userBucket = currentMonthBucketKey(userId);
  const globalBucket = currentGlobalDayBucketKey();
  const dailyMax = getMaxDailyAiGenerations();

  if (!hasDatabaseUrl()) {
    const plan = await getUserPlanById(userId);
    const aiMonthlyLimit = plan === 'pro' ? PRO_MONTHLY_AI_LIMIT : STARTER_MONTHLY_AI_LIMIT;
    const activeStoriesLimit =
      plan === 'pro' ? PRO_ACTIVE_STORIES_LIMIT : STARTER_ACTIVE_STORIES_LIMIT;
    const usage = getMemoryStoryUsageMap();
    const stories = Array.from(getMemoryStoriesMap().values()).filter(
      (s) => s.ownerUserId === userId
    );
    const aiMonthlyUsed = Math.max(0, usage.get(userBucket) ?? 0);
    const dailyUsed = Math.max(0, usage.get(globalBucket) ?? 0);
    return {
      plan,
      aiMonthlyLimit,
      aiMonthlyUsed,
      aiMonthlyRemaining: Math.max(0, aiMonthlyLimit - aiMonthlyUsed),
      activeStoriesLimit,
      activeStoriesCount: stories.length,
      dailyGlobalRemaining: Math.max(0, dailyMax - dailyUsed),
      features: getStoryPlanFeatures(plan),
    };
  }

  await ensureSchema();
  const pool = getPool();
  const [usageRes, countRes, userRes] = await Promise.all([
    pool.query<{ bucket_key: string; count: number }>(
      `SELECT bucket_key, count FROM story_usage WHERE bucket_key = ANY($1::text[])`,
      [[userBucket, globalBucket]]
    ),
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::INT AS total FROM stories WHERE owner_user_id = $1`,
      [userId]
    ),
    pool.query<{ plan: string | null }>(
      `SELECT plan FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    ),
  ]);

  const plan = normalizeAccountPlan(userRes.rows[0]?.plan);
  const aiMonthlyLimit = plan === 'pro' ? PRO_MONTHLY_AI_LIMIT : STARTER_MONTHLY_AI_LIMIT;
  const activeStoriesLimit =
    plan === 'pro' ? PRO_ACTIVE_STORIES_LIMIT : STARTER_ACTIVE_STORIES_LIMIT;

  let aiMonthlyUsed = 0;
  let dailyUsed = 0;
  for (const row of usageRes.rows) {
    if (row.bucket_key === userBucket) aiMonthlyUsed = Math.max(0, Number(row.count) || 0);
    if (row.bucket_key === globalBucket) dailyUsed = Math.max(0, Number(row.count) || 0);
  }
  const activeStoriesCount = Math.max(0, Number(countRes.rows[0]?.total) || 0);

  return {
    plan,
    aiMonthlyLimit,
    aiMonthlyUsed,
    aiMonthlyRemaining: Math.max(0, aiMonthlyLimit - aiMonthlyUsed),
    activeStoriesLimit,
    activeStoriesCount,
    dailyGlobalRemaining: Math.max(0, dailyMax - dailyUsed),
    features: getStoryPlanFeatures(plan),
  };
}

export async function checkAiGenerationAllowed(
  userId: string
): Promise<
  | { ok: true; quota: StoryQuotaSummary }
  | { ok: false; error: 'daily_circuit_breaker' | 'monthly_ai_quota_exceeded'; quota: StoryQuotaSummary }
> {
  const quota = await getStoryQuotaSummary(userId);
  if (quota.dailyGlobalRemaining <= 0) {
    return { ok: false, error: 'daily_circuit_breaker', quota };
  }
  if (quota.aiMonthlyRemaining <= 0) {
    return { ok: false, error: 'monthly_ai_quota_exceeded', quota };
  }
  return { ok: true, quota };
}

export async function consumeAiGenerationCredit(userId: string): Promise<StoryQuotaSummary> {
  const userBucket = currentMonthBucketKey(userId);
  const globalBucket = currentGlobalDayBucketKey();

  if (!hasDatabaseUrl()) {
    const usage = getMemoryStoryUsageMap();
    usage.set(userBucket, (usage.get(userBucket) ?? 0) + 1);
    usage.set(globalBucket, (usage.get(globalBucket) ?? 0) + 1);
    return getStoryQuotaSummary(userId);
  }

  await ensureSchema();
  const pool = getPool();
  await pool.query(
    `INSERT INTO story_usage (bucket_key, count, updated_at)
     VALUES ($1, 1, NOW()), ($2, 1, NOW())
     ON CONFLICT (bucket_key) DO UPDATE
       SET count = story_usage.count + 1,
           updated_at = NOW()`,
    [userBucket, globalBucket]
  );

  return getStoryQuotaSummary(userId);
}

export async function listStoriesByOwner(ownerUserId: string): Promise<StoryRecord[]> {
  const cleanOwner = String(ownerUserId || '').trim();
  if (!cleanOwner) return [];

  if (!hasDatabaseUrl()) {
    const owned = Array.from(getMemoryStoriesMap().values())
      .filter((s) => s.ownerUserId === cleanOwner)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const analyticsMap = await getStoryAnalyticsMap(owned);
    return owned.map((story) => ({
      ...story,
      analytics: analyticsMap[story.id],
    }));
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<StoryDbRow>(
    `SELECT id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
            is_public, allow_embed, allowed_embed_domains,
            views_count, completions_count, created_at, updated_at
     FROM stories
     WHERE owner_user_id = $1
     ORDER BY created_at DESC
     LIMIT 24`,
    [cleanOwner]
  );
  const stories = res.rows.map(rowToStoryRecord);
  const analyticsMap = await getStoryAnalyticsMap(stories);
  return stories.map((story) => ({
    ...story,
    analytics: analyticsMap[story.id],
  }));
}

export async function createStory(input: {
  ownerUserId: string;
  title?: unknown;
  sourceUrl?: unknown;
  language?: unknown;
  theme?: unknown;
  ctaConfig?: unknown;
  brandTheme?: unknown;
  cards?: unknown;
  isPublic?: unknown;
  allowEmbed?: unknown;
  allowedEmbedDomains?: unknown;
}): Promise<
  | { ok: true; story: StoryRecord }
  | { ok: false; error: 'invalid_title' | 'invalid_cards' | 'story_limit_reached' }
  | { ok: false; error: 'pro_feature_required'; feature: ProFeatureKey }
> {
  const ownerUserId = String(input.ownerUserId || '').trim();
  const language: StoryLanguage = input.language === 'en' ? 'en' : 'tr';
  const title = sanitizeDisplayText(input.title, 140);
  if (!title || title.length < 2) {
    return { ok: false, error: 'invalid_title' };
  }

  const cards = sanitizeStoryCards(input.cards, language);
  if (cards.length === 0) {
    return { ok: false, error: 'invalid_cards' };
  }

  const quota = await getStoryQuotaSummary(ownerUserId);
  if (quota.activeStoriesCount >= quota.activeStoriesLimit) {
    return { ok: false, error: 'story_limit_reached' };
  }

  const sourceUrl = sanitizeStoryHttpUrl(input.sourceUrl);
  const theme = sanitizeStoryTheme(input.theme);
  const ctaConfig = sanitizeStoryCtaConfig(input.ctaConfig);
  const brandTheme = sanitizeStoryBrandTheme(input.brandTheme);
  const isPublic = input.isPublic === false ? false : true;
  const allowEmbed = input.allowEmbed === false ? false : true;
  const allowedEmbedDomains = sanitizeAllowedEmbedDomains(input.allowedEmbedDomains);

  if (quota.plan !== 'pro') {
    const gatedFeature = detectProFeatureUsage({
      ctaConfig,
      brandTheme,
      allowedEmbedDomains,
    });
    if (gatedFeature) {
      return { ok: false, error: 'pro_feature_required', feature: gatedFeature };
    }
  }
  const nowIso = new Date().toISOString();

  if (!hasDatabaseUrl()) {
    const map = getMemoryStoriesMap();
    let id = generateStoryId(8);
    for (let attempt = 0; attempt < 6 && map.has(id); attempt += 1) {
      id = generateStoryId(8);
    }
    const story: StoryRecord = {
      id,
      ownerUserId,
      title,
      sourceUrl,
      language,
      theme,
      ctaConfig,
      brandTheme,
      cards,
      isPublic,
      allowEmbed,
      allowedEmbedDomains,
      viewsCount: 0,
      completionsCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    map.set(id, story);
    return { ok: true, story };
  }

  await ensureSchema();
  const pool = getPool();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = generateStoryId(8);
    const res = await pool.query<StoryDbRow>(
      `INSERT INTO stories (
         id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
         is_public, allow_embed, allowed_embed_domains, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11, $12::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING
       RETURNING id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
                 is_public, allow_embed, allowed_embed_domains,
                 views_count, completions_count, created_at, updated_at`,
      [
        id,
        ownerUserId,
        title,
        sourceUrl,
        language,
        JSON.stringify(theme),
        JSON.stringify(ctaConfig),
        JSON.stringify(brandTheme),
        JSON.stringify(cards),
        isPublic,
        allowEmbed,
        JSON.stringify(allowedEmbedDomains),
      ]
    );
    const row = res.rows[0];
    if (row) {
      return { ok: true, story: rowToStoryRecord(row) };
    }
  }

  throw new Error('Failed to allocate unique story id.');
}

export async function updateStory(
  rawId: string,
  ownerUserId: string,
  patch: {
    title?: unknown;
    sourceUrl?: unknown;
    language?: unknown;
    theme?: unknown;
    ctaConfig?: unknown;
    brandTheme?: unknown;
    cards?: unknown;
    isPublic?: unknown;
    allowEmbed?: unknown;
    allowedEmbedDomains?: unknown;
  }
): Promise<
  | { ok: true; story: StoryRecord }
  | { ok: false; error: 'not_found' | 'forbidden' | 'invalid_title' | 'invalid_cards' }
  | { ok: false; error: 'pro_feature_required'; feature: ProFeatureKey }
> {
  const id = String(rawId || '').trim();
  if (!isValidStoryId(id)) return { ok: false, error: 'not_found' };

  const language: StoryLanguage = patch.language === 'en' ? 'en' : 'tr';
  const title = sanitizeDisplayText(patch.title, 140);
  if (!title || title.length < 2) {
    return { ok: false, error: 'invalid_title' };
  }
  const cards = sanitizeStoryCards(patch.cards, language);
  if (cards.length === 0) {
    return { ok: false, error: 'invalid_cards' };
  }
  const sourceUrl = sanitizeStoryHttpUrl(patch.sourceUrl);
  const theme = sanitizeStoryTheme(patch.theme);
  const hasCtaPatch = patch.ctaConfig !== undefined;
  const hasBrandPatch = patch.brandTheme !== undefined;
  const hasIsPublicPatch = typeof patch.isPublic === 'boolean';
  const hasAllowEmbedPatch = typeof patch.allowEmbed === 'boolean';
  const hasAllowedDomainsPatch = patch.allowedEmbedDomains !== undefined;

  if (!hasDatabaseUrl()) {
    const map = getMemoryStoriesMap();
    const existing = map.get(id);
    if (!existing) return { ok: false, error: 'not_found' };
    if (existing.ownerUserId !== ownerUserId) return { ok: false, error: 'forbidden' };

    const nextCtaConfig = hasCtaPatch
      ? sanitizeStoryCtaConfig(patch.ctaConfig)
      : existing.ctaConfig ?? {};
    const nextBrandTheme = hasBrandPatch
      ? sanitizeStoryBrandTheme(patch.brandTheme)
      : existing.brandTheme ?? {};
    const nextAllowedDomains = hasAllowedDomainsPatch
      ? sanitizeAllowedEmbedDomains(patch.allowedEmbedDomains)
      : existing.allowedEmbedDomains ?? [];

    const plan = await getUserPlanById(ownerUserId);
    if (plan !== 'pro') {
      const gatedFeature = detectProFeatureUsage({
        ctaConfig: nextCtaConfig,
        brandTheme: nextBrandTheme,
        allowedEmbedDomains: nextAllowedDomains,
      });
      if (gatedFeature) {
        return { ok: false, error: 'pro_feature_required', feature: gatedFeature };
      }
    }

    const updated: StoryRecord = {
      ...existing,
      title,
      sourceUrl,
      language,
      theme,
      ctaConfig: nextCtaConfig,
      brandTheme: nextBrandTheme,
      cards,
      isPublic: hasIsPublicPatch ? Boolean(patch.isPublic) : existing.isPublic !== false,
      allowEmbed: hasAllowEmbedPatch ? Boolean(patch.allowEmbed) : existing.allowEmbed !== false,
      allowedEmbedDomains: nextAllowedDomains,
      updatedAt: new Date().toISOString(),
    };
    map.set(id, updated);
    return { ok: true, story: updated };
  }

  await ensureSchema();
  const pool = getPool();
  const existingRes = await pool.query<{
    owner_user_id: string | null;
    cta_config: unknown;
    brand_theme: unknown;
    is_public: boolean | null;
    allow_embed: boolean | null;
    allowed_embed_domains: unknown;
  }>(
    `SELECT owner_user_id, cta_config, brand_theme, is_public, allow_embed, allowed_embed_domains
     FROM stories WHERE id = $1 LIMIT 1`,
    [id]
  );
  if (existingRes.rowCount === 0) {
    return { ok: false, error: 'not_found' };
  }
  if (existingRes.rows[0]?.owner_user_id !== ownerUserId) {
    return { ok: false, error: 'forbidden' };
  }

  const nextCtaConfig = hasCtaPatch
    ? sanitizeStoryCtaConfig(patch.ctaConfig)
    : sanitizeStoryCtaConfig(existingRes.rows[0].cta_config);
  const nextBrandTheme = hasBrandPatch
    ? sanitizeStoryBrandTheme(patch.brandTheme)
    : sanitizeStoryBrandTheme(existingRes.rows[0].brand_theme);
  const nextIsPublic = hasIsPublicPatch
    ? Boolean(patch.isPublic)
    : existingRes.rows[0].is_public !== false;
  const nextAllowEmbed = hasAllowEmbedPatch
    ? Boolean(patch.allowEmbed)
    : existingRes.rows[0].allow_embed !== false;
  const nextAllowedDomains = hasAllowedDomainsPatch
    ? sanitizeAllowedEmbedDomains(patch.allowedEmbedDomains)
    : sanitizeAllowedEmbedDomains(existingRes.rows[0].allowed_embed_domains);

  const plan = await getUserPlanById(ownerUserId);
  if (plan !== 'pro') {
    const gatedFeature = detectProFeatureUsage({
      ctaConfig: nextCtaConfig,
      brandTheme: nextBrandTheme,
      allowedEmbedDomains: nextAllowedDomains,
    });
    if (gatedFeature) {
      return { ok: false, error: 'pro_feature_required', feature: gatedFeature };
    }
  }

  const res = await pool.query<StoryDbRow>(
    `UPDATE stories
     SET title = $2,
         source_url = $3,
         language = $4,
         theme = $5::jsonb,
         cta_config = $11::jsonb,
         brand_theme = $12::jsonb,
         cards = $6::jsonb,
         is_public = $8,
         allow_embed = $9,
         allowed_embed_domains = $10::jsonb,
         updated_at = NOW()
     WHERE id = $1 AND owner_user_id = $7
     RETURNING id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
               is_public, allow_embed, allowed_embed_domains,
               views_count, completions_count, created_at, updated_at`,
    [
      id,
      title,
      sourceUrl,
      language,
      JSON.stringify(theme),
      JSON.stringify(cards),
      ownerUserId,
      nextIsPublic,
      nextAllowEmbed,
      JSON.stringify(nextAllowedDomains),
      JSON.stringify(nextCtaConfig),
      JSON.stringify(nextBrandTheme),
    ]
  );
  const row = res.rows[0];
  if (!row) return { ok: false, error: 'forbidden' };
  return { ok: true, story: rowToStoryRecord(row) };
}

export async function deleteStory(
  rawId: string,
  ownerUserId: string
): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'forbidden' }> {
  const id = String(rawId || '').trim();
  if (!isValidStoryId(id)) return { ok: false, error: 'not_found' };

  if (!hasDatabaseUrl()) {
    const map = getMemoryStoriesMap();
    const existing = map.get(id);
    if (!existing) return { ok: false, error: 'not_found' };
    if (existing.ownerUserId !== ownerUserId) return { ok: false, error: 'forbidden' };
    map.delete(id);
    getMemoryStorySubscribersMap().delete(id);
    return { ok: true };
  }

  await ensureSchema();
  const pool = getPool();
  const existingRes = await pool.query<{ owner_user_id: string | null }>(
    `SELECT owner_user_id FROM stories WHERE id = $1 LIMIT 1`,
    [id]
  );
  if (existingRes.rowCount === 0) {
    return { ok: false, error: 'not_found' };
  }
  if (existingRes.rows[0]?.owner_user_id !== ownerUserId) {
    return { ok: false, error: 'forbidden' };
  }

  await pool.query(`DELETE FROM stories WHERE id = $1 AND owner_user_id = $2`, [id, ownerUserId]);
  return { ok: true };
}

export async function getStoryById(
  rawId: string,
  options?: { incrementViews?: boolean; publicOnly?: boolean }
): Promise<StoryRecord | null> {
  const id = String(rawId || '').trim();
  if (!isValidStoryId(id)) return null;

  if (!hasDatabaseUrl()) {
    const map = getMemoryStoriesMap();
    const existing = map.get(id);
    if (!existing) return null;
    if (options?.publicOnly && existing.isPublic === false) return null;
    if (options?.incrementViews) {
      existing.viewsCount += 1;
    }
    return { ...existing };
  }

  await ensureSchema();
  const pool = getPool();
  const publicClause = options?.publicOnly ? ' AND is_public = TRUE' : '';
  const queryText = options?.incrementViews
    ? `UPDATE stories
       SET views_count = views_count + 1
       WHERE id = $1${publicClause}
       RETURNING id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
                 is_public, allow_embed, allowed_embed_domains,
                 views_count, completions_count, created_at, updated_at`
    : `SELECT id, owner_user_id, title, source_url, language, theme, cta_config, brand_theme, cards,
              is_public, allow_embed, allowed_embed_domains,
              views_count, completions_count, created_at, updated_at
       FROM stories
       WHERE id = $1${publicClause}
       LIMIT 1`;

  const res = await pool.query<StoryDbRow>(queryText, [id]);
  const row = res.rows[0];
  return row ? rowToStoryRecord(row) : null;
}

export async function getStoryEmbedPolicy(rawId: string): Promise<{
  isPublic: boolean;
  allowEmbed: boolean;
  allowedEmbedDomains: string[];
} | null> {
  const id = String(rawId || '').trim();
  if (!isValidStoryId(id)) return null;

  if (!hasDatabaseUrl()) {
    const existing = getMemoryStoriesMap().get(id);
    if (!existing) return null;
    return {
      isPublic: existing.isPublic !== false,
      allowEmbed: existing.allowEmbed !== false,
      allowedEmbedDomains: sanitizeAllowedEmbedDomains(existing.allowedEmbedDomains),
    };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{
    is_public: boolean | null;
    allow_embed: boolean | null;
    allowed_embed_domains: unknown;
  }>(
    `SELECT is_public, allow_embed, allowed_embed_domains FROM stories WHERE id = $1 LIMIT 1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    isPublic: row.is_public !== false,
    allowEmbed: row.allow_embed !== false,
    allowedEmbedDomains: sanitizeAllowedEmbedDomains(row.allowed_embed_domains),
  };
}

export function buildEmbedContentSecurityPolicy(
  policy: {
    isPublic: boolean;
    allowEmbed: boolean;
    allowedEmbedDomains: string[];
  } | null
): string {
  const allowedDomains = policy ? sanitizeAllowedEmbedDomains(policy.allowedEmbedDomains) : [];
  let frameAncestors = "frame-ancestors 'self'";
  if (policy && policy.isPublic && policy.allowEmbed) {
    frameAncestors =
      allowedDomains.length > 0
        ? `frame-ancestors 'self' ${allowedDomains.map((d) => `https://${d}`).join(' ')}`
        : 'frame-ancestors *';
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    frameAncestors,
    "form-action 'self'",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV !== 'production' ? " 'unsafe-eval'" : ''} https://static.cloudflareinsights.com https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms https://scripts.clarity.ms`,
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: data: https:",
    "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.googletagmanager.com https://*.clarity.ms https://c.bing.com",
    ...(process.env.NODE_ENV === 'production' ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export async function incrementStoryCompletions(rawId: string): Promise<boolean> {
  const id = String(rawId || '').trim();
  if (!isValidStoryId(id)) return false;

  if (!hasDatabaseUrl()) {
    const existing = getMemoryStoriesMap().get(id);
    if (!existing || existing.isPublic === false) return false;
    existing.completionsCount += 1;
    return true;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query(
    `UPDATE stories
     SET completions_count = completions_count + 1
     WHERE id = $1 AND is_public = TRUE`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

const VALID_STORY_EVENT_TYPES = new Set<StoryEventType>([
  'slide_view',
  'guess_answer',
  'cta_click',
  'newsletter_signup',
  'story_complete',
]);

export function sanitizeStoryEventType(raw: unknown): StoryEventType | null {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_STORY_EVENT_TYPES.has(clean as StoryEventType)
    ? (clean as StoryEventType)
    : null;
}

export async function recordStoryEvent(input: {
  storyId: string;
  deviceId?: string | null;
  slideIndex?: number;
  eventType: StoryEventType;
  meta?: Record<string, unknown>;
}): Promise<{ ok: boolean }> {
  const id = String(input.storyId || '').trim();
  if (!isValidStoryId(id)) return { ok: false };

  const slideIndex = Number.isFinite(Number(input.slideIndex))
    ? Math.max(0, Math.min(20, Math.floor(Number(input.slideIndex))))
    : 0;
  const deviceId =
    typeof input.deviceId === 'string' && input.deviceId.trim()
      ? input.deviceId.trim().slice(0, 128)
      : null;
  const safeMeta =
    input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta)
      ? input.meta
      : {};

  if (!hasDatabaseUrl()) {
    const existing = getMemoryStoriesMap().get(id);
    if (!existing || existing.isPublic === false) return { ok: false };
    if (input.eventType === 'story_complete') {
      existing.completionsCount += 1;
    }
    const list = getMemoryStoryEventsList();
    list.push({
      storyId: id,
      deviceId,
      slideIndex,
      eventType: input.eventType,
      meta: safeMeta,
      createdAt: new Date().toISOString(),
    });
    if (list.length > 5000) {
      list.splice(0, list.length - 5000);
    }
    return { ok: true };
  }

  await ensureSchema();
  const pool = getPool();
  const existsRes = await pool.query<{ id: string }>(
    `SELECT id FROM stories WHERE id = $1 AND is_public = TRUE LIMIT 1`,
    [id]
  );
  if ((existsRes.rowCount ?? 0) === 0) {
    return { ok: false };
  }

  await pool.query(
    `INSERT INTO story_events (story_id, device_id, slide_index, event_type, meta)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [id, deviceId, slideIndex, input.eventType, JSON.stringify(safeMeta)]
  );

  if (input.eventType === 'story_complete') {
    await pool.query(
      `UPDATE stories SET completions_count = completions_count + 1 WHERE id = $1`,
      [id]
    );
  }

  return { ok: true };
}

function buildEmptyAnalytics(cardCount: number): StoryAnalyticsSummary {
  const count = Math.max(1, Math.min(12, cardCount));
  return {
    totalSlideViews: 0,
    guessAttempts: 0,
    guessParticipationRate: 0,
    ctaClicks: 0,
    ctaClickRate: 0,
    newsletterSignups: 0,
    subscribersCount: 0,
    slideDropoff: Array.from({ length: count }, (_, idx) => ({
      slideIndex: idx,
      views: 0,
      guesses: 0,
    })),
  };
}

export async function getStoryAnalyticsMap(
  stories: StoryRecord[]
): Promise<Record<string, StoryAnalyticsSummary>> {
  const out: Record<string, StoryAnalyticsSummary> = {};
  if (stories.length === 0) return out;

  const cardCountById = new Map<string, number>();
  const viewsById = new Map<string, number>();
  const storyIds: string[] = [];

  for (const story of stories) {
    storyIds.push(story.id);
    cardCountById.set(story.id, Math.max(1, story.cards.length));
    viewsById.set(story.id, Math.max(0, story.viewsCount));
    out[story.id] = buildEmptyAnalytics(story.cards.length);
  }

  type AggRow = {
    story_id: string;
    event_type: string;
    slide_index: number;
    total: number;
  };

  let rows: AggRow[];
  const subscriberCountById = new Map<string, number>();

  if (!hasDatabaseUrl()) {
    const idSet = new Set(storyIds);
    const counts = new Map<string, number>();
    for (const ev of getMemoryStoryEventsList()) {
      if (!idSet.has(ev.storyId)) continue;
      const key = `${ev.storyId}::${ev.eventType}::${ev.slideIndex}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    rows = Array.from(counts.entries()).map(([key, total]) => {
      const [story_id, event_type, slideStr] = key.split('::');
      return { story_id, event_type, slide_index: Number(slideStr) || 0, total };
    });
    const subMap = getMemoryStorySubscribersMap();
    for (const id of storyIds) {
      subscriberCountById.set(id, subMap.get(id)?.length ?? 0);
    }
  } else {
    try {
      await ensureSchema();
      const pool = getPool();
      const [eventsRes, subsRes] = await Promise.all([
        pool.query<AggRow>(
          `SELECT story_id, event_type, COALESCE(slide_index, 0) AS slide_index, COUNT(*)::INT AS total
           FROM story_events
           WHERE story_id = ANY($1::text[])
           GROUP BY story_id, event_type, COALESCE(slide_index, 0)`,
          [storyIds]
        ),
        pool.query<{ story_id: string; total: number }>(
          `SELECT story_id, COUNT(*)::INT AS total
           FROM story_subscribers
           WHERE story_id = ANY($1::text[])
           GROUP BY story_id`,
          [storyIds]
        ),
      ]);
      rows = eventsRes.rows;
      for (const row of subsRes.rows) {
        subscriberCountById.set(row.story_id, Math.max(0, Number(row.total) || 0));
      }
    } catch {
      return out;
    }
  }

  for (const row of rows) {
    const summary = out[row.story_id];
    if (!summary) continue;
    const count = Math.max(0, Number(row.total) || 0);
    const slideIdx = Math.max(0, Number(row.slide_index) || 0);

    if (row.event_type === 'slide_view') {
      summary.totalSlideViews += count;
      if (slideIdx < summary.slideDropoff.length) {
        summary.slideDropoff[slideIdx].views += count;
      }
    } else if (row.event_type === 'guess_answer') {
      summary.guessAttempts += count;
      if (slideIdx < summary.slideDropoff.length) {
        summary.slideDropoff[slideIdx].guesses += count;
      }
    } else if (row.event_type === 'cta_click') {
      summary.ctaClicks += count;
    } else if (row.event_type === 'newsletter_signup') {
      summary.newsletterSignups += count;
      summary.ctaClicks += count;
    }
  }

  for (const id of storyIds) {
    const summary = out[id];
    summary.subscribersCount = subscriberCountById.get(id) ?? 0;
    const deckViews = Math.max(viewsById.get(id) ?? 0, summary.slideDropoff[0]?.views ?? 0, 1);
    summary.guessParticipationRate = Math.min(
      100,
      Math.round((summary.guessAttempts / Math.max(1, deckViews * Math.max(1, (cardCountById.get(id) ?? 1)))) * 100)
    );
    summary.ctaClickRate = Math.min(
      100,
      Math.round((summary.ctaClicks / deckViews) * 100)
    );
  }

  return out;
}

interface StorySubscriberDbRow {
  id: string | number;
  story_id: string;
  email: string;
  source_slide_index: number | null;
  subscribed_at: Date | string | null;
}

function rowToStorySubscriberRecord(row: StorySubscriberDbRow): StorySubscriberRecord {
  return {
    id: String(row.id),
    storyId: row.story_id,
    email: row.email,
    sourceSlideIndex: Math.max(0, Number(row.source_slide_index) || 0),
    subscribedAt:
      row.subscribed_at instanceof Date
        ? row.subscribed_at.toISOString()
        : String(row.subscribed_at || new Date().toISOString()),
  };
}

export async function addStorySubscriber(input: {
  storyId: string;
  email: unknown;
  slideIndex?: number;
}): Promise<
  | { ok: true; created: boolean; subscriber: StorySubscriberRecord }
  | { ok: false; error: 'invalid_id' | 'invalid_email' | 'not_found' }
> {
  const storyId = String(input.storyId || '').trim();
  if (!isValidStoryId(storyId)) {
    return { ok: false, error: 'invalid_id' };
  }

  const email = normalizeSubscriberEmail(input.email);
  if (!email) {
    return { ok: false, error: 'invalid_email' };
  }

  const slideIndex = Number.isFinite(Number(input.slideIndex))
    ? Math.max(0, Math.min(20, Math.floor(Number(input.slideIndex))))
    : 0;
  const subscriberDomain = email.split('@')[1] || '';

  if (!hasDatabaseUrl()) {
    const story = getMemoryStoriesMap().get(storyId);
    if (!story || story.isPublic === false) {
      return { ok: false, error: 'not_found' };
    }
    const subMap = getMemoryStorySubscribersMap();
    const list = subMap.get(storyId) ?? [];
    const existing = list.find((s) => s.email === email);
    if (existing) {
      return { ok: true, created: false, subscriber: { ...existing } };
    }
    const record: StorySubscriberRecord = {
      id: nextMemorySubscriberId(),
      storyId,
      email,
      sourceSlideIndex: slideIndex,
      subscribedAt: new Date().toISOString(),
    };
    list.unshift(record);
    subMap.set(storyId, list);
    await recordStoryEvent({
      storyId,
      slideIndex,
      eventType: 'newsletter_signup',
      meta: { subscriberDomain, subscribed: true },
    });
    return { ok: true, created: true, subscriber: { ...record } };
  }

  await ensureSchema();
  const pool = getPool();
  const existsRes = await pool.query<{ id: string }>(
    `SELECT id FROM stories WHERE id = $1 AND is_public = TRUE LIMIT 1`,
    [storyId]
  );
  if ((existsRes.rowCount ?? 0) === 0) {
    return { ok: false, error: 'not_found' };
  }

  const insertRes = await pool.query<StorySubscriberDbRow>(
    `INSERT INTO story_subscribers (story_id, email, source_slide_index)
     VALUES ($1, $2, $3)
     ON CONFLICT (story_id, email) DO NOTHING
     RETURNING id, story_id, email, source_slide_index, subscribed_at`,
    [storyId, email, slideIndex]
  );

  if (insertRes.rows[0]) {
    const subscriber = rowToStorySubscriberRecord(insertRes.rows[0]);
    await recordStoryEvent({
      storyId,
      slideIndex,
      eventType: 'newsletter_signup',
      meta: { subscriberDomain, subscribed: true },
    }).catch((err) => {
      console.error('[addStorySubscriber] Failed to record newsletter_signup event:', err);
    });
    return { ok: true, created: true, subscriber };
  }

  const existingRes = await pool.query<StorySubscriberDbRow>(
    `SELECT id, story_id, email, source_slide_index, subscribed_at
     FROM story_subscribers
     WHERE story_id = $1 AND email = $2
     LIMIT 1`,
    [storyId, email]
  );
  const existingRow = existingRes.rows[0];
  if (existingRow) {
    return { ok: true, created: false, subscriber: rowToStorySubscriberRecord(existingRow) };
  }

  return {
    ok: true,
    created: false,
    subscriber: {
      id: '0',
      storyId,
      email,
      sourceSlideIndex: slideIndex,
      subscribedAt: new Date().toISOString(),
    },
  };
}

export async function listStorySubscribers(input: {
  storyId: string;
  ownerUserId: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<
  | {
      ok: true;
      storyTitle: string;
      total: number;
      totalUnfiltered: number;
      subscribers: StorySubscriberRecord[];
    }
  | { ok: false; error: 'invalid_id' | 'not_found' | 'forbidden' }
> {
  const storyId = String(input.storyId || '').trim();
  if (!isValidStoryId(storyId)) {
    return { ok: false, error: 'invalid_id' };
  }

  const ownerUserId = String(input.ownerUserId || '').trim();
  const search = typeof input.search === 'string' ? input.search.trim().toLowerCase().slice(0, 120) : '';
  const limit = Number.isFinite(Number(input.limit))
    ? Math.max(1, Math.min(10000, Math.floor(Number(input.limit))))
    : 50;
  const offset = Number.isFinite(Number(input.offset))
    ? Math.max(0, Math.floor(Number(input.offset)))
    : 0;

  if (!hasDatabaseUrl()) {
    const story = getMemoryStoriesMap().get(storyId);
    if (!story) return { ok: false, error: 'not_found' };
    if (story.ownerUserId !== ownerUserId) return { ok: false, error: 'forbidden' };

    const all = [...(getMemoryStorySubscribersMap().get(storyId) ?? [])].sort((a, b) => {
      const diff = Date.parse(b.subscribedAt) - Date.parse(a.subscribedAt);
      if (diff !== 0) return diff;
      return Number(b.id) - Number(a.id);
    });
    const filtered = search ? all.filter((s) => s.email.toLowerCase().includes(search)) : all;
    const sliced = filtered.slice(offset, offset + limit).map((s) => ({ ...s }));
    return {
      ok: true,
      storyTitle: story.title,
      total: filtered.length,
      totalUnfiltered: all.length,
      subscribers: sliced,
    };
  }

  await ensureSchema();
  const pool = getPool();
  const storyRes = await pool.query<{ owner_user_id: string | null; title: string }>(
    `SELECT owner_user_id, title FROM stories WHERE id = $1 LIMIT 1`,
    [storyId]
  );
  if ((storyRes.rowCount ?? 0) === 0) {
    return { ok: false, error: 'not_found' };
  }
  const storyRow = storyRes.rows[0];
  if (storyRow.owner_user_id !== ownerUserId) {
    return { ok: false, error: 'forbidden' };
  }

  const escapedSearch = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : '';

  const [unfilteredCountRes, filteredCountRes, rowsRes] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::INT AS total FROM story_subscribers WHERE story_id = $1`,
      [storyId]
    ),
    search
      ? pool.query<{ total: number }>(
          `SELECT COUNT(*)::INT AS total
           FROM story_subscribers
           WHERE story_id = $1 AND email ILIKE $2 ESCAPE '\\'`,
          [storyId, escapedSearch]
        )
      : Promise.resolve(null),
    search
      ? pool.query<StorySubscriberDbRow>(
          `SELECT id, story_id, email, source_slide_index, subscribed_at
           FROM story_subscribers
           WHERE story_id = $1 AND email ILIKE $2 ESCAPE '\\'
           ORDER BY subscribed_at DESC, id DESC
           LIMIT $3 OFFSET $4`,
          [storyId, escapedSearch, limit, offset]
        )
      : pool.query<StorySubscriberDbRow>(
          `SELECT id, story_id, email, source_slide_index, subscribed_at
           FROM story_subscribers
           WHERE story_id = $1
           ORDER BY subscribed_at DESC, id DESC
           LIMIT $2 OFFSET $3`,
          [storyId, limit, offset]
        ),
  ]);

  const totalUnfiltered = Math.max(0, Number(unfilteredCountRes.rows[0]?.total) || 0);
  const total = filteredCountRes
    ? Math.max(0, Number(filteredCountRes.rows[0]?.total) || 0)
    : totalUnfiltered;

  return {
    ok: true,
    storyTitle: sanitizeDisplayText(storyRow.title, 140, 'Scrolly Story'),
    total,
    totalUnfiltered,
    subscribers: rowsRes.rows.map(rowToStorySubscriberRecord),
  };
}

export async function deleteStorySubscriber(input: {
  storyId: string;
  ownerUserId: string;
  subscriberId?: string | null;
  email?: string | null;
}): Promise<
  | { ok: true; deleted: boolean; total: number }
  | { ok: false; error: 'invalid_id' | 'invalid_target' | 'not_found' | 'forbidden' }
> {
  const storyId = String(input.storyId || '').trim();
  if (!isValidStoryId(storyId)) {
    return { ok: false, error: 'invalid_id' };
  }

  const ownerUserId = String(input.ownerUserId || '').trim();
  const rawSubId = typeof input.subscriberId === 'string' ? input.subscriberId.trim() : '';
  const subscriberId = /^\d{1,20}$/.test(rawSubId) ? rawSubId : null;
  const email = input.email ? normalizeSubscriberEmail(input.email) : null;

  if (!subscriberId && !email) {
    return { ok: false, error: 'invalid_target' };
  }

  if (!hasDatabaseUrl()) {
    const story = getMemoryStoriesMap().get(storyId);
    if (!story) return { ok: false, error: 'not_found' };
    if (story.ownerUserId !== ownerUserId) return { ok: false, error: 'forbidden' };

    const subMap = getMemoryStorySubscribersMap();
    const list = subMap.get(storyId) ?? [];
    const before = list.length;
    const next = list.filter((s) => {
      if (subscriberId && s.id === subscriberId) return false;
      if (email && s.email === email) return false;
      return true;
    });
    subMap.set(storyId, next);
    return { ok: true, deleted: next.length < before, total: next.length };
  }

  await ensureSchema();
  const pool = getPool();
  const storyRes = await pool.query<{ owner_user_id: string | null }>(
    `SELECT owner_user_id FROM stories WHERE id = $1 LIMIT 1`,
    [storyId]
  );
  if ((storyRes.rowCount ?? 0) === 0) {
    return { ok: false, error: 'not_found' };
  }
  if (storyRes.rows[0]?.owner_user_id !== ownerUserId) {
    return { ok: false, error: 'forbidden' };
  }

  const deleteRes = subscriberId
    ? await pool.query(
        `DELETE FROM story_subscribers WHERE story_id = $1 AND id = $2::bigint`,
        [storyId, subscriberId]
      )
    : await pool.query(
        `DELETE FROM story_subscribers WHERE story_id = $1 AND email = $2`,
        [storyId, email]
      );

  const countRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::INT AS total FROM story_subscribers WHERE story_id = $1`,
    [storyId]
  );

  return {
    ok: true,
    deleted: (deleteRes.rowCount ?? 0) > 0,
    total: Math.max(0, Number(countRes.rows[0]?.total) || 0),
  };
}
