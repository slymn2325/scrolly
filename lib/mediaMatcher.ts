import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import type { CategoryId, MediaAlternative } from '@/types/fact';

export type MediaProviderName = 'giphy' | 'pexels' | 'pixabay' | 'nasa';
export type VisualIntentLayer = 'emotion' | 'action' | 'cinematic';

export interface VisualIntentQueries {
  emotionQuery: string;
  actionQuery: string;
  cinematicQuery: string;
}

export interface MediaCandidate {
  id: string;
  provider: MediaProviderName;
  type: 'video' | 'gif' | 'image';
  url: string;
  mp4Url?: string;
  posterUrl?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  credit?: string;
  layer: VisualIntentLayer;
  queryUsed: string;
  score: number;
}

export interface ProviderStateEntry {
  windowStartIso: string;
  requestsInWindow: number;
  cooldownUntilIso: string | null;
  lastRequestAtMs: number;
  lastStatus: number | null;
  lastError: string | null;
}

export type ProviderStateMap = Partial<Record<MediaProviderName, ProviderStateEntry>>;

export interface ProviderDiagnostic {
  attempted: boolean;
  skippedReason?: string;
  status?: number | null;
  cooldownUntil?: string | null;
  hourlyUsed?: number;
  hourlyLimit?: number;
  error?: string | null;
}

export interface MediaMatchInput {
  query?: string | null;
  visualQuery?: string | null;
  gifQuery?: string | null;
  emotionQuery?: string | null;
  actionQuery?: string | null;
  cinematicQuery?: string | null;
  topic?: string | null;
  title?: string | null;
  summary?: string | null;
  word?: string | null;
  category?: CategoryId | string | null;
  excludeUrls?: string[];
  excludeIds?: string[];
  preferredProvider?: MediaProviderName;
  strategy?: 'prioritized' | 'parallel';
  maxAlternatives?: number;
  skipDbDedup?: boolean;
  throttleMs?: number;
}

export interface MediaMatchResult {
  primary: MediaCandidate | null;
  alternatives: MediaCandidate[];
  queries: VisualIntentQueries;
  providerDiagnostics: Record<MediaProviderName, ProviderDiagnostic>;
}

const PROVIDER_ORDER: readonly MediaProviderName[] = ['giphy', 'pexels', 'pixabay', 'nasa'];

const PROVIDER_HOURLY_LIMITS: Record<MediaProviderName, number> = {
  giphy: 90,
  pexels: 150,
  pixabay: 90,
  nasa: 200,
};

const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_THROTTLE_MS = 650; // 500–1000ms guard between calls to the same provider
const RATE_LIMIT_COOLDOWN_MS = 20 * 60 * 1000;
const AUTH_ERROR_COOLDOWN_MS = 45 * 60 * 1000;
const PROVIDER_FETCH_TIMEOUT_MS = 5000;

const BANNED_MEDIA_TITLE_PATTERN =
  /(?:^|[^a-z0-9])(meme|memes|reaction|reactions|funny|anime|text|quote|quotes|caption|captions|subtitles|typography|wordart|word\s*art|sticker|stickers|lol|wtf|mrw|mfw|gif\s*text|title\s*card|shrug|texting|watermark)(?:$|[^a-z0-9])/i;

const BANNED_QUERY_TOKENS = new Set([
  'meme',
  'memes',
  'reaction',
  'reactions',
  'funny',
  'anime',
  'text',
  'quote',
  'quotes',
  'caption',
  'captions',
  'lol',
  'wtf',
  'mrw',
  'mfw',
  'subtitles',
  'sticker',
  'stickers',
  'typography',
  'wordart',
]);

const QUERY_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'from',
  'by',
  'with',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'can',
  'could',
  'would',
  'should',
  'may',
  'might',
  'will',
  'than',
  'that',
  'this',
  'these',
  'those',
  'your',
  'our',
  'their',
  'its',
  'only',
  'more',
  'most',
  'nearly',
  'almost',
  'over',
  'under',
  'about',
  'around',
  'just',
  'into',
  'like',
  'not',
  'every',
  'each',
  'many',
  'much',
  'very',
  'even',
  'also',
  'between',
  'through',
  'during',
  'before',
  'after',
  'how',
  'why',
  'what',
  'when',
  'where',
  'which',
  'who',
  'fact',
  'facts',
  'study',
  'research',
]);

const CATEGORY_DEFAULT_LAYERS: Record<string, VisualIntentQueries> = {
  space: {
    emotionQuery: 'astronaut cosmic wonder',
    actionQuery: 'rocket launch orbit',
    cinematicQuery: 'deep space nebula',
  },
  nature: {
    emotionQuery: 'serene forest sunlight',
    actionQuery: 'ocean wave wildlife',
    cinematicQuery: 'aerial mountain canyon',
  },
  human_body: {
    emotionQuery: 'heartbeat calm breathing',
    actionQuery: 'neuron synapse impulse',
    cinematicQuery: 'human eye iris',
  },
  history: {
    emotionQuery: 'candlelight museum archive',
    actionQuery: 'archaeology excavation sand',
    cinematicQuery: 'ancient temple ruins',
  },
  science: {
    emotionQuery: 'eureka laboratory glow',
    actionQuery: 'chemical reaction flask',
    cinematicQuery: 'microscope crystal prism',
  },
  records: {
    emotionQuery: 'summit triumph athlete',
    actionQuery: 'lightning bolt storm',
    cinematicQuery: 'glacier peak timelapse',
  },
  statistics: {
    emotionQuery: 'busy city crowd',
    actionQuery: 'data flow network',
    cinematicQuery: 'earth night lights',
  },
  psychology: {
    emotionQuery: 'contemplative mind mirror',
    actionQuery: 'chess decision focus',
    cinematicQuery: 'abstract brain waves',
  },
  tech_ai: {
    emotionQuery: 'futuristic glowing circuit',
    actionQuery: 'robotic arm precision',
    cinematicQuery: 'server lights matrix',
  },
  economics: {
    emotionQuery: 'bustling market street',
    actionQuery: 'cargo ship port',
    cinematicQuery: 'financial skyline dusk',
  },
  art_design: {
    emotionQuery: 'vibrant paint brush',
    actionQuery: 'pottery wheel hands',
    cinematicQuery: 'spiral architecture light',
  },
  philosophy: {
    emotionQuery: 'quiet library reading',
    actionQuery: 'hourglass sand falling',
    cinematicQuery: 'classical marble sculpture',
  },
  food_science: {
    emotionQuery: 'warm steam coffee',
    actionQuery: 'caramelizing pan flame',
    cinematicQuery: 'macro crystal sugar',
  },
  geography: {
    emotionQuery: 'misty fjord horizon',
    actionQuery: 'tectonic volcano lava',
    cinematicQuery: 'river delta aerial',
  },
  mythology: {
    emotionQuery: 'mystic temple mist',
    actionQuery: 'storm thunder sea',
    cinematicQuery: 'ancient marble columns',
  },
  etymology: {
    emotionQuery: 'ink calligraphy quill',
    actionQuery: 'turning book pages',
    cinematicQuery: 'ancient parchment scroll',
  },
  everyday_physics: {
    emotionQuery: 'rainbow prism sunlight',
    actionQuery: 'water droplet ripple',
    cinematicQuery: 'pendulum motion slow',
  },
};

declare global {
  var __scrollyMediaProviderState: ProviderStateMap | undefined;
}

function getMemoryProviderState(): ProviderStateMap {
  if (!globalThis.__scrollyMediaProviderState) {
    globalThis.__scrollyMediaProviderState = {};
  }
  return globalThis.__scrollyMediaProviderState;
}

function sleep(ms: number): Promise<void> {
  if (!ms || ms <= 0 || process.env.SCROLLY_NO_RETRY_DELAY === '1') {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function redactSecrets(text: string): string {
  return String(text || '').replace(
    /([?&](?:api_key|key|token|authorization)=)[^&\s]+/gi,
    '$1[REDACTED]'
  );
}

export function sanitizeVisualIntentQuery(raw?: string | null): string {
  if (!raw) return '';
  const tokens = String(raw)
    .toLowerCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && w.length <= 24 && !BANNED_QUERY_TOKENS.has(w));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (!seen.has(t)) {
      seen.add(t);
      unique.push(t);
      if (unique.length >= 4) break;
    }
  }
  return unique.join(' ');
}

function extractConcreteTokens(raw?: string | null): string[] {
  const sanitized = sanitizeVisualIntentQuery(raw);
  if (!sanitized) return [];
  return sanitized
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !QUERY_STOPWORDS.has(w) && !/^\d+$/.test(w));
}

export function buildVisualIntentQueries(input: MediaMatchInput): VisualIntentQueries {
  const catKey = String(input.category || '').trim().toLowerCase();
  const catDefaults = CATEGORY_DEFAULT_LAYERS[catKey] ?? CATEGORY_DEFAULT_LAYERS.science;

  const baseTokens = Array.from(
    new Set([
      ...extractConcreteTokens(input.query),
      ...extractConcreteTokens(input.visualQuery),
      ...extractConcreteTokens(input.gifQuery),
      ...extractConcreteTokens(input.topic),
      ...extractConcreteTokens(input.title),
      ...extractConcreteTokens(input.summary),
    ])
  );

  const wordToken = extractConcreteTokens(input.word)[0];
  const anchor = baseTokens.slice(0, 2).join(' ');

  const explicitEmotion = sanitizeVisualIntentQuery(input.emotionQuery);
  const explicitAction = sanitizeVisualIntentQuery(input.actionQuery);
  const explicitCinematic = sanitizeVisualIntentQuery(input.cinematicQuery);

  const emotionQuery =
    explicitEmotion ||
    (baseTokens.length >= 2
      ? `${baseTokens[0]} ${baseTokens[1]} mood`
      : wordToken
        ? `${wordToken} emotion scene`
        : catDefaults.emotionQuery);

  const actionQuery =
    explicitAction ||
    (anchor
      ? `${anchor} motion`
      : wordToken
        ? `${wordToken} action`
        : catDefaults.actionQuery);

  const cinematicQuery =
    explicitCinematic ||
    (baseTokens.length >= 2
      ? baseTokens.slice(0, 3).join(' ')
      : anchor
        ? `${anchor} nature`
        : catDefaults.cinematicQuery);

  return {
    emotionQuery: sanitizeVisualIntentQuery(emotionQuery) || catDefaults.emotionQuery,
    actionQuery: sanitizeVisualIntentQuery(actionQuery) || catDefaults.actionQuery,
    cinematicQuery: sanitizeVisualIntentQuery(cinematicQuery) || catDefaults.cinematicQuery,
  };
}

export function extractMediaIdentifier(url?: string | null): string | null {
  const clean = String(url || '').trim();
  if (!clean) return null;

  const giphyMatch = /giphy\.com\/media\/(?:v\d+\.[^/]+\/)?([a-zA-Z0-9_-]{6,32})\//i.exec(clean);
  if (giphyMatch?.[1]) return `giphy:${giphyMatch[1].toLowerCase()}`;

  const pexelsVideoMatch = /pexels\.com\/(?:video-files|videos)\/(\d+)/i.exec(clean);
  if (pexelsVideoMatch?.[1]) return `pexels:${pexelsVideoMatch[1]}`;

  const pexelsPhotoMatch = /pexels\.com\/photos\/(\d+)/i.exec(clean);
  if (pexelsPhotoMatch?.[1]) return `pexels:${pexelsPhotoMatch[1]}`;

  const pixabayMatch = /pixabay\.com\/(?:videos|get)\/[^/]*?(\d{4,12})/i.exec(clean);
  if (pixabayMatch?.[1]) return `pixabay:${pixabayMatch[1]}`;

  const nasaMatch = /images-assets\.nasa\.gov\/(?:image|video)\/([^/]+)\//i.exec(clean);
  if (nasaMatch?.[1]) return `nasa:${nasaMatch[1].toLowerCase()}`;

  return null;
}

export function computeAspectRatioLabel(width?: number, height?: number): string | undefined {
  if (!width || !height || width <= 0 || height <= 0) return undefined;
  const ratio = width / height;
  if (ratio <= 0.72) return '9:16';
  if (ratio <= 0.92) return '4:5';
  if (ratio <= 1.15) return '1:1';
  if (ratio <= 1.55) return '4:3';
  return '16:9';
}

function createFreshProviderEntry(nowMs = Date.now()): ProviderStateEntry {
  return {
    windowStartIso: new Date(nowMs).toISOString(),
    requestsInWindow: 0,
    cooldownUntilIso: null,
    lastRequestAtMs: 0,
    lastStatus: null,
    lastError: null,
  };
}

function normalizeProviderEntry(raw: unknown, nowMs = Date.now()): ProviderStateEntry {
  if (!raw || typeof raw !== 'object') return createFreshProviderEntry(nowMs);
  const obj = raw as Partial<ProviderStateEntry>;
  const windowStartMs = obj.windowStartIso ? Date.parse(obj.windowStartIso) : NaN;
  const windowExpired = !Number.isFinite(windowStartMs) || nowMs - windowStartMs >= HOUR_MS;
  const cooldownMs = obj.cooldownUntilIso ? Date.parse(obj.cooldownUntilIso) : NaN;
  const cooldownActive = Number.isFinite(cooldownMs) && cooldownMs > nowMs;

  return {
    windowStartIso: windowExpired
      ? new Date(nowMs).toISOString()
      : new Date(windowStartMs).toISOString(),
    requestsInWindow: windowExpired
      ? 0
      : Math.max(0, Math.floor(Number(obj.requestsInWindow ?? 0))),
    cooldownUntilIso: cooldownActive ? new Date(cooldownMs).toISOString() : null,
    lastRequestAtMs: Math.max(0, Number(obj.lastRequestAtMs ?? 0)),
    lastStatus: typeof obj.lastStatus === 'number' ? obj.lastStatus : null,
    lastError: typeof obj.lastError === 'string' ? obj.lastError : null,
  };
}

async function loadProviderStateMap(): Promise<ProviderStateMap> {
  const mem = getMemoryProviderState();
  const nowMs = Date.now();
  const merged: ProviderStateMap = {};

  for (const p of PROVIDER_ORDER) {
    merged[p] = normalizeProviderEntry(mem[p], nowMs);
  }

  if (!hasDatabaseUrl()) {
    return merged;
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{ provider_state: unknown }>(
      `SELECT provider_state FROM scheduler_state WHERE id = 1 LIMIT 1`
    );
    const dbRaw = res.rows[0]?.provider_state;
    if (dbRaw && typeof dbRaw === 'object' && !Array.isArray(dbRaw)) {
      const dbObj = dbRaw as Record<string, unknown>;
      for (const p of PROVIDER_ORDER) {
        if (dbObj[p]) {
          const dbEntry = normalizeProviderEntry(dbObj[p], nowMs);
          const memEntry = merged[p]!;
          merged[p] = {
            windowStartIso:
              Date.parse(dbEntry.windowStartIso) >= Date.parse(memEntry.windowStartIso)
                ? dbEntry.windowStartIso
                : memEntry.windowStartIso,
            requestsInWindow: Math.max(dbEntry.requestsInWindow, memEntry.requestsInWindow),
            cooldownUntilIso: dbEntry.cooldownUntilIso || memEntry.cooldownUntilIso,
            lastRequestAtMs: Math.max(dbEntry.lastRequestAtMs, memEntry.lastRequestAtMs),
            lastStatus: dbEntry.lastStatus ?? memEntry.lastStatus,
            lastError: dbEntry.lastError ?? memEntry.lastError,
          };
          mem[p] = merged[p];
        }
      }
    }
  } catch (err) {
    console.warn('[mediaMatcher] Failed reading scheduler_state.provider_state:', err);
  }

  return merged;
}

async function persistProviderStateEntry(
  provider: MediaProviderName,
  entry: ProviderStateEntry
): Promise<void> {
  getMemoryProviderState()[provider] = entry;
  if (!hasDatabaseUrl()) return;
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE scheduler_state
       SET provider_state = COALESCE(provider_state, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb),
           updated_at = NOW()
       WHERE id = 1`,
      [provider, JSON.stringify(entry)]
    );
  } catch (err) {
    console.warn(`[mediaMatcher] Failed persisting provider_state for ${provider}:`, err);
  }
}

async function persistProviderStateBatch(
  entries: Partial<Record<MediaProviderName, ProviderStateEntry>>
): Promise<void> {
  const providers = Object.keys(entries) as MediaProviderName[];
  if (providers.length === 0) return;

  const mem = getMemoryProviderState();
  for (const provider of providers) {
    const entry = entries[provider];
    if (entry) {
      mem[provider] = entry;
    }
  }

  if (!hasDatabaseUrl()) return;
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE scheduler_state
       SET provider_state = COALESCE(provider_state, '{}'::jsonb) || $1::jsonb,
           updated_at = NOW()
       WHERE id = 1`,
      [JSON.stringify(entries)]
    );
  } catch (err) {
    console.warn('[mediaMatcher] Failed batch persisting provider_state:', err);
  }
}

async function reserveProviderSlot(
  provider: MediaProviderName,
  stateMap: ProviderStateMap,
  throttleMs: number,
  dirtyProviders?: Set<MediaProviderName>
): Promise<{ ok: boolean; entry: ProviderStateEntry; skipReason?: string }> {
  const nowMs = Date.now();
  const limit = PROVIDER_HOURLY_LIMITS[provider];
  const entry = normalizeProviderEntry(stateMap[provider], nowMs);

  if (entry.cooldownUntilIso) {
    const cooldownMs = Date.parse(entry.cooldownUntilIso);
    if (Number.isFinite(cooldownMs) && cooldownMs > nowMs) {
      return { ok: false, entry, skipReason: 'cooldown_active' };
    }
    entry.cooldownUntilIso = null;
  }

  if (entry.requestsInWindow >= limit) {
    entry.cooldownUntilIso = new Date(Date.parse(entry.windowStartIso) + HOUR_MS).toISOString();
    stateMap[provider] = entry;
    await persistProviderStateEntry(provider, entry);
    dirtyProviders?.delete(provider);
    return { ok: false, entry, skipReason: 'hourly_limit_reached' };
  }

  const safeThrottle = Math.min(1000, Math.max(500, throttleMs));
  const elapsed = nowMs - entry.lastRequestAtMs;
  if (entry.lastRequestAtMs > 0 && elapsed >= 0 && elapsed < safeThrottle) {
    await sleep(safeThrottle - elapsed);
  }

  entry.requestsInWindow += 1;
  entry.lastRequestAtMs = Date.now();
  stateMap[provider] = entry;
  getMemoryProviderState()[provider] = entry;
  if (dirtyProviders) {
    dirtyProviders.add(provider);
  } else {
    await persistProviderStateEntry(provider, entry);
  }
  return { ok: true, entry };
}

async function recordProviderOutcome(
  provider: MediaProviderName,
  stateMap: ProviderStateMap,
  outcome: { status: number; rateLimited?: boolean; authError?: boolean; error?: string | null },
  dirtyProviders?: Set<MediaProviderName>
): Promise<void> {
  const nowMs = Date.now();
  const entry = normalizeProviderEntry(stateMap[provider], nowMs);
  entry.lastStatus = outcome.status;
  entry.lastError = outcome.error || null;

  let shouldFlushImmediately = false;
  if (outcome.rateLimited) {
    entry.cooldownUntilIso = new Date(nowMs + RATE_LIMIT_COOLDOWN_MS).toISOString();
    entry.requestsInWindow = PROVIDER_HOURLY_LIMITS[provider];
    shouldFlushImmediately = true;
  } else if (outcome.authError) {
    entry.cooldownUntilIso = new Date(nowMs + AUTH_ERROR_COOLDOWN_MS).toISOString();
    shouldFlushImmediately = true;
  }

  stateMap[provider] = entry;
  getMemoryProviderState()[provider] = entry;

  if (shouldFlushImmediately || !dirtyProviders) {
    await persistProviderStateEntry(provider, entry);
    dirtyProviders?.delete(provider);
  } else {
    dirtyProviders.add(provider);
  }
}

export async function loadRecentDbMediaSet(limit = 150): Promise<{
  urls: Set<string>;
  ids: Set<string>;
}> {
  const urls = new Set<string>();
  const ids = new Set<string>();
  if (!hasDatabaseUrl()) {
    return { urls, ids };
  }

  const recordUrl = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim();
    if (!clean.startsWith('https://')) return;
    urls.add(clean);
    const id = extractMediaIdentifier(clean);
    if (id) ids.add(id);
  };

  try {
    await ensureSchema();
    const pool = getPool();
    const [factsRes, vocabRes] = await Promise.all([
      pool.query<{
        gif_url: string | null;
        poster_url: string | null;
        media_alternatives: unknown;
      }>(
        `SELECT gif_url, poster_url, media_alternatives
         FROM facts
         WHERE gif_url IS NOT NULL AND TRIM(gif_url) <> ''
         ORDER BY created_at DESC, id DESC
         LIMIT $1`,
        [limit]
      ),
      pool.query<{
        gif_url: string | null;
        media_mp4_url: string | null;
        poster_url: string | null;
      }>(
        `SELECT gif_url, media_mp4_url, poster_url
         FROM vocabulary_cards
         WHERE (gif_url IS NOT NULL AND TRIM(gif_url) <> '')
            OR (media_mp4_url IS NOT NULL AND TRIM(media_mp4_url) <> '')
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit]
      ),
    ]);

    for (const row of factsRes.rows) {
      recordUrl(row.gif_url);
      recordUrl(row.poster_url);
    }
    for (const row of vocabRes.rows) {
      recordUrl(row.gif_url);
      recordUrl(row.media_mp4_url);
      recordUrl(row.poster_url);
    }
  } catch (err) {
    console.warn('[mediaMatcher] Failed loading recent DB media dedup set:', err);
  }

  return { urls, ids };
}

function scoreQueryMatch(text: string, query: string): number {
  const qTokens = extractConcreteTokens(query);
  if (qTokens.length === 0) return 1;
  const hay = text.toLowerCase();
  let score = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok)) score += 3;
    else if (tok.length >= 4 && hay.includes(tok.slice(0, 4))) score += 1;
  }
  return score;
}

interface ProviderSearchOutcome {
  candidates: MediaCandidate[];
  status: number;
  rateLimited: boolean;
  authError: boolean;
  error?: string;
}

async function searchGiphyCandidates(
  query: string,
  layer: VisualIntentLayer,
  apiKey: string
): Promise<ProviderSearchOutcome> {
  const params = new URLSearchParams({
    api_key: apiKey,
    q: query,
    limit: '12',
    offset: '0',
    rating: 'g',
    lang: 'en',
  });

  try {
    const res = await fetch(`https://api.giphy.com/v1/gifs/search?${params.toString()}`, {
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (res.status === 429) {
      return { candidates: [], status: 429, rateLimited: true, authError: false, error: 'rate_limited' };
    }
    if (res.status === 401 || res.status === 403) {
      return { candidates: [], status: res.status, rateLimited: false, authError: true, error: `http_${res.status}` };
    }
    if (!res.ok) {
      return { candidates: [], status: res.status, rateLimited: false, authError: false, error: `http_${res.status}` };
    }

    type GiphyRow = {
      id?: string;
      title?: string;
      slug?: string;
      url?: string;
      is_sticker?: number | boolean;
      tags?: string[];
      images?: {
        fixed_height?: { url?: string; mp4?: string; width?: string | number; height?: string | number };
        downsized_small?: { mp4?: string; width?: string | number; height?: string | number };
        original?: { url?: string; mp4?: string; width?: string | number; height?: string | number };
        fixed_height_still?: { url?: string };
        original_still?: { url?: string };
      };
    };

    const json = (await res.json()) as { data?: GiphyRow[] };
    const rows = Array.isArray(json.data) ? json.data : [];
    const candidates: MediaCandidate[] = [];

    for (const row of rows) {
      if (!row || row.is_sticker) continue;
      const metaCombined = [
        row.title || '',
        row.slug || '',
        row.url || '',
        ...(Array.isArray(row.tags) ? row.tags : []),
      ]
        .filter(Boolean)
        .join(' ');
      if (BANNED_MEDIA_TITLE_PATTERN.test(metaCombined)) continue;

      const fixedHeightW = Number(row.images?.fixed_height?.width || 0);
      const fixedHeightH = Number(row.images?.fixed_height?.height || 0);
      const downsizedW = Number(row.images?.downsized_small?.width || 0);
      const downsizedH = Number(row.images?.downsized_small?.height || 0);
      const originalW = Number(row.images?.original?.width || 0);
      const originalH = Number(row.images?.original?.height || 0);

      const maxWidth = Math.max(fixedHeightW, downsizedW, originalW);
      if (maxWidth > 0 && maxWidth < 480) continue;

      const mp4Candidate =
        row.images?.fixed_height?.mp4 ||
        row.images?.downsized_small?.mp4 ||
        row.images?.original?.mp4 ||
        '';
      const mp4Url = String(mp4Candidate).trim();
      if (!mp4Url.startsWith('https://') || /\/stickers?\//i.test(mp4Url)) continue;

      const posterCandidate =
        row.images?.fixed_height_still?.url || row.images?.original_still?.url || '';
      const posterUrl = String(posterCandidate).trim().startsWith('https://')
        ? String(posterCandidate).trim()
        : undefined;

      const chosenWidth = originalW || downsizedW || fixedHeightW || undefined;
      const chosenHeight = originalH || downsizedH || fixedHeightH || undefined;
      const relevanceScore = scoreQueryMatch(metaCombined, query);
      const layerWeight = layer === 'cinematic' ? 3 : layer === 'action' ? 2 : 1;

      candidates.push({
        id: row.id ? `giphy:${row.id.toLowerCase()}` : extractMediaIdentifier(mp4Url) || `giphy:${candidates.length}`,
        provider: 'giphy',
        type: 'video',
        url: mp4Url,
        mp4Url,
        ...(posterUrl ? { posterUrl } : {}),
        ...(chosenWidth ? { width: chosenWidth } : {}),
        ...(chosenHeight ? { height: chosenHeight } : {}),
        ...(computeAspectRatioLabel(chosenWidth, chosenHeight)
          ? { aspectRatio: computeAspectRatioLabel(chosenWidth, chosenHeight) }
          : {}),
        credit: 'GIPHY',
        layer,
        queryUsed: query,
        score: 20 + relevanceScore * 4 + layerWeight,
      });
    }

    return { candidates, status: 200, rateLimited: false, authError: false };
  } catch (err) {
    return {
      candidates: [],
      status: 0,
      rateLimited: false,
      authError: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function searchPexelsCandidates(
  query: string,
  layer: VisualIntentLayer,
  apiKey: string
): Promise<ProviderSearchOutcome> {
  const params = new URLSearchParams({
    query,
    per_page: '10',
    orientation: 'portrait',
    size: 'medium',
  });

  try {
    const res = await fetch(`https://api.pexels.com/videos/search?${params.toString()}`, {
      headers: { Authorization: apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
    });
    if (res.status === 429) {
      return { candidates: [], status: 429, rateLimited: true, authError: false, error: 'rate_limited' };
    }
    if (res.status === 401 || res.status === 403) {
      return { candidates: [], status: res.status, rateLimited: false, authError: true, error: `http_${res.status}` };
    }
    if (!res.ok) {
      return { candidates: [], status: res.status, rateLimited: false, authError: false, error: `http_${res.status}` };
    }

    type PexelsFile = {
      file_type?: string;
      quality?: string;
      width?: number;
      height?: number;
      link?: string;
    };
    type PexelsVideo = {
      id?: number;
      url?: string;
      duration?: number;
      width?: number;
      height?: number;
      image?: string;
      user?: { name?: string };
      video_files?: PexelsFile[];
      video_pictures?: Array<{ picture?: string }>;
    };

    const json = (await res.json()) as { videos?: PexelsVideo[] };
    const videos = Array.isArray(json.videos) ? json.videos : [];
    const candidates: MediaCandidate[] = [];

    for (const video of videos) {
      const files = Array.isArray(video.video_files) ? video.video_files : [];
      const mp4Files = files.filter((f) => {
        const link = String(f.link || '').trim();
        return (
          link.startsWith('https://') &&
          (f.file_type === 'video/mp4' || /\.mp4(\?|$)/i.test(link))
        );
      });
      if (mp4Files.length === 0) continue;

      // Prefer low-footprint HD portrait MP4 (480px <= width <= 1080px)
      const rankedFiles = [...mp4Files].sort((a, b) => {
        const aW = Number(a.width || 0);
        const aH = Number(a.height || 0);
        const bW = Number(b.width || 0);
        const bH = Number(b.height || 0);
        const aPortrait = aH >= aW ? 1 : 0;
        const bPortrait = bH >= bW ? 1 : 0;
        if (aPortrait !== bPortrait) return bPortrait - aPortrait;
        const aIdeal = aW >= 480 && aW <= 1080 ? 1 : 0;
        const bIdeal = bW >= 480 && bW <= 1080 ? 1 : 0;
        if (aIdeal !== bIdeal) return bIdeal - aIdeal;
        return Math.abs(720 - aW) - Math.abs(720 - bW);
      });

      const chosen = rankedFiles[0];
      const mp4Url = String(chosen.link || '').trim();
      const width = Number(chosen.width || video.width || 0) || undefined;
      const height = Number(chosen.height || video.height || 0) || undefined;
      if (width && height && Math.max(width, height) < 480) continue;

      const posterRaw = video.image || video.video_pictures?.[0]?.picture || '';
      const posterUrl = String(posterRaw).trim().startsWith('https://')
        ? String(posterRaw).trim()
        : undefined;
      const isPortrait = Boolean(width && height && height >= width);
      const shortBonus = Number(video.duration || 99) <= 20 ? 3 : 0;
      const relevanceScore = scoreQueryMatch(String(video.url || ''), query);

      candidates.push({
        id: video.id ? `pexels:${video.id}` : extractMediaIdentifier(mp4Url) || `pexels:${candidates.length}`,
        provider: 'pexels',
        type: 'video',
        url: mp4Url,
        mp4Url,
        ...(posterUrl ? { posterUrl } : {}),
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        ...(computeAspectRatioLabel(width, height)
          ? { aspectRatio: computeAspectRatioLabel(width, height) }
          : {}),
        credit: String(video.user?.name || '').trim() || 'Pexels',
        layer,
        queryUsed: query,
        score: 18 + (isPortrait ? 6 : 0) + shortBonus + relevanceScore * 2,
      });
    }

    return { candidates, status: 200, rateLimited: false, authError: false };
  } catch (err) {
    return {
      candidates: [],
      status: 0,
      rateLimited: false,
      authError: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function searchPixabayCandidates(
  query: string,
  layer: VisualIntentLayer,
  apiKey: string
): Promise<ProviderSearchOutcome> {
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    per_page: '10',
    safesearch: 'true',
  });

  try {
    const res = await fetch(`https://pixabay.com/api/videos/?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
    });
    if (res.status === 429) {
      return { candidates: [], status: 429, rateLimited: true, authError: false, error: 'rate_limited' };
    }
    if (res.status === 401 || res.status === 403) {
      return { candidates: [], status: res.status, rateLimited: false, authError: true, error: `http_${res.status}` };
    }
    if (!res.ok) {
      return { candidates: [], status: res.status, rateLimited: false, authError: false, error: `http_${res.status}` };
    }

    type PixabayVariant = { url?: string; width?: number; height?: number; size?: number; thumbnail?: string };
    type PixabayHit = {
      id?: number;
      tags?: string;
      user?: string;
      duration?: number;
      videos?: {
        large?: PixabayVariant;
        medium?: PixabayVariant;
        small?: PixabayVariant;
        tiny?: PixabayVariant;
      };
    };

    const json = (await res.json()) as { hits?: PixabayHit[] };
    const hits = Array.isArray(json.hits) ? json.hits : [];
    const candidates: MediaCandidate[] = [];

    for (const hit of hits) {
      const variants = [
        hit.videos?.medium,
        hit.videos?.small,
        hit.videos?.large,
      ].filter((v): v is PixabayVariant => Boolean(v?.url && v.url.startsWith('https://')));

      if (variants.length === 0) continue;
      // Prefer portrait or HD low-footprint MP4 (>= 480px on major dimension)
      const suitable =
        variants.find((v) => Math.max(Number(v.width || 0), Number(v.height || 0)) >= 480) ??
        variants[0];
      const mp4Url = String(suitable.url || '').trim();
      if (!mp4Url.startsWith('https://')) continue;

      const width = Number(suitable.width || 0) || undefined;
      const height = Number(suitable.height || 0) || undefined;
      if (width && height && Math.max(width, height) < 480) continue;

      const thumbRaw = suitable.thumbnail || hit.videos?.small?.thumbnail || '';
      let posterUrl: string | undefined;
      if (thumbRaw.startsWith('https://')) {
        try {
          const parsedThumb = new URL(thumbRaw);
          const thumbHost = parsedThumb.hostname.toLowerCase();
          if (
            parsedThumb.protocol === 'https:' &&
            (thumbHost === 'pixabay.com' || thumbHost.endsWith('.pixabay.com'))
          ) {
            posterUrl = parsedThumb.toString();
          }
        } catch {
          // ignore invalid thumbnail URL
        }
      }

      const relevanceScore = scoreQueryMatch(String(hit.tags || ''), query);
      const isPortrait = Boolean(width && height && height >= width);

      candidates.push({
        id: hit.id ? `pixabay:${hit.id}` : extractMediaIdentifier(mp4Url) || `pixabay:${candidates.length}`,
        provider: 'pixabay',
        type: 'video',
        url: mp4Url,
        mp4Url,
        ...(posterUrl ? { posterUrl } : {}),
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        ...(computeAspectRatioLabel(width, height)
          ? { aspectRatio: computeAspectRatioLabel(width, height) }
          : {}),
        credit: String(hit.user || '').trim() || 'Pixabay',
        layer,
        queryUsed: query,
        score: 14 + (isPortrait ? 5 : 0) + relevanceScore * 3,
      });
    }

    return { candidates, status: 200, rateLimited: false, authError: false };
  } catch (err) {
    return {
      candidates: [],
      status: 0,
      rateLimited: false,
      authError: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function resolveNasaVideoMp4(collectionHref?: string): Promise<string | null> {
  if (!collectionHref || !collectionHref.startsWith('https://images-assets.nasa.gov/')) {
    return null;
  }
  try {
    const res = await fetch(collectionHref, {
      signal: AbortSignal.timeout(2200),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const assets = (await res.json()) as unknown;
    if (!Array.isArray(assets)) return null;
    const mp4s = assets
      .filter((u): u is string => typeof u === 'string' && u.startsWith('https://images-assets.nasa.gov/') && /\.mp4$/i.test(u))
      .sort((a, b) => {
        const rank = (s: string) => (s.includes('~small') ? 0 : s.includes('~medium') ? 1 : s.includes('~mobile') ? 2 : 3);
        return rank(a) - rank(b);
      });
    return mp4s[0] ?? null;
  } catch {
    return null;
  }
}

export async function searchNasaCandidates(
  query: string,
  layer: VisualIntentLayer
): Promise<ProviderSearchOutcome> {
  const params = new URLSearchParams({
    q: query,
    media_type: 'image,video',
    page_size: '8',
  });

  try {
    const res = await fetch(`https://images-api.nasa.gov/search?${params.toString()}`, {
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (res.status === 429) {
      return { candidates: [], status: 429, rateLimited: true, authError: false, error: 'rate_limited' };
    }
    if (!res.ok) {
      return { candidates: [], status: res.status, rateLimited: false, authError: false, error: `http_${res.status}` };
    }

    type NasaItem = {
      href?: string;
      data?: Array<{
        nasa_id?: string;
        title?: string;
        description?: string;
        media_type?: string;
        keywords?: string[];
      }>;
      links?: Array<{ href?: string; rel?: string; render?: string }>;
    };

    const json = (await res.json()) as { collection?: { items?: NasaItem[] } };
    const items = Array.isArray(json.collection?.items) ? json.collection.items : [];

    const filteredItems: Array<{
      nasaId: string;
      previewLink: string;
      relevanceScore: number;
      videoCollectionHref: string | null;
    }> = [];

    for (const item of items.slice(0, 6)) {
      const meta = item.data?.[0];
      const nasaId = String(meta?.nasa_id || '').trim();
      const previewLink = item.links?.find(
        (l) => typeof l.href === 'string' && l.href.startsWith('https://images-assets.nasa.gov/')
      )?.href;
      if (!previewLink) continue;

      const metaText = [meta?.title || '', meta?.description || '', ...(meta?.keywords || [])].join(' ');
      const relevanceScore = scoreQueryMatch(metaText, query);
      if (relevanceScore <= 0) continue;

      filteredItems.push({
        nasaId,
        previewLink,
        relevanceScore,
        videoCollectionHref: meta?.media_type === 'video' && item.href ? item.href : null,
      });

      if (filteredItems.length >= 4) break;
    }

    const resolvedVideos = await Promise.allSettled(
      filteredItems.map((entry) =>
        entry.videoCollectionHref ? resolveNasaVideoMp4(entry.videoCollectionHref) : Promise.resolve(null)
      )
    );

    const candidates: MediaCandidate[] = [];
    for (let i = 0; i < filteredItems.length && candidates.length < 4; i += 1) {
      const entry = filteredItems[i];
      const settled = resolvedVideos[i];
      const mp4Url = settled?.status === 'fulfilled' ? settled.value : null;
      const finalUrl = mp4Url || entry.previewLink;

      candidates.push({
        id: entry.nasaId
          ? `nasa:${entry.nasaId.toLowerCase()}`
          : extractMediaIdentifier(finalUrl) || `nasa:${candidates.length}`,
        provider: 'nasa',
        type: mp4Url ? 'video' : 'image',
        url: finalUrl,
        ...(mp4Url ? { mp4Url } : {}),
        posterUrl: entry.previewLink,
        credit: 'NASA Image & Video Library',
        layer,
        queryUsed: query,
        score: 8 + (mp4Url ? 4 : 0) + entry.relevanceScore * 2,
      });
    }

    return { candidates, status: 200, rateLimited: false, authError: false };
  } catch (err) {
    return {
      candidates: [],
      status: 0,
      rateLimited: false,
      authError: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}

function getProviderApiKey(provider: MediaProviderName): string | null {
  switch (provider) {
    case 'giphy':
      return process.env.GIPHY_API_KEY?.trim() || null;
    case 'pexels':
      return process.env.PEXELS_API_KEY?.trim() || null;
    case 'pixabay':
      return process.env.PIXABAY_API_KEY?.trim() || null;
    case 'nasa':
      return 'public';
  }
}

async function runProviderQuery(
  provider: MediaProviderName,
  query: string,
  layer: VisualIntentLayer,
  stateMap: ProviderStateMap,
  throttleMs: number,
  dirtyProviders?: Set<MediaProviderName>
): Promise<{ outcome: ProviderSearchOutcome; skippedReason?: string }> {
  const apiKey = getProviderApiKey(provider);
  if (!apiKey) {
    return {
      outcome: { candidates: [], status: 0, rateLimited: false, authError: false },
      skippedReason: 'missing_api_key',
    };
  }

  const slot = await reserveProviderSlot(provider, stateMap, throttleMs, dirtyProviders);
  if (!slot.ok) {
    return {
      outcome: { candidates: [], status: 0, rateLimited: false, authError: false },
      skippedReason: slot.skipReason || 'cooldown_or_quota',
    };
  }

  let outcome: ProviderSearchOutcome;
  if (provider === 'giphy') {
    outcome = await searchGiphyCandidates(query, layer, apiKey);
  } else if (provider === 'pexels') {
    outcome = await searchPexelsCandidates(query, layer, apiKey);
  } else if (provider === 'pixabay') {
    outcome = await searchPixabayCandidates(query, layer, apiKey);
  } else {
    outcome = await searchNasaCandidates(query, layer);
  }

  await recordProviderOutcome(
    provider,
    stateMap,
    {
      status: outcome.status,
      rateLimited: outcome.rateLimited,
      authError: outcome.authError,
      error: outcome.error || null,
    },
    dirtyProviders
  );

  return { outcome };
}

/**
 * 3-Layer Visual Intent Media Matcher (`emotionQuery`, `actionQuery`, `cinematicQuery`)
 * searching `Giphy -> Pexels -> Pixabay -> NASA` with last-150 DB deduplication,
 * 500–1000ms throttling, and persistent cooldown tracking in `scheduler_state.provider_state`.
 */
export async function matchMedia3Layer(input: MediaMatchInput): Promise<MediaMatchResult> {
  const queries = buildVisualIntentQueries(input);
  const maxTotal = Math.max(1, Math.min(8, 1 + (input.maxAlternatives ?? 3)));
  const throttleMs = input.throttleMs ?? DEFAULT_THROTTLE_MS;

  const providerDiagnostics: Record<MediaProviderName, ProviderDiagnostic> = {
    giphy: { attempted: false, hourlyLimit: PROVIDER_HOURLY_LIMITS.giphy },
    pexels: { attempted: false, hourlyLimit: PROVIDER_HOURLY_LIMITS.pexels },
    pixabay: { attempted: false, hourlyLimit: PROVIDER_HOURLY_LIMITS.pixabay },
    nasa: { attempted: false, hourlyLimit: PROVIDER_HOURLY_LIMITS.nasa },
  };

  const [stateMap, recentMedia] = await Promise.all([
    loadProviderStateMap(),
    input.skipDbDedup
      ? Promise.resolve({ urls: new Set<string>(), ids: new Set<string>() })
      : loadRecentDbMediaSet(150),
  ]);

  for (const p of PROVIDER_ORDER) {
    const entry = stateMap[p];
    if (entry) {
      providerDiagnostics[p].hourlyUsed = entry.requestsInWindow;
      providerDiagnostics[p].cooldownUntil = entry.cooldownUntilIso;
    }
  }

  const excludedUrls = new Set<string>(recentMedia.urls);
  const excludedIds = new Set<string>(recentMedia.ids);
  for (const url of input.excludeUrls || []) {
    if (typeof url === 'string' && url.trim()) {
      excludedUrls.add(url.trim());
      const id = extractMediaIdentifier(url);
      if (id) excludedIds.add(id);
    }
  }
  for (const id of input.excludeIds || []) {
    if (typeof id === 'string' && id.trim()) {
      excludedIds.add(id.trim().toLowerCase());
    }
  }

  const orderedProviders: MediaProviderName[] = input.preferredProvider
    ? [input.preferredProvider, ...PROVIDER_ORDER.filter((p) => p !== input.preferredProvider)]
    : [...PROVIDER_ORDER];

  const layers: Array<{ layer: VisualIntentLayer; query: string }> = [];
  const seenLayerQueries = new Set<string>();
  for (const item of [
    { layer: 'cinematic' as const, query: queries.cinematicQuery },
    { layer: 'action' as const, query: queries.actionQuery },
    { layer: 'emotion' as const, query: queries.emotionQuery },
  ]) {
    if (item.query && !seenLayerQueries.has(item.query)) {
      seenLayerQueries.add(item.query);
      layers.push(item);
    }
  }

  const accepted: MediaCandidate[] = [];
  const acceptedUrls = new Set<string>();
  const acceptedIds = new Set<string>();

  const collectCandidates = (list: MediaCandidate[]) => {
    for (const candidate of list) {
      if (!candidate.url || excludedUrls.has(candidate.url) || acceptedUrls.has(candidate.url)) {
        continue;
      }
      const normId = candidate.id.toLowerCase();
      if (excludedIds.has(normId) || acceptedIds.has(normId)) {
        continue;
      }
      acceptedUrls.add(candidate.url);
      acceptedIds.add(normId);
      accepted.push(candidate);
    }
  };

  const dirtyProviders = new Set<MediaProviderName>();

  try {
    if (input.strategy === 'parallel' && layers.length > 0) {
      const primaryLayer = layers[0];
      const wave1Settled = await Promise.allSettled(
        orderedProviders.map(async (provider) => {
          const res = await runProviderQuery(
            provider,
            primaryLayer.query,
            primaryLayer.layer,
            stateMap,
            throttleMs,
            dirtyProviders
          );
          return { provider, ...res };
        })
      );

      const wave2Providers: MediaProviderName[] = [];
      for (const item of wave1Settled) {
        if (item.status !== 'fulfilled') continue;
        const { provider, outcome, skippedReason } = item.value;
        const diag = providerDiagnostics[provider];
        if (skippedReason) {
          diag.skippedReason = skippedReason;
        } else {
          diag.attempted = true;
          diag.status = outcome.status;
          diag.error = outcome.error || null;
          if (provider !== 'nasa' && !outcome.rateLimited && !outcome.authError) {
            wave2Providers.push(provider);
          }
        }
        diag.hourlyUsed = stateMap[provider]?.requestsInWindow ?? diag.hourlyUsed;
        diag.cooldownUntil = stateMap[provider]?.cooldownUntilIso ?? diag.cooldownUntil;
        collectCandidates(outcome.candidates);
      }

      if (accepted.length < maxTotal && layers.length > 1 && wave2Providers.length > 0) {
        const secondaryLayer = layers[1];
        const wave2Settled = await Promise.allSettled(
          wave2Providers.map(async (provider) => {
            const res = await runProviderQuery(
              provider,
              secondaryLayer.query,
              secondaryLayer.layer,
              stateMap,
              throttleMs,
              dirtyProviders
            );
            return { provider, ...res };
          })
        );

        for (const item of wave2Settled) {
          if (item.status !== 'fulfilled') continue;
          const { provider, outcome, skippedReason } = item.value;
          const diag = providerDiagnostics[provider];
          if (skippedReason) {
            diag.skippedReason = skippedReason;
          } else {
            diag.attempted = true;
            diag.status = outcome.status;
            diag.error = outcome.error || null;
          }
          diag.hourlyUsed = stateMap[provider]?.requestsInWindow ?? diag.hourlyUsed;
          diag.cooldownUntil = stateMap[provider]?.cooldownUntilIso ?? diag.cooldownUntil;
          collectCandidates(outcome.candidates);
        }
      }
    } else {
      for (const provider of orderedProviders) {
        if (accepted.length >= maxTotal) break;

        const diag = providerDiagnostics[provider];
        const maxLayersForProvider = provider === 'nasa' ? 1 : 2;

        for (const layerSpec of layers.slice(0, maxLayersForProvider)) {
          if (accepted.length >= maxTotal) break;

          const { outcome, skippedReason } = await runProviderQuery(
            provider,
            layerSpec.query,
            layerSpec.layer,
            stateMap,
            throttleMs,
            dirtyProviders
          );

          if (skippedReason) {
            diag.skippedReason = skippedReason;
            break;
          }

          diag.attempted = true;
          diag.status = outcome.status;
          diag.error = outcome.error || null;
          diag.hourlyUsed = stateMap[provider]?.requestsInWindow ?? diag.hourlyUsed;
          diag.cooldownUntil = stateMap[provider]?.cooldownUntilIso ?? diag.cooldownUntil;

          collectCandidates(outcome.candidates);

          if (outcome.rateLimited || outcome.authError) {
            break;
          }
        }
      }
    }
  } finally {
    if (dirtyProviders.size > 0) {
      const batchEntries: Partial<Record<MediaProviderName, ProviderStateEntry>> = {};
      for (const provider of dirtyProviders) {
        const entry = stateMap[provider];
        if (entry) {
          batchEntries[provider] = entry;
        }
      }
      await persistProviderStateBatch(batchEntries);
    }
  }

  const providerPriorityBoost: Record<MediaProviderName, number> = {
    giphy: 8,
    pexels: 6,
    pixabay: 4,
    nasa: 1,
  };

  accepted.sort((a, b) => {
    const scoreDiff =
      b.score + providerPriorityBoost[b.provider] - (a.score + providerPriorityBoost[a.provider]);
    return scoreDiff;
  });

  const sliced = accepted.slice(0, maxTotal);
  return {
    primary: sliced[0] ?? null,
    alternatives: sliced.slice(1, 4),
    queries,
    providerDiagnostics,
  };
}

export function toMediaAlternativeArray(candidates: MediaCandidate[]): MediaAlternative[] {
  return candidates.map((c) => ({
    provider: c.provider,
    type: c.type,
    url: c.url,
    ...(c.posterUrl ? { posterUrl: c.posterUrl } : {}),
    ...(c.width ? { width: c.width } : {}),
    ...(c.height ? { height: c.height } : {}),
    ...(c.aspectRatio ? { aspectRatio: c.aspectRatio } : {}),
    ...(c.credit ? { credit: c.credit } : {}),
  }));
}
