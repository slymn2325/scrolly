import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildIndexNowFactUrls, notifyIndexNow } from '../lib/indexNow.mjs';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const ALL_CATEGORIES = [
  'space',
  'nature',
  'human_body',
  'history',
  'science',
  'records',
  'statistics',
  'psychology',
  'tech_ai',
  'economics',
  'art_design',
  'philosophy',
  'food_science',
  'geography',
  'mythology',
  'etymology',
  'everyday_physics',
];
const VALID_CATEGORIES = new Set(ALL_CATEGORIES);

const ENABLED_LANGS = [
  { code: 'tr', englishName: 'Turkish', needsRomanization: false, examTags: ['TÖMER', 'YDS', 'B1', 'B2'] },
  { code: 'en', englishName: 'English', needsRomanization: false, examTags: ['TOEFL', 'IELTS', 'B1', 'B2', 'C1'] },
  { code: 'es', englishName: 'Spanish', needsRomanization: false, examTags: ['DELE', 'SIELE', 'B1', 'B2'] },
  { code: 'de', englishName: 'German', needsRomanization: false, examTags: ['Goethe-Zertifikat', 'TestDaF', 'B1', 'B2'] },
  { code: 'fr', englishName: 'French', needsRomanization: false, examTags: ['DELF', 'DALF', 'B1', 'B2'] },
  { code: 'it', englishName: 'Italian', needsRomanization: false, examTags: ['CILS', 'CELI', 'B1', 'B2'] },
  { code: 'pt', englishName: 'Portuguese', needsRomanization: false, examTags: ['CELPE-Bras', 'CAPLE', 'B1', 'B2'] },
  { code: 'ja', englishName: 'Japanese', needsRomanization: true, examTags: ['JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2'] },
  { code: 'ko', englishName: 'Korean', needsRomanization: true, examTags: ['TOPIK I', 'TOPIK II', 'TOPIK 3', 'TOPIK 4'] },
  { code: 'ar', englishName: 'Arabic', needsRomanization: true, examTags: ['ALPT', 'ACTFL', 'CEFR B1', 'CEFR B2'] },
  { code: 'ru', englishName: 'Russian', needsRomanization: true, examTags: ['TORFL I', 'TORFL II', 'B1', 'B2'] },
  { code: 'zh', englishName: 'Chinese', needsRomanization: true, examTags: ['HSK 2', 'HSK 3', 'HSK 4', 'HSK 5'] },
];
const ENABLED_LANG_MAP = new Map(ENABLED_LANGS.map((l) => [l.code, l]));

const PRIORITY_LANGUAGE_PAIRS = [
  // Turkish native -> all 11 active target languages
  ['tr', 'en'],
  ['tr', 'es'],
  ['tr', 'de'],
  ['tr', 'fr'],
  ['tr', 'it'],
  ['tr', 'pt'],
  ['tr', 'ja'],
  ['tr', 'ko'],
  ['tr', 'ar'],
  ['tr', 'ru'],
  ['tr', 'zh'],
  // English native -> all 11 active target languages
  ['en', 'es'],
  ['en', 'de'],
  ['en', 'fr'],
  ['en', 'it'],
  ['en', 'pt'],
  ['en', 'ja'],
  ['en', 'ko'],
  ['en', 'tr'],
  ['en', 'ar'],
  ['en', 'ru'],
  ['en', 'zh'],
  // High-demand reverse pairs
  ['es', 'en'],
  ['de', 'en'],
  ['fr', 'en'],
];

const SKETCH_ID_PATTERN = /^(space|nature|human|history|science|weird|statistics)-(0[1-9]|10)$/;
const SKETCH_TYPES = [
  'statistics', 'probability', 'venus', 'orbit', 'magnetar', 'titan', 'footprint', 'moon',
  'sun_mass', 'cold_weld', 'sagittarius', 'saturn', 'mars_sunset', 'mars', 'voyager',
  'black_hole', 'blackhole', 'olympus_mons', 'iss', 'station', 'icefish', 'mycelium',
  'wood_wide_web', 'shark', 'honeybee', 'bee', 'swift', 'koala', 'dolphin', 'otter',
  'fungus', 'cactus', 'immortal_jellyfish', 'tardigrade', 'whale', 'bones', 'skeleton',
  'brain', 'vessels', 'circulation', 'stomach', 'acid', 'cornea', 'dna', 'helix',
  'tongue', 'heart', 'heartbeat', 'pulse', 'stapes', 'eye', 'vision', 'sweat', 'liver',
  'cleopatra', 'oxford', 'war', 'hourglass', 'purple_snail', 'mammoth', 'pompeii',
  'steam_turbine', 'knocker_upper', 'pineapple', 'piri_reis', 'compass', 'gobeklitepe',
  'treaty', 'kadesh', 'viking', 'printing', 'triple_point', 'water', 'superfluid',
  'helium', 'time_dilation', 'sonoluminescence', 'cloud', 'sound_water', 'rainbow',
  'trees_stars', 'sun_photon', 'glass', 'lightning', 'plasma', 'atom', 'photon', 'prism',
  'entanglement', 'protein', 'titin', 'pitch', 'wombat', 'mailbox', 'stubbs', 'norway',
  'bromelain', 'duck', 'organ', 'cheese', 'antarctica', 'decibel', 'cards', 'chess',
];
const VALID_SKETCH_TYPES = new Set(SKETCH_TYPES);

const CATEGORY_VISUAL_DEFAULTS = {
  space: { accentColor: '#7C3AED', iconName: 'Orbit', emoji: '🪐' },
  nature: { accentColor: '#059669', iconName: 'Leaf', emoji: '🌿' },
  human_body: { accentColor: '#E11D48', iconName: 'HeartPulse', emoji: '🫀' },
  history: { accentColor: '#D97706', iconName: 'Hourglass', emoji: '🏛️' },
  science: { accentColor: '#0284C7', iconName: 'Atom', emoji: '⚛️' },
  records: { accentColor: '#DB2777', iconName: 'Trophy', emoji: '🏆' },
  statistics: { accentColor: '#6366F1', iconName: 'BarChart3', emoji: '📊' },
  psychology: { accentColor: '#8B5CF6', iconName: 'Brain', emoji: '🧠' },
  tech_ai: { accentColor: '#0EA5E9', iconName: 'Zap', emoji: '🤖' },
  economics: { accentColor: '#16A34A', iconName: 'TrendingUp', emoji: '📈' },
  art_design: { accentColor: '#EC4899', iconName: 'Sparkles', emoji: '🎨' },
  philosophy: { accentColor: '#7C3AED', iconName: 'Scale', emoji: '💭' },
  food_science: { accentColor: '#EA580C', iconName: 'Utensils', emoji: '🧪' },
  geography: { accentColor: '#0D9488', iconName: 'Globe', emoji: '🌍' },
  mythology: { accentColor: '#B45309', iconName: 'Scroll', emoji: '⚡' },
  etymology: { accentColor: '#4F46E5', iconName: 'Compass', emoji: '📜' },
  everyday_physics: { accentColor: '#2563EB', iconName: 'FlaskConical', emoji: '⚙️' },
};

const HOURLY_FACTS_DEFAULT = 1;
const HOURLY_FACTS_MAX = 4;
const HOURLY_VOCAB_DEFAULT = 2;
const HOURLY_VOCAB_MAX = 5;
const MAX_DB_ROWS_DEFAULT = 8500;
const DB_ROW_GUARD_THRESHOLD = 0.85;
const MAX_RUN_DURATION_MS = 75_000;
const CARD_FAILURE_COOLDOWN_MINUTES = 15;
const DEDUP_FACTS_QUERY_LIMIT = 500;
const SOURCE_VERIFY_TIMEOUT_MS = 5000;

const CUSTOM_AI_MODELS_ENDPOINT = String(process.env.AI_MODELS_ENDPOINT || '').trim();
const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
const DEFAULT_AI_MODEL_NAME =
  String(process.env.GEMINI_MODEL || process.env.AI_MODEL_NAME || DEFAULT_GEMINI_MODEL).trim() ||
  DEFAULT_GEMINI_MODEL;
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
];
const GEMINI_FETCH_TIMEOUT_MS = 35_000;

function getGeminiModelCandidates() {
  const rawCandidates = [
    process.env.GEMINI_MODEL,
    process.env.AI_MODEL_NAME,
    ...GEMINI_FALLBACK_MODELS,
  ];
  const seen = new Set();
  const out = [];
  for (const raw of rawCandidates) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    if (/^gemini-2\.0-flash/i.test(clean)) continue;
    if (/hydrogen|carbon|composer|cursor/i.test(clean) && !/^gemini-\d/i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : [...GEMINI_FALLBACK_MODELS];
}

function isGeminiModelNotFound(status, rawBody = '') {
  if (status === 404) return true;
  return /NOT_FOUND|model.+not\s+found|models\/[^\s]+ is not found|deprecated/i.test(
    String(rawBody || '')
  );
}

const MAX_GIF_REQUESTS_PER_HOUR = 90;
const GIF_QUOTA_WINDOW_MS = 60 * 60 * 1000;
const GIF_FETCH_TIMEOUT_MS = 4500;
const PROVIDER_THROTTLE_MS = 650;
const PROVIDER_HOURLY_LIMITS = {
  giphy: 90,
  pexels: 150,
  pixabay: 90,
  nasa: 200,
};

const BANNED_GIF_PATTERN =
  /(?:^|[^a-z0-9])(meme|memes|reaction|reactions|funny|anime|text|quote|quotes|caption|captions|lol|wtf|mrw|mfw|subtitles|typography|wordart|word\s*art|sticker|stickers|gif\s*text|title\s*card|shrug|watermark)(?:$|[^a-z0-9])/i;
const DISALLOWED_VIDEO_EXT_PATTERN = /\.(mp4|webm|mov|m4v)(?:$|[?#])/i;
const GIF_STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'by',
  'with', 'is', 'are', 'was', 'were', 'can', 'than', 'that', 'this', 'your', 'only',
  'more', 'most', 'nearly', 'over', 'about', 'just', 'into', 'like', 'its', 'not',
  'how', 'why', 'what', 'when', 'where', 'have', 'has', 'had', 'actually', 'really',
]);
const CATEGORY_GIF_FALLBACK_QUERY = {
  space: 'planet cosmos nebula',
  nature: 'ocean wildlife forest',
  human_body: 'human brain heartbeat',
  history: 'ancient monument ruins',
  science: 'physics experiment laboratory',
  records: 'extreme lightning storm',
  statistics: 'city crowd data',
  psychology: 'mind chess puzzle',
  tech_ai: 'futuristic circuit robot',
  economics: 'market skyline ship',
  art_design: 'paint brush sculpture',
  philosophy: 'library hourglass marble',
  food_science: 'steam flame cooking',
  geography: 'mountain volcano river',
  mythology: 'temple thunder storm',
  etymology: 'calligraphy book scroll',
  everyday_physics: 'prism droplet motion',
};

const gifRequestTimestamps = [];
const sessionGifQueryCache = new Map();
const memoryProviderState = {};

function clampInt(raw, fallback, min, max) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function sleep(ms) {
  if (!ms || ms <= 0 || process.env.SCROLLY_NO_RETRY_DELAY === '1') {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveSslConfig(connectionString) {
  if (process.env.DATABASE_CA_CERT) {
    return { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT };
  }
  const lower = String(connectionString || '').toLowerCase();
  const isLocalHost =
    lower.includes('@localhost:') ||
    lower.includes('@localhost/') ||
    lower.includes('@127.0.0.1:') ||
    lower.includes('@127.0.0.1/');
  if (lower.includes('sslmode=disable') || (isLocalHost && !lower.includes('sslmode=require'))) {
    return false;
  }
  return { rejectUnauthorized: false };
}

function readCliCountArg(argv = process.argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '');
    if (arg.startsWith('--count=')) {
      return arg.slice('--count='.length).trim();
    }
    if (arg === '--count' && argv[i + 1]) {
      return String(argv[i + 1]).trim();
    }
  }
  return '';
}

export function resolveHourlyLimits(argv = process.argv, env = process.env) {
  const cliCountRaw = readCliCountArg(argv);
  const envTargetRaw = String(env?.TARGET_CARDS_PER_RUN || '').trim();
  const envFactsRaw = String(env?.HOURLY_FACTS_LIMIT || '').trim();
  const envVocabRaw = String(env?.HOURLY_VOCAB_LIMIT || '').trim();

  const explicitTotalRaw = cliCountRaw || (!envFactsRaw && !envVocabRaw ? envTargetRaw : '');
  if (explicitTotalRaw) {
    const parsed = Number.parseInt(explicitTotalRaw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      const capped = Math.min(HOURLY_FACTS_MAX + HOURLY_VOCAB_MAX, Math.max(1, parsed));
      const factsLimit =
        capped === 1 ? 1 : Math.min(HOURLY_FACTS_MAX, Math.max(1, Math.round(capped * 0.35)));
      const vocabLimit = Math.min(HOURLY_VOCAB_MAX, Math.max(0, capped - factsLimit));
      return {
        factsLimit,
        vocabLimit,
        totalLimit: factsLimit + vocabLimit,
        source: cliCountRaw ? 'cli_count' : 'target_cards_env',
      };
    }
  }

  const factsLimit = clampInt(envFactsRaw, HOURLY_FACTS_DEFAULT, 0, HOURLY_FACTS_MAX);
  const vocabLimit = clampInt(envVocabRaw, HOURLY_VOCAB_DEFAULT, 0, HOURLY_VOCAB_MAX);
  return {
    factsLimit,
    vocabLimit,
    totalLimit: factsLimit + vocabLimit,
    source: 'hourly_env',
  };
}

function resolveTargetCardsPerRun(argv = process.argv, env = process.env) {
  return resolveHourlyLimits(argv, env).totalLimit;
}

function buildBatchPlan(targetTotal) {
  const limits = resolveHourlyLimits([], { TARGET_CARDS_PER_RUN: String(targetTotal) });
  if (limits.totalLimit <= 0) return [];
  return [
    {
      batchNumber: 1,
      batchSize: limits.totalLimit,
      factsCount: limits.factsLimit,
      vocabCount: limits.vocabLimit,
      targetCategories: ALL_CATEGORIES.slice(0, Math.max(1, limits.factsLimit)),
    },
  ];
}

// =========================================================================
// Legacy GIF Quota & Sanitization Helpers (exported for compatibility)
// =========================================================================

function pruneGifQuotaWindow(now = Date.now()) {
  const cutoff = now - GIF_QUOTA_WINDOW_MS;
  while (gifRequestTimestamps.length > 0 && gifRequestTimestamps[0] <= cutoff) {
    gifRequestTimestamps.shift();
  }
}

function getHourlyGifQuotaStatus(now = Date.now()) {
  pruneGifQuotaWindow(now);
  const used = gifRequestTimestamps.length;
  return {
    limit: MAX_GIF_REQUESTS_PER_HOUR,
    used,
    remaining: Math.max(0, MAX_GIF_REQUESTS_PER_HOUR - used),
    windowMs: GIF_QUOTA_WINDOW_MS,
  };
}

function canConsumeGifQuota(now = Date.now()) {
  return getHourlyGifQuotaStatus(now).remaining > 0;
}

function consumeGifQuota(now = Date.now()) {
  pruneGifQuotaWindow(now);
  if (gifRequestTimestamps.length >= MAX_GIF_REQUESTS_PER_HOUR) return false;
  gifRequestTimestamps.push(now);
  return true;
}

function lockGifQuotaForWindow(now = Date.now()) {
  pruneGifQuotaWindow(now);
  while (gifRequestTimestamps.length < MAX_GIF_REQUESTS_PER_HOUR) {
    gifRequestTimestamps.push(now);
  }
}

function resetGifQuotaForTest() {
  gifRequestTimestamps.length = 0;
  sessionGifQueryCache.clear();
}

function extractCleanEnglishKeywords(rawText) {
  return String(rawText || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(
      (token) =>
        token.length >= 3 &&
        !/^\d+$/.test(token) &&
        !GIF_STOP_WORDS.has(token) &&
        !BANNED_GIF_PATTERN.test(token)
    );
}

function mergeKeywordSources(sources, maxWords = 3, fallback = 'science discovery') {
  const combined = [];
  const seen = new Set();
  for (const tokens of sources) {
    for (const token of tokens) {
      if (!seen.has(token) && combined.length < maxWords) {
        seen.add(token);
        combined.push(token);
      }
    }
    if (combined.length >= 2) break;
  }
  return combined.length > 0 ? combined.slice(0, maxWords).join(' ') : fallback;
}

function buildGifSearchQuery({ visualQuery = '', titleEn = '', category = 'science' } = {}) {
  return mergeKeywordSources(
    [
      extractCleanEnglishKeywords(visualQuery),
      extractCleanEnglishKeywords(titleEn),
      extractCleanEnglishKeywords(CATEGORY_GIF_FALLBACK_QUERY[category] || 'science nature'),
    ],
    3,
    'science discovery'
  );
}

function buildVocabularyGifQuery({ gifQuery = '', word = '', exampleEn = '', definitionEn = '' } = {}) {
  const bare = String(word || '').trim().toLowerCase();
  const sceneWords = extractCleanEnglishKeywords(gifQuery).filter((token) => token !== bare);
  const merged = mergeKeywordSources(
    [sceneWords, extractCleanEnglishKeywords(exampleEn), extractCleanEnglishKeywords(definitionEn)],
    4,
    'misty forest shadow'
  );
  const tokens = String(merged || '').split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.join(' ') === bare) return 'misty forest shadow';
  return tokens.slice(0, 4).join(' ');
}

function isCleanGifCandidateUrl(url, metaParts = []) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl.startsWith('https://')) return false;
  if (DISALLOWED_VIDEO_EXT_PATTERN.test(cleanUrl)) return false;
  const combined = [cleanUrl, ...metaParts].filter(Boolean).join(' ').trim();
  return !(combined && BANNED_GIF_PATTERN.test(combined));
}

function selectTopicRelevantCleanGif(candidates, gifQuery, category) {
  const queryWords = extractCleanEnglishKeywords(gifQuery);
  const categoryWords = extractCleanEnglishKeywords(CATEGORY_GIF_FALLBACK_QUERY[category] || '');
  const relevanceSet = new Set([...queryWords, ...categoryWords]);
  const cleanList = [];

  for (const candidate of candidates) {
    if (!candidate || !candidate.url || candidate.isSticker) continue;
    const metaParts = [candidate.title || '', candidate.slug || '', ...(candidate.tags || [])];
    if (!isCleanGifCandidateUrl(candidate.url, metaParts)) continue;
    cleanList.push({ url: String(candidate.url).trim(), metaText: metaParts.join(' ').toLowerCase() });
  }
  if (cleanList.length === 0) return null;

  for (const item of cleanList) {
    const metaTokens = extractCleanEnglishKeywords(item.metaText);
    if (metaTokens.some((tok) => relevanceSet.has(tok))) return item.url;
  }
  return cleanList[0].url;
}

function pickGiphyCandidateUrl(row) {
  const urls = [
    row?.images?.fixed_height?.webp,
    row?.images?.downsized_medium?.url,
    row?.images?.fixed_height?.url,
    row?.images?.original?.url,
  ];
  for (const candidate of urls) {
    const clean = String(candidate || '').trim();
    if (clean.startsWith('https://') && !DISALLOWED_VIDEO_EXT_PATTERN.test(clean)) return clean;
  }
  return '';
}

function pickTenorCandidateUrl(row) {
  const urls = [
    row?.media_formats?.tinygif?.url,
    row?.media_formats?.mediumgif?.url,
    row?.media_formats?.gif?.url,
  ];
  for (const candidate of urls) {
    const clean = String(candidate || '').trim();
    if (clean.startsWith('https://') && !DISALLOWED_VIDEO_EXT_PATTERN.test(clean)) return clean;
  }
  return '';
}

async function fetchGifCandidate(url, gifQuery, category, extractCandidates, _providerLabel = 'gif') {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(GIF_FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (res.status === 429) {
      lockGifQuotaForWindow();
      return { gifUrl: null, rateLimited: true, status: 429, dataLength: 0, emptyResult: true };
    }
    if (!res.ok) {
      return { gifUrl: null, rateLimited: false, status: res.status, dataLength: 0, emptyResult: true };
    }
    const json = await res.json();
    const candidates = extractCandidates(json);
    const dataLength = Array.isArray(candidates) ? candidates.length : 0;
    const gifUrl = selectTopicRelevantCleanGif(candidates, gifQuery, category);
    return { gifUrl, rateLimited: false, status: 200, dataLength, emptyResult: !gifUrl };
  } catch {
    return { gifUrl: null, rateLimited: false, status: 0, dataLength: 0, emptyResult: true };
  }
}

// =========================================================================
// 3-Layer Visual Media Matcher + Scheduler provider_state Persistence
// =========================================================================

export function buildVisualIntentQueriesMjs({
  visualQuery = '',
  gifQuery = '',
  titleEn = '',
  summaryEn = '',
  category = 'science',
  word = '',
} = {}) {
  const catFallback = CATEGORY_GIF_FALLBACK_QUERY[category] || 'science nature discovery';
  const baseTokens = Array.from(
    new Set([
      ...extractCleanEnglishKeywords(visualQuery),
      ...extractCleanEnglishKeywords(gifQuery),
      ...extractCleanEnglishKeywords(titleEn),
      ...extractCleanEnglishKeywords(summaryEn),
    ])
  );
  const wordTok = extractCleanEnglishKeywords(word)[0];
  const anchor = baseTokens.slice(0, 2).join(' ');

  const emotionQuery =
    baseTokens.length >= 2
      ? `${baseTokens[0]} ${baseTokens[1]} mood`
      : wordTok
        ? `${wordTok} emotion scene`
        : `${catFallback} wonder`;
  const actionQuery = anchor ? `${anchor} motion` : wordTok ? `${wordTok} action` : catFallback;
  const cinematicQuery =
    baseTokens.length >= 2 ? baseTokens.slice(0, 3).join(' ') : anchor || catFallback;

  return {
    emotionQuery: extractCleanEnglishKeywords(emotionQuery).slice(0, 4).join(' ') || catFallback,
    actionQuery: extractCleanEnglishKeywords(actionQuery).slice(0, 4).join(' ') || catFallback,
    cinematicQuery: extractCleanEnglishKeywords(cinematicQuery).slice(0, 4).join(' ') || catFallback,
  };
}

function extractMediaIdFromUrl(urlStr) {
  const clean = String(urlStr || '').trim();
  if (!clean) return null;
  const giphy = /giphy\.com\/media\/(?:v\d+\.[^/]+\/)?([a-zA-Z0-9_-]{6,32})\//i.exec(clean);
  if (giphy?.[1]) return `giphy:${giphy[1].toLowerCase()}`;
  const pexels = /pexels\.com\/(?:video-files|videos|photos)\/(\d+)/i.exec(clean);
  if (pexels?.[1]) return `pexels:${pexels[1]}`;
  const pixabay = /pixabay\.com\/(?:videos|get)\/[^/]*?(\d{4,12})/i.exec(clean);
  if (pixabay?.[1]) return `pixabay:${pixabay[1]}`;
  const nasa = /images-assets\.nasa\.gov\/(?:image|video)\/([^/]+)\//i.exec(clean);
  if (nasa?.[1]) return `nasa:${nasa[1].toLowerCase()}`;
  return null;
}

async function loadRecentDbMediaSet(pool, limit = 150) {
  const urls = new Set();
  const ids = new Set();
  if (!pool) return { urls, ids };
  const addUrl = (u) => {
    if (typeof u !== 'string') return;
    const clean = u.trim();
    if (!clean.startsWith('https://')) return;
    urls.add(clean);
    const id = extractMediaIdFromUrl(clean);
    if (id) ids.add(id);
  };
  try {
    const [factsRes, vocabRes] = await Promise.all([
      pool.query(
        `SELECT gif_url, poster_url FROM facts WHERE gif_url IS NOT NULL AND TRIM(gif_url) <> '' ORDER BY created_at DESC, id DESC LIMIT $1`,
        [limit]
      ),
      pool.query(
        `SELECT gif_url, media_mp4_url, poster_url FROM vocabulary_cards WHERE (gif_url IS NOT NULL AND TRIM(gif_url) <> '') OR (media_mp4_url IS NOT NULL AND TRIM(media_mp4_url) <> '') ORDER BY created_at DESC LIMIT $1`,
        [limit]
      ),
    ]);
    for (const r of factsRes.rows) {
      addUrl(r.gif_url);
      addUrl(r.poster_url);
    }
    for (const r of vocabRes.rows) {
      addUrl(r.gif_url);
      addUrl(r.media_mp4_url);
      addUrl(r.poster_url);
    }
  } catch (err) {
    console.warn('[generateFacts] loadRecentDbMediaSet skipped:', err instanceof Error ? err.message : err);
  }
  return { urls, ids };
}

function normalizeProviderEntry(raw, nowMs = Date.now()) {
  const windowStartMs = raw?.windowStartIso ? Date.parse(raw.windowStartIso) : NaN;
  const expired = !Number.isFinite(windowStartMs) || nowMs - windowStartMs >= GIF_QUOTA_WINDOW_MS;
  const cooldownMs = raw?.cooldownUntilIso ? Date.parse(raw.cooldownUntilIso) : NaN;
  const cooldownActive = Number.isFinite(cooldownMs) && cooldownMs > nowMs;
  return {
    windowStartIso: expired ? new Date(nowMs).toISOString() : new Date(windowStartMs).toISOString(),
    requestsInWindow: expired ? 0 : Math.max(0, Math.floor(Number(raw?.requestsInWindow ?? 0))),
    cooldownUntilIso: cooldownActive ? new Date(cooldownMs).toISOString() : null,
    lastRequestAtMs: Math.max(0, Number(raw?.lastRequestAtMs ?? 0)),
    lastStatus: typeof raw?.lastStatus === 'number' ? raw.lastStatus : null,
    lastError: typeof raw?.lastError === 'string' ? raw.lastError : null,
  };
}

async function reserveProviderSlotMjs(pool, provider, stateMap) {
  const nowMs = Date.now();
  const limit = PROVIDER_HOURLY_LIMITS[provider];
  const entry = normalizeProviderEntry(stateMap[provider], nowMs);

  if (entry.cooldownUntilIso && Date.parse(entry.cooldownUntilIso) > nowMs) {
    return { ok: false, entry };
  }
  if (entry.requestsInWindow >= limit) {
    entry.cooldownUntilIso = new Date(Date.parse(entry.windowStartIso) + GIF_QUOTA_WINDOW_MS).toISOString();
    stateMap[provider] = entry;
    await persistProviderStateMjs(pool, provider, entry);
    return { ok: false, entry };
  }

  const elapsed = nowMs - entry.lastRequestAtMs;
  if (entry.lastRequestAtMs > 0 && elapsed >= 0 && elapsed < PROVIDER_THROTTLE_MS) {
    await sleep(PROVIDER_THROTTLE_MS - elapsed);
  }

  entry.requestsInWindow += 1;
  entry.lastRequestAtMs = Date.now();
  stateMap[provider] = entry;
  await persistProviderStateMjs(pool, provider, entry);
  return { ok: true, entry };
}

async function persistProviderStateMjs(pool, provider, entry) {
  memoryProviderState[provider] = entry;
  if (!pool) return;
  try {
    await pool.query(
      `UPDATE scheduler_state
       SET provider_state = COALESCE(provider_state, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb),
           updated_at = NOW()
       WHERE id = 1`,
      [provider, JSON.stringify(entry)]
    );
  } catch (err) {
    console.warn(`[generateFacts] provider_state persist failed for ${provider}:`, err instanceof Error ? err.message : err);
  }
}

async function queryGiphyMp4Candidates(query, layer) {
  const apiKey = String(process.env.GIPHY_API_KEY || '').trim();
  if (!apiKey) return { candidates: [], status: 0, rateLimited: false, authError: false };
  const params = new URLSearchParams({
    api_key: apiKey,
    q: query,
    limit: '10',
    offset: '0',
    rating: 'g',
    lang: 'en',
  });
  const res = await fetch(`https://api.giphy.com/v1/gifs/search?${params.toString()}`, {
    signal: AbortSignal.timeout(GIF_FETCH_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  if (res.status === 429) return { candidates: [], status: 429, rateLimited: true, authError: false };
  if (res.status === 401 || res.status === 403) return { candidates: [], status: res.status, rateLimited: false, authError: true };
  if (!res.ok) return { candidates: [], status: res.status, rateLimited: false, authError: false };
  const json = await res.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  const candidates = [];
  for (const row of rows) {
    if (!row || row.is_sticker) continue;
    const meta = [row.title || '', row.slug || '', row.url || '', ...(row.tags || [])].join(' ');
    if (BANNED_GIF_PATTERN.test(meta)) continue;
    const maxW = Math.max(
      Number(row.images?.fixed_height?.width || 0),
      Number(row.images?.downsized_small?.width || 0),
      Number(row.images?.original?.width || 0)
    );
    if (maxW > 0 && maxW < 480) continue;
    const mp4 =
      row.images?.fixed_height?.mp4 ||
      row.images?.downsized_small?.mp4 ||
      row.images?.original?.mp4 ||
      '';
    const mp4Url = String(mp4).trim();
    if (!mp4Url.startsWith('https://')) continue;
    const posterRaw = row.images?.fixed_height_still?.url || row.images?.original_still?.url || '';
    const posterUrl = String(posterRaw).trim().startsWith('https://') ? String(posterRaw).trim() : null;
    candidates.push({
      id: row.id ? `giphy:${String(row.id).toLowerCase()}` : extractMediaIdFromUrl(mp4Url) || `giphy:${candidates.length}`,
      provider: 'giphy',
      type: 'video',
      url: mp4Url,
      mp4Url,
      posterUrl,
      credit: 'GIPHY',
      layer,
      queryUsed: query,
    });
  }
  return { candidates, status: 200, rateLimited: false, authError: false };
}

async function queryPexelsVideoCandidates(query, layer) {
  const apiKey = String(process.env.PEXELS_API_KEY || '').trim();
  if (!apiKey) return { candidates: [], status: 0, rateLimited: false, authError: false };
  const params = new URLSearchParams({ query, per_page: '8', orientation: 'portrait', size: 'medium' });
  const res = await fetch(`https://api.pexels.com/videos/search?${params.toString()}`, {
    headers: { Authorization: apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(GIF_FETCH_TIMEOUT_MS),
  });
  if (res.status === 429) return { candidates: [], status: 429, rateLimited: true, authError: false };
  if (res.status === 401 || res.status === 403) return { candidates: [], status: res.status, rateLimited: false, authError: true };
  if (!res.ok) return { candidates: [], status: res.status, rateLimited: false, authError: false };
  const json = await res.json();
  const videos = Array.isArray(json?.videos) ? json.videos : [];
  const candidates = [];
  for (const video of videos) {
    const files = (Array.isArray(video?.video_files) ? video.video_files : []).filter(
      (f) => String(f?.link || '').startsWith('https://') && (f.file_type === 'video/mp4' || /\.mp4(\?|$)/i.test(f.link))
    );
    if (files.length === 0) continue;
    files.sort((a, b) => {
      const aP = Number(a.height || 0) >= Number(a.width || 0) ? 1 : 0;
      const bP = Number(b.height || 0) >= Number(b.width || 0) ? 1 : 0;
      if (aP !== bP) return bP - aP;
      return Math.abs(720 - Number(a.width || 0)) - Math.abs(720 - Number(b.width || 0));
    });
    const chosen = files[0];
    const w = Number(chosen.width || video.width || 0) || undefined;
    const h = Number(chosen.height || video.height || 0) || undefined;
    if (w && h && Math.max(w, h) < 480) continue;
    const posterUrl = String(video?.image || '').startsWith('https://') ? video.image : null;
    candidates.push({
      id: video.id ? `pexels:${video.id}` : extractMediaIdFromUrl(chosen.link) || `pexels:${candidates.length}`,
      provider: 'pexels',
      type: 'video',
      url: chosen.link,
      mp4Url: chosen.link,
      posterUrl,
      width: w,
      height: h,
      aspectRatio: w && h ? (w / h <= 0.75 ? '9:16' : w / h <= 1.15 ? '1:1' : '16:9') : undefined,
      credit: String(video?.user?.name || '').trim() || 'Pexels',
      layer,
      queryUsed: query,
    });
  }
  return { candidates, status: 200, rateLimited: false, authError: false };
}

async function queryPixabayVideoCandidates(query, layer) {
  const apiKey = String(process.env.PIXABAY_API_KEY || '').trim();
  if (!apiKey) return { candidates: [], status: 0, rateLimited: false, authError: false };
  const params = new URLSearchParams({ key: apiKey, q: query, per_page: '8', safesearch: 'true' });
  const res = await fetch(`https://pixabay.com/api/videos/?${params.toString()}`, {
    signal: AbortSignal.timeout(GIF_FETCH_TIMEOUT_MS),
  });
  if (res.status === 429) return { candidates: [], status: 429, rateLimited: true, authError: false };
  if (res.status === 401 || res.status === 403) return { candidates: [], status: res.status, rateLimited: false, authError: true };
  if (!res.ok) return { candidates: [], status: res.status, rateLimited: false, authError: false };
  const json = await res.json();
  const hits = Array.isArray(json?.hits) ? json.hits : [];
  const candidates = [];
  for (const hit of hits) {
    const v = [hit?.videos?.medium, hit?.videos?.small, hit?.videos?.large].find(
      (item) => item?.url && String(item.url).startsWith('https://')
    );
    if (!v) continue;
    const w = Number(v.width || 0) || undefined;
    const h = Number(v.height || 0) || undefined;
    if (w && h && Math.max(w, h) < 480) continue;
    const rawThumb = String(v.thumbnail || '').trim();
    let posterUrl = null;
    if (rawThumb.startsWith('https://')) {
      try {
        const parsedThumb = new URL(rawThumb);
        const thumbHost = parsedThumb.hostname.toLowerCase();
        if (
          parsedThumb.protocol === 'https:' &&
          (thumbHost === 'pixabay.com' || thumbHost.endsWith('.pixabay.com'))
        ) {
          posterUrl = parsedThumb.toString();
        }
      } catch {
        posterUrl = null;
      }
    }
    candidates.push({
      id: hit.id ? `pixabay:${hit.id}` : extractMediaIdFromUrl(v.url) || `pixabay:${candidates.length}`,
      provider: 'pixabay',
      type: 'video',
      url: v.url,
      mp4Url: v.url,
      posterUrl,
      width: w,
      height: h,
      credit: String(hit.user || '').trim() || 'Pixabay',
      layer,
      queryUsed: query,
    });
  }
  return { candidates, status: 200, rateLimited: false, authError: false };
}

async function queryNasaFallbackCandidates(query, layer) {
  const params = new URLSearchParams({ q: query, media_type: 'image,video', page_size: '6' });
  const res = await fetch(`https://images-api.nasa.gov/search?${params.toString()}`, {
    signal: AbortSignal.timeout(GIF_FETCH_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  if (res.status === 429) return { candidates: [], status: 429, rateLimited: true, authError: false };
  if (!res.ok) return { candidates: [], status: res.status, rateLimited: false, authError: false };
  const json = await res.json();
  const items = Array.isArray(json?.collection?.items) ? json.collection.items : [];
  const candidates = [];
  const qTokens = extractCleanEnglishKeywords(query);
  for (const item of items.slice(0, 5)) {
    const meta = item?.data?.[0];
    const preview = item?.links?.find((l) => String(l?.href || '').startsWith('https://images-assets.nasa.gov/'))?.href;
    if (!preview) continue;
    const hay = `${meta?.title || ''} ${meta?.description || ''}`.toLowerCase();
    if (qTokens.length > 0 && !qTokens.some((t) => hay.includes(t))) continue;
    candidates.push({
      id: meta?.nasa_id ? `nasa:${String(meta.nasa_id).toLowerCase()}` : `nasa:${candidates.length}`,
      provider: 'nasa',
      type: 'image',
      url: preview,
      posterUrl: preview,
      credit: 'NASA Image & Video Library',
      layer,
      queryUsed: query,
    });
  }
  return { candidates, status: 200, rateLimited: false, authError: false };
}

export async function matchMedia3LayerMjs(pool, input = {}) {
  const queries = input.visualIntentQueries || buildVisualIntentQueriesMjs(input);
  const recentMedia = await loadRecentDbMediaSet(pool, 150);
  const stateMap = { ...memoryProviderState };
  if (pool) {
    try {
      const res = await pool.query(`SELECT provider_state FROM scheduler_state WHERE id = 1 LIMIT 1`);
      const raw = res.rows[0]?.provider_state;
      if (raw && typeof raw === 'object') {
        for (const p of ['giphy', 'pexels', 'pixabay', 'nasa']) {
          if (raw[p]) stateMap[p] = normalizeProviderEntry(raw[p]);
        }
      }
    } catch {
      // ignore
    }
  }

  const providers = [
    { name: 'giphy', key: process.env.GIPHY_API_KEY, fn: queryGiphyMp4Candidates },
    { name: 'pexels', key: process.env.PEXELS_API_KEY, fn: queryPexelsVideoCandidates },
    { name: 'pixabay', key: process.env.PIXABAY_API_KEY, fn: queryPixabayVideoCandidates },
    { name: 'nasa', key: 'public', fn: queryNasaFallbackCandidates },
  ];

  const layers = [
    { layer: 'cinematic', query: queries.cinematicQuery },
    { layer: 'action', query: queries.actionQuery },
    { layer: 'emotion', query: queries.emotionQuery },
  ];

  const accepted = [];
  const seenUrls = new Set(recentMedia.urls);
  const seenIds = new Set(recentMedia.ids);

  for (const prov of providers) {
    if (accepted.length >= 4) break;
    if (!String(prov.key || '').trim()) continue;
    for (const l of layers.slice(0, prov.name === 'nasa' ? 1 : 2)) {
      if (accepted.length >= 4) break;
      const slot = await reserveProviderSlotMjs(pool, prov.name, stateMap);
      if (!slot.ok) break;
      try {
        const res = await prov.fn(l.query, l.layer);
        const entry = normalizeProviderEntry(stateMap[prov.name]);
        entry.lastStatus = res.status;
        if (res.rateLimited) {
          entry.cooldownUntilIso = new Date(Date.now() + 20 * 60 * 1000).toISOString();
          entry.requestsInWindow = PROVIDER_HOURLY_LIMITS[prov.name];
        } else if (res.authError) {
          entry.cooldownUntilIso = new Date(Date.now() + 45 * 60 * 1000).toISOString();
        }
        await persistProviderStateMjs(pool, prov.name, entry);

        for (const c of res.candidates) {
          if (!c.url || seenUrls.has(c.url) || seenIds.has(c.id)) continue;
          seenUrls.add(c.url);
          seenIds.add(c.id);
          accepted.push(c);
        }
        if (res.rateLimited || res.authError) break;
      } catch {
        break;
      }
    }
  }

  return {
    primary: accepted[0] ?? null,
    alternatives: accepted.slice(1, 4),
    queries,
  };
}

async function resolveServerGifForFact({ visualQuery = '', titleEn = '', category = 'science', existingGifUrl = '' } = {}) {
  const gifQuery = buildGifSearchQuery({ visualQuery, titleEn, category });
  const existing = String(existingGifUrl || '').trim();
  if (existing.startsWith('https://')) {
    return { gifQuery, gifUrl: existing, source: 'existing', skippedReason: null, media: null };
  }
  const matched = await matchMedia3LayerMjs(null, { visualQuery, titleEn, category });
  if (matched.primary?.url) {
    return {
      gifQuery,
      gifUrl: matched.primary.url,
      source: matched.primary.provider,
      skippedReason: null,
      media: {
        url: matched.primary.url,
        posterUrl: matched.primary.posterUrl || null,
        mediaType: matched.primary.type,
        mediaSource: matched.primary.provider,
        mediaCredit: matched.primary.credit || null,
      },
    };
  }
  return { gifQuery, gifUrl: null, source: 'none', skippedReason: 'no_clean_match', media: null };
}

async function backfillMissingFactGifs(pool, { maxPerRun = 4 } = {}) {
  const limit = Math.max(1, Math.min(8, maxPerRun));
  const pendingRes = await pool.query(
    `SELECT id, slug, category, title_en, visual_query, gif_query
     FROM facts
     WHERE gif_url IS NULL OR TRIM(gif_url) = ''
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit]
  );

  let attempted = 0;
  let updated = 0;
  for (const row of pendingRes.rows) {
    attempted += 1;
    const matched = await matchMedia3LayerMjs(pool, {
      visualQuery: row.gif_query || row.visual_query || '',
      titleEn: row.title_en || '',
      category: row.category || 'science',
    });
    if (matched.primary?.url) {
      await pool.query(
        `UPDATE facts
         SET gif_url = $2,
             poster_url = COALESCE(NULLIF($3, ''), poster_url),
             media_type = COALESCE(NULLIF($4, ''), media_type),
             media_source = COALESCE(NULLIF($5, ''), media_source),
             media_credit = COALESCE(NULLIF($6, ''), media_credit),
             media_alternatives = $7::jsonb
         WHERE id = $1 AND (gif_url IS NULL OR TRIM(gif_url) = '')`,
        [
          row.id,
          matched.primary.url,
          matched.primary.posterUrl || '',
          matched.primary.type || 'video',
          matched.primary.provider || '',
          matched.primary.credit || '',
          JSON.stringify(matched.alternatives),
        ]
      );
      updated += 1;
    }
  }
  return { attempted, updated, queryUpdated: 0, skippedReason: null };
}

// =========================================================================
// Normalized + Trigram Deduplication & Anti-Cliché & Live URL Check
// =========================================================================

export const BANNED_CLICHE_PATTERNS = [
  /(teaspoon|tea\s*spoon).{0,40}neutron\s*star/i,
  /neutron\s*star.{0,40}(teaspoon|tea\s*spoon|billion\s*tons)/i,
  /bir\s*çay\s*kaşığı.{0,30}nötron\s*yıldız/i,
  /nötron\s*yıldız.{0,30}çay\s*kaşığı/i,
  /(rains?|raining)\s*diamonds?.{0,35}(neptune|uranus)/i,
  /(neptune|uranus).{0,35}diamonds?\s*rain/i,
  /(neptün|uranüs).{0,35}elmas\s*yağmur/i,
  /elmas\s*yağmur.{0,35}(neptün|uranüs)/i,
  /flamingos?.{0,35}born\s*(grey|gray|white)/i,
  /flamingolar?.{0,35}(gri|beyaz).{0,25}doğ/i,
  /octopus(?:es)?\s*(?:have|with)\s*(?:3|three)\s*hearts/i,
  /ahtapot(?:ların|lar)?\s*(?:3|üç)\s*kal[bp]/i,
  /honey.{0,35}(never\s*spoils|never\s*goes\s*bad|still\s*edible|egyptian\s*tombs?)/i,
  /(bal.{0,30}(asla\s*bozulmaz|bozulmayan|hala\s*yenebilir)|antik\s*mısır.{0,30}bal)/i,
  /eiffel\s*tower.{0,40}(grows?|taller|expand).{0,30}summer/i,
  /eyfel\s*kulesi.{0,40}(yaz.{0,20}uzar|uzar.{0,20}yaz|santimetre\s*uzar)/i,
  /(strawberr(?:y|ies).{0,30}berr(?:y|ies).{0,35}banana|banana.{0,30}is\s*a\s*berry|banana.{0,35}radioactive)/i,
  /(çilek.{0,30}meyve\s*değil.{0,35}muz|muz.{0,25}üzümsü|muz.{0,35}(radyoaktif|antimadde))/i,
  /sharks?.{0,35}older\s*than.{0,30}(trees|saturn)/i,
  /köpekbalık(?:ları|lar)?.{0,35}ağaçlardan.{0,25}yaşlı/i,
];

export function isBannedCliche(item) {
  if (!item || typeof item !== 'object') return false;
  const fieldsToScan = [
    item.slug,
    item.title_tr,
    item.title_en,
    item.summary_tr,
    item.summary_en,
    item.detail_tr,
    item.detail_en,
    item.tr?.title,
    item.tr?.factText,
    item.tr?.deepDiveDetail,
    item.en?.title,
    item.en?.factText,
    item.en?.deepDiveDetail,
  ]
    .filter(Boolean)
    .join(' ');
  return BANNED_CLICHE_PATTERNS.some((pattern) => pattern.test(fieldsToScan));
}

export function normalizeDedupText(raw) {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeTrigramSimilarity(aRaw, bRaw) {
  const a = normalizeDedupText(aRaw);
  const b = normalizeDedupText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (str) => {
    const padded = `  ${str} `;
    const set = new Set();
    for (let i = 0; i <= padded.length - 3; i += 1) set.add(padded.slice(i, i + 3));
    return set;
  };
  const triA = grams(a);
  const triB = grams(b);
  let inter = 0;
  for (const g of triA) {
    if (triB.has(g)) inter += 1;
  }
  const union = triA.size + triB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function isNearDuplicateFact(candidate, baseline) {
  const normEn = normalizeDedupText(candidate.title_en);
  const normTr = normalizeDedupText(candidate.title_tr);
  const normSumEn = normalizeDedupText(candidate.summary_en);
  const normSumTr = normalizeDedupText(candidate.summary_tr);

  for (const existingTitle of baseline.titles || []) {
    const normEx = normalizeDedupText(existingTitle);
    if (!normEx) continue;
    if (normEx === normEn || normEx === normTr) return true;
    if (normEn.length >= 12 && computeTrigramSimilarity(normEn, normEx) >= 0.58) return true;
    if (normTr.length >= 12 && computeTrigramSimilarity(normTr, normEx) >= 0.58) return true;
  }

  for (const existingSum of baseline.summaries || []) {
    const normEx = normalizeDedupText(existingSum);
    if (!normEx || normEx.length < 24) continue;
    if (normSumEn.length >= 24 && computeTrigramSimilarity(normSumEn, normEx) >= 0.68) return true;
    if (normSumTr.length >= 24 && computeTrigramSimilarity(normSumTr, normEx) >= 0.68) return true;
  }

  return false;
}

function normalizeSlug(rawSlug, titleEn) {
  const base = (rawSlug || titleEn || `fact-${Date.now()}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || `scrolly-fact-${Date.now()}`;
}

function getGenerationToken() {
  return String(
    process.env.GEMINI_API_KEY || process.env.AI_API_KEY || process.env.OPENAI_API_KEY || ''
  ).trim();
}

function isRootOrGenericUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return (
      cleanPath === '' ||
      cleanPath === '/en' ||
      cleanPath === '/tr' ||
      cleanPath === '/index.html' ||
      cleanPath === '/index.php' ||
      cleanPath === '/home' ||
      cleanPath === '/home.html'
    );
  } catch {
    return true;
  }
}

export async function verifyPrimarySourceUrl(urlStr) {
  if (isRootOrGenericUrl(urlStr)) {
    return { ok: false, reason: 'root-or-invalid-url' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_VERIFY_TIMEOUT_MS);
  const headers = {
    'User-Agent': 'ScrollyFactVerifier/1.0 (+https://scrolly.live)',
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  };

  try {
    let res = await fetch(urlStr, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await fetch(urlStr, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers,
      });
    }
    if (res.status >= 200 && res.status < 400) {
      const finalUrl = String(res.url || urlStr).trim();
      if (isRootOrGenericUrl(finalUrl)) {
        return { ok: false, reason: 'root-or-invalid-url-after-redirect', status: res.status, finalUrl };
      }
      return { ok: true, status: res.status, finalUrl };
    }
    return { ok: false, reason: `http-${res.status}`, status: res.status };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'network-error' };
  } finally {
    clearTimeout(timer);
  }
}

// =========================================================================
// Postgres Schema, Row Limit Guard & Least-Populated Round-Robin
// =========================================================================

async function loadSeedFactsFromDisk() {
  const all = [];
  for (const cat of ALL_CATEGORIES) {
    const file = `${cat}.json`;
    const publicPath = path.join(ROOT_DIR, 'public', 'data', 'facts', file);
    const dataPath = path.join(ROOT_DIR, 'data', 'facts', file);
    let raw;
    try {
      raw = await fs.readFile(publicPath, 'utf8');
    } catch {
      try {
        raw = await fs.readFile(dataPath, 'utf8');
      } catch {
        raw = null;
      }
    }
    if (!raw) continue;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) all.push(...parsed);
  }
  return all;
}

async function ensureSchemaAndSeed(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS facts (
      id SERIAL PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      title_tr TEXT,
      title_en TEXT,
      summary_tr TEXT,
      summary_en TEXT,
      detail_tr TEXT,
      detail_en TEXT,
      question_tr TEXT,
      question_en TEXT,
      unit_tr TEXT,
      unit_en TEXT,
      min_val NUMERIC,
      max_val NUMERIC,
      answer_val NUMERIC,
      sketch_type TEXT,
      visual_query TEXT,
      gif_url TEXT,
      gif_query TEXT,
      quiz_tr JSONB,
      quiz_en JSONB,
      source_name TEXT,
      source_url TEXT,
      likes_count INT DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    ALTER TABLE facts
      ADD COLUMN IF NOT EXISTS visual_query TEXT,
      ADD COLUMN IF NOT EXISTS gif_url TEXT,
      ADD COLUMN IF NOT EXISTS gif_query TEXT,
      ADD COLUMN IF NOT EXISTS quiz_tr JSONB,
      ADD COLUMN IF NOT EXISTS quiz_en JSONB,
      ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif',
      ADD COLUMN IF NOT EXISTS media_source TEXT,
      ADD COLUMN IF NOT EXISTS media_credit TEXT,
      ADD COLUMN IF NOT EXISTS poster_url TEXT,
      ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT 'fact',
      ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified',
      ADD COLUMN IF NOT EXISTS related_slugs TEXT[] DEFAULT '{}'::text[],
      ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS guess_histogram JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS myth_fact_payload JSONB,
      ADD COLUMN IF NOT EXISTS timeline_payload JSONB,
      ADD COLUMN IF NOT EXISTS series_slug TEXT;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS vocabulary_cards (
      id TEXT PRIMARY KEY,
      word TEXT NOT NULL,
      phonetic TEXT DEFAULT '',
      part_of_speech TEXT DEFAULT '',
      cefr_level TEXT DEFAULT 'B2',
      synonyms JSONB DEFAULT '[]'::jsonb,
      meaning_tr TEXT NOT NULL,
      definition_en TEXT NOT NULL,
      example_en TEXT NOT NULL,
      example_tr TEXT NOT NULL,
      quiz_options JSONB NOT NULL,
      correct_index INT NOT NULL DEFAULT 0,
      gif_url TEXT,
      gif_query TEXT,
      target_lang TEXT NOT NULL DEFAULT 'en',
      native_lang TEXT NOT NULL DEFAULT 'tr',
      romanization TEXT,
      exam_tags TEXT[] DEFAULT '{}'::text[],
      nuance_native TEXT,
      media_provider TEXT,
      media_mp4_url TEXT,
      media_poster_url TEXT,
      media_aspect_ratio TEXT,
      media_alternatives JSONB DEFAULT '[]'::jsonb,
      visual_intent_queries JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    ALTER TABLE vocabulary_cards
      ADD COLUMN IF NOT EXISTS gif_url TEXT,
      ADD COLUMN IF NOT EXISTS gif_query TEXT,
      ADD COLUMN IF NOT EXISTS cefr_level TEXT DEFAULT 'B2',
      ADD COLUMN IF NOT EXISTS synonyms JSONB DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif',
      ADD COLUMN IF NOT EXISTS media_source TEXT,
      ADD COLUMN IF NOT EXISTS media_credit TEXT,
      ADD COLUMN IF NOT EXISTS poster_url TEXT,
      ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'en',
      ADD COLUMN IF NOT EXISTS native_lang TEXT NOT NULL DEFAULT 'tr',
      ADD COLUMN IF NOT EXISTS romanization TEXT,
      ADD COLUMN IF NOT EXISTS exam_tags TEXT[] DEFAULT '{}'::text[],
      ADD COLUMN IF NOT EXISTS nuance_native TEXT,
      ADD COLUMN IF NOT EXISTS media_provider TEXT,
      ADD COLUMN IF NOT EXISTS media_mp4_url TEXT,
      ADD COLUMN IF NOT EXISTS media_poster_url TEXT,
      ADD COLUMN IF NOT EXISTS media_aspect_ratio TEXT,
      ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;
  `);

  await pool.query(`
    DO $$
    DECLARE
      con_name TEXT;
      idx_name TEXT;
    BEGIN
      FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'vocabulary_cards'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'word'
          )
      LOOP
        EXECUTE format('ALTER TABLE public.vocabulary_cards DROP CONSTRAINT IF EXISTS %I', con_name);
      END LOOP;

      FOR idx_name IN
        SELECT i.relname
        FROM pg_index ix
        JOIN pg_class i ON i.oid = ix.indexrelid
        JOIN pg_class t ON t.oid = ix.indrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'vocabulary_cards'
          AND ix.indisunique = TRUE
          AND ix.indisprimary = FALSE
          AND ix.indnatts = 1
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = t.oid AND a.attnum = ix.indkey[0] AND a.attname = 'word'
          )
          AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.oid)
      LOOP
        EXECUTE format('DROP INDEX IF EXISTS public.%I', idx_name);
      END LOOP;
    END $$;
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vocabulary_cards_word_pair
      ON vocabulary_cards (word, target_lang, native_lang);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scheduler_state (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      last_card_generation_at TIMESTAMPTZ,
      last_card_attempt_at TIMESTAMPTZ,
      last_card_failure_at TIMESTAMPTZ,
      gif_hour_window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      gif_requests_in_window INTEGER NOT NULL DEFAULT 0,
      is_generating_cards BOOLEAN NOT NULL DEFAULT FALSE,
      is_matching_gifs BOOLEAN NOT NULL DEFAULT FALSE,
      card_lock_started_at TIMESTAMPTZ,
      card_lock_owner TEXT,
      gif_lock_started_at TIMESTAMPTZ,
      gif_lock_owner TEXT,
      provider_state JSONB DEFAULT '{}'::jsonb,
      db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
      db_row_guard_notified_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    ALTER TABLE scheduler_state
      ADD COLUMN IF NOT EXISTS provider_state JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS db_row_guard_notified_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS card_lock_owner TEXT,
      ADD COLUMN IF NOT EXISTS gif_lock_owner TEXT,
      ADD COLUMN IF NOT EXISTS last_card_attempt_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_card_failure_at TIMESTAMPTZ;
  `);

  await pool.query(`
    INSERT INTO scheduler_state (
      id, gif_hour_window_start, gif_requests_in_window, is_generating_cards, is_matching_gifs
    ) VALUES (1, NOW(), 0, FALSE, FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);

  const countRes = await pool.query('SELECT COUNT(*)::INT AS count FROM facts');
  if ((countRes.rows[0]?.count ?? 0) === 0) {
    const seedFacts = await loadSeedFactsFromDisk();
    for (let idx = 0; idx < seedFacts.length; idx += 1) {
      const fact = seedFacts[idx];
      const slug = fact.slug || fact.en?.slug || fact.tr?.slug || fact.id;
      const guessTr = fact.tr?.guessChallenge;
      const guessEn = fact.en?.guessChallenge;
      const minVal = typeof guessEn?.min === 'number' ? guessEn.min : 0;
      const maxVal = typeof guessEn?.max === 'number' ? guessEn.max : 100;
      const answerVal =
        typeof guessEn?.correctValue === 'number' ? guessEn.correctValue : guessEn?.type === 'binary' ? 1 : 50;
      await pool.query(
        `INSERT INTO facts (
          slug, category, title_tr, title_en, summary_tr, summary_en,
          detail_tr, detail_en, question_tr, question_en,
          unit_tr, unit_en, min_val, max_val, answer_val,
          sketch_type, visual_query, gif_query, quiz_tr, quiz_en,
          source_name, source_url, likes_count, created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13, $14, $15,
          $16, $17, $18, $19::jsonb, $20::jsonb,
          $21, $22, 0, NOW() - ($23 * INTERVAL '1 second')
        ) ON CONFLICT (slug) DO NOTHING`,
        [
          slug,
          fact.category,
          fact.tr?.title ?? '',
          fact.en?.title ?? '',
          fact.tr?.factText ?? '',
          fact.en?.factText ?? '',
          fact.tr?.deepDiveDetail ?? '',
          fact.en?.deepDiveDetail ?? '',
          guessTr?.prompt || fact.tr?.quiz?.question || fact.tr?.title || '',
          guessEn?.prompt || fact.en?.quiz?.question || fact.en?.title || '',
          guessTr?.unit || '',
          guessEn?.unit || '',
          minVal,
          maxVal,
          answerVal,
          fact.id,
          fact.visualQuery || null,
          fact.gifQuery || fact.visualQuery || null,
          fact.tr?.quiz ? JSON.stringify(fact.tr.quiz) : null,
          fact.en?.quiz ? JSON.stringify(fact.en.quiz) : null,
          fact.en?.sourceName || fact.sourceName || fact.en?.sourceHint || '',
          fact.en?.sourceUrl || fact.sourceUrl || '',
          idx + 1,
        ]
      );
    }
    console.log(`[generateFacts] Seeded ${seedFacts.length} initial facts into empty Postgres table.`);
  }
}

export async function checkPostgresRowLimitGuard(pool) {
  const maxDbRows = clampInt(process.env.MAX_DB_ROWS, MAX_DB_ROWS_DEFAULT, 100, 10_000_000);
  const statRes = await pool.query(
    `SELECT COALESCE(SUM(n_live_tup), 0)::BIGINT AS total_live_rows
     FROM pg_stat_user_tables
     WHERE schemaname = 'public'`
  );
  const totalLiveRows = Math.max(0, Number(statRes.rows[0]?.total_live_rows ?? 0));
  const ratio = maxDbRows > 0 ? totalLiveRows / maxDbRows : 0;

  if (ratio >= DB_ROW_GUARD_THRESHOLD) {
    const stateRes = await pool.query(
      `UPDATE scheduler_state
       SET db_row_guard_paused = TRUE,
           updated_at = NOW()
       WHERE id = 1
       RETURNING db_row_guard_notified_at`
    );
    const alreadyNotified = Boolean(stateRes.rows[0]?.db_row_guard_notified_at);
    let alertSent = false;
    const resendKey = String(process.env.RESEND_API_KEY || '').trim();
    const toEmail = String(
      process.env.CONTACT_RECEIVER_EMAIL || process.env.CONTACT_RECIPIENT_EMAIL || 'contact@scrolly.live'
    ).trim();
    const fromEmail = String(process.env.EMAIL_FROM || 'Scrolly <no-reply@scrolly.live>')
      .trim()
      .replace(/^["']|["']$/g, '');

    if (!alreadyNotified && resendKey && toEmail) {
      const pct = (ratio * 100).toFixed(1);
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: `[Scrolly Alert] Postgres Row Guard Paused (${pct}% of ${maxDbRows})`,
            text: `Live rows: ${totalLiveRows} / ${maxDbRows} (${pct}%). Hourly generation paused.`,
            html: `<p><strong>Scrolly Postgres Row Limit Safety Guard</strong> paused generation cleanly at <strong>${totalLiveRows} / ${maxDbRows} (${pct}%)</strong> live rows.</p>`,
          }),
          signal: AbortSignal.timeout(8000),
        });
        alertSent = res.ok;
        if (alertSent) {
          await pool.query(
            `UPDATE scheduler_state SET db_row_guard_notified_at = NOW(), updated_at = NOW() WHERE id = 1 AND db_row_guard_notified_at IS NULL`
          );
        }
      } catch (err) {
        console.warn('[generateFacts] Resend row guard alert failed:', err instanceof Error ? err.message : err);
      }
    }

    return { paused: true, totalLiveRows, maxDbRows, ratio, alertSent };
  }

  await pool.query(
    `UPDATE scheduler_state
     SET db_row_guard_paused = FALSE,
         db_row_guard_notified_at = NULL,
         updated_at = NOW()
     WHERE id = 1 AND (db_row_guard_paused = TRUE OR db_row_guard_notified_at IS NOT NULL)`
  );
  return { paused: false, totalLiveRows, maxDbRows, ratio, alertSent: false };
}

export async function selectLeastPopulatedCategories(pool, count) {
  const safeCount = Math.max(0, Math.min(ALL_CATEGORIES.length, count));
  if (safeCount === 0) return [];
  const counts = new Map(ALL_CATEGORIES.map((c) => [c, 0]));
  try {
    const res = await pool.query(`SELECT category, COUNT(*)::INT AS count FROM facts GROUP BY category`);
    for (const r of res.rows) {
      if (VALID_CATEGORIES.has(r.category)) counts.set(r.category, Number(r.count ?? 0));
    }
  } catch {
    // fallback to zero counts
  }
  const hourRotation = new Date().getUTCHours() % ALL_CATEGORIES.length;
  const ranked = ALL_CATEGORIES.map((cat, idx) => ({
    cat,
    count: counts.get(cat) ?? 0,
    tieOrder: (idx - hourRotation + ALL_CATEGORIES.length) % ALL_CATEGORIES.length,
  }));
  ranked.sort((a, b) => a.count - b.count || a.tieOrder - b.tieOrder);
  return ranked.slice(0, safeCount).map((r) => r.cat);
}

export async function selectLeastPopulatedLanguagePairs(pool, count) {
  const safeCount = Math.max(0, Math.min(8, count));
  if (safeCount === 0) return [];

  const catalog = [];
  const seen = new Set();
  for (const [nativeLang, targetLang] of PRIORITY_LANGUAGE_PAIRS) {
    const key = `${nativeLang}->${targetLang}`;
    if (!seen.has(key)) {
      seen.add(key);
      catalog.push({ nativeLang, targetLang });
    }
  }
  for (const n of ENABLED_LANGS) {
    for (const t of ENABLED_LANGS) {
      if (n.code === t.code) continue;
      const key = `${n.code}->${t.code}`;
      if (!seen.has(key)) {
        seen.add(key);
        catalog.push({ nativeLang: n.code, targetLang: t.code });
      }
    }
  }

  const counts = new Map();
  try {
    const res = await pool.query(
      `SELECT LOWER(COALESCE(native_lang, 'tr')) AS native_lang,
              LOWER(COALESCE(target_lang, 'en')) AS target_lang,
              COUNT(*)::INT AS count
       FROM vocabulary_cards
       GROUP BY 1, 2`
    );
    for (const r of res.rows) {
      counts.set(`${r.native_lang}->${r.target_lang}`, Number(r.count ?? 0));
    }
  } catch {
    // fallback to zero counts
  }

  const hourRotation = new Date().getUTCHours();
  const priorityKeys = new Set(PRIORITY_LANGUAGE_PAIRS.map(([n, t]) => `${n}->${t}`));
  const ranked = catalog.map((pair, idx) => ({
    ...pair,
    count: counts.get(`${pair.nativeLang}->${pair.targetLang}`) ?? 0,
    isPriority: priorityKeys.has(`${pair.nativeLang}->${pair.targetLang}`),
    tieOrder: (idx + hourRotation) % catalog.length,
  }));
  ranked.sort((a, b) => {
    const aEmpty = a.count === 0 ? 0 : 1;
    const bEmpty = b.count === 0 ? 0 : 1;
    if (aEmpty !== bEmpty) return aEmpty - bEmpty;
    if (a.count === 0 && b.count === 0 && a.isPriority !== b.isPriority) {
      return a.isPriority ? -1 : 1;
    }
    if (a.count !== b.count) return a.count - b.count;
    if (a.isPriority !== b.isPriority) return a.isPriority ? -1 : 1;
    return a.tieOrder - b.tieOrder;
  });

  const cefrCycle = ['B1', 'B2', 'A2', 'C1'];
  return ranked.slice(0, safeCount).map((p, idx) => ({
    nativeLang: p.nativeLang,
    targetLang: p.targetLang,
    cefrLevel: cefrCycle[(hourRotation + idx) % cefrCycle.length],
  }));
}

function createSchedulerLockOwnerToken(scope = 'cards') {
  const dyno = String(process.env.DYNO || 'scheduler').trim();
  return `${dyno}:${process.pid}:${scope}:${randomUUID()}`;
}

async function acquireCardGenerationLock(pool, ownerToken = createSchedulerLockOwnerToken('cards'), options = {}) {
  const force = Boolean(options?.force);
  const cooldownMinutes = clampInt(
    options?.failureCooldownMinutes,
    CARD_FAILURE_COOLDOWN_MINUTES,
    1,
    240
  );
  try {
    const res = await pool.query(
      `UPDATE scheduler_state
       SET is_generating_cards = TRUE,
           card_lock_started_at = NOW(),
           card_lock_owner = $1,
           last_card_attempt_at = NOW(),
           updated_at = NOW()
       WHERE id = 1
         AND (
           is_generating_cards = FALSE
           OR card_lock_started_at IS NULL
           OR card_lock_started_at <= NOW() - INTERVAL '15 minutes'
         )
         AND (
           $2::boolean = TRUE
           OR last_card_generation_at IS NULL
           OR last_card_generation_at <= NOW() - INTERVAL '50 minutes'
         )
         AND (
           last_card_failure_at IS NULL
           OR last_card_failure_at <= NOW() - ($3::int * INTERVAL '1 minute')
         )
       RETURNING id, card_lock_owner`,
      [ownerToken, force, cooldownMinutes]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    console.warn(
      '[generateFacts] Failed acquiring card generation lock:',
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

async function releaseCardGenerationLock(pool, ownerToken, markRun = false) {
  if (!ownerToken) return;
  try {
    await pool.query(
      `UPDATE scheduler_state
       SET is_generating_cards = FALSE,
           card_lock_started_at = NULL,
           card_lock_owner = NULL,
           last_card_generation_at = CASE WHEN $2::boolean = TRUE THEN NOW() ELSE last_card_generation_at END,
           last_card_failure_at = CASE WHEN $2::boolean = TRUE THEN NULL ELSE NOW() END,
           updated_at = NOW()
       WHERE id = 1
         AND card_lock_owner = $1`,
      [ownerToken, Boolean(markRun)]
    );
  } catch (err) {
    console.warn(
      '[generateFacts] Failed releasing card generation lock:',
      err instanceof Error ? err.message : err
    );
  }
}

async function acquireGifMatchingLock(pool, ownerToken = createSchedulerLockOwnerToken('gif')) {
  try {
    const res = await pool.query(
      `UPDATE scheduler_state
       SET is_matching_gifs = TRUE,
           gif_lock_started_at = NOW(),
           gif_lock_owner = $1,
           updated_at = NOW()
       WHERE id = 1
         AND (
           is_matching_gifs = FALSE
           OR gif_lock_started_at IS NULL
           OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes'
         )
       RETURNING id, gif_lock_owner`,
      [ownerToken]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    console.warn(
      '[generateFacts] Failed acquiring GIF matching lock:',
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

async function releaseGifMatchingLock(pool, ownerToken) {
  if (!ownerToken) return;
  try {
    await pool.query(
      `UPDATE scheduler_state
       SET is_matching_gifs = FALSE,
           gif_lock_started_at = NULL,
           gif_lock_owner = NULL,
           updated_at = NOW()
       WHERE id = 1
         AND gif_lock_owner = $1`,
      [ownerToken]
    );
  } catch (err) {
    console.warn(
      '[generateFacts] Failed releasing GIF matching lock:',
      err instanceof Error ? err.message : err
    );
  }
}

// =========================================================================
// Validation, Prompting & Gemini Calls
// =========================================================================

async function validateGeneratedFact(item, existingSlugs, existingTitlesEn, options = {}) {
  const { skipUrlFetch = false } = options;
  if (!item || typeof item !== 'object') return null;

  const category = String(item.category || '').trim().toLowerCase();
  if (!VALID_CATEGORIES.has(category)) return null;

  const titleTr = String(item.title_tr || '').trim();
  const titleEn = String(item.title_en || '').trim();
  const summaryTr = String(item.summary_tr || '').trim();
  const summaryEn = String(item.summary_en || '').trim();
  const detailTr = String(item.detail_tr || '').trim();
  const detailEn = String(item.detail_en || '').trim();
  const questionTr = String(item.question_tr || '').trim();
  const questionEn = String(item.question_en || '').trim();
  const sourceName = String(item.source_name || '').trim();
  const sourceUrl = String(item.source_url || '').trim();

  if (
    !titleTr || !titleEn || !summaryTr || !summaryEn ||
    !detailTr || !detailEn || !questionTr || !questionEn ||
    !sourceName || !/^https:\/\/[^\s]+$/i.test(sourceUrl)
  ) {
    return null;
  }

  if (existingTitlesEn.has(titleEn.toLowerCase()) || isBannedCliche(item)) {
    return null;
  }

  let slug = normalizeSlug(item.slug, titleEn);
  if (existingSlugs.has(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const rawMin = Number(item.min_val);
  const rawMax = Number(item.max_val);
  const rawAnswer = Number(item.answer_val);
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || !Number.isFinite(rawAnswer)) return null;
  const minVal = Math.min(rawMin, rawMax);
  const maxVal = rawMax <= minVal ? minVal + 10 : rawMax;
  const answerVal = Math.min(maxVal, Math.max(minVal, rawAnswer));

  const sketchTypeRaw = String(item.sketch_type || '').trim().toLowerCase();
  const sketchType =
    VALID_SKETCH_TYPES.has(sketchTypeRaw) || SKETCH_ID_PATTERN.test(sketchTypeRaw)
      ? sketchTypeRaw
      : 'atom';

  if (isRootOrGenericUrl(sourceUrl)) return null;
  const sourceCheck = skipUrlFetch
    ? { ok: true, finalUrl: sourceUrl }
    : await verifyPrimarySourceUrl(sourceUrl);
  if (!sourceCheck.ok) return null;

  const verifiedSourceUrl = String(sourceCheck.finalUrl || sourceUrl).trim();
  if (isRootOrGenericUrl(verifiedSourceUrl)) return null;

  const rawVisuals = item.visualIntentQueries && typeof item.visualIntentQueries === 'object'
    ? item.visualIntentQueries
    : {};
  const visualIntentQueries = buildVisualIntentQueriesMjs({
    visualQuery: rawVisuals.cinematicQuery || item.visualQuery || item.visual_query || '',
    gifQuery: rawVisuals.actionQuery || '',
    titleEn,
    summaryEn,
    category,
  });

  const normalizeQuizObj = (qObj, fallbackExplanation) => {
    if (
      qObj &&
      typeof qObj === 'object' &&
      typeof qObj.question === 'string' &&
      qObj.question.trim().length > 0 &&
      Array.isArray(qObj.options) &&
      qObj.options.length === 3 &&
      (qObj.correctIndex === 0 || qObj.correctIndex === 1 || qObj.correctIndex === 2)
    ) {
      const opts = qObj.options.map((o) => String(o).trim());
      if (new Set(opts.map((o) => o.toLowerCase())).size !== 3 || opts.some((o) => !o)) return null;
      if (opts.every((o) => /^[\d.,%+\-\s]+$/.test(o))) return null;
      return {
        question: qObj.question.trim(),
        options: opts,
        correctIndex: qObj.correctIndex,
        explanation: String(qObj.explanation || '').trim() || fallbackExplanation,
      };
    }
    return null;
  };

  return {
    slug,
    category,
    title_tr: titleTr,
    title_en: titleEn,
    summary_tr: summaryTr,
    summary_en: summaryEn,
    detail_tr: detailTr,
    detail_en: detailEn,
    question_tr: questionTr,
    question_en: questionEn,
    unit_tr: String(item.unit_tr || '').trim(),
    unit_en: String(item.unit_en || '').trim(),
    min_val: minVal,
    max_val: maxVal,
    answer_val: answerVal,
    sketch_type: sketchType,
    visual_query: visualIntentQueries.cinematicQuery,
    visual_intent_queries: visualIntentQueries,
    quiz_tr: normalizeQuizObj(item.quiz_tr, detailTr),
    quiz_en: normalizeQuizObj(item.quiz_en, detailEn),
    source_name: sourceName,
    source_url: verifiedSourceUrl,
    verification_status: 'verified',
  };
}

function validateVocabularyCard(raw, existingWords, pairMeta = { nativeLang: 'tr', targetLang: 'en' }) {
  if (!raw || typeof raw !== 'object') return null;
  const word = String(raw.word || '').trim();
  const phonetic = String(raw.phonetic || '').trim();
  const partOfSpeech = String(raw.partOfSpeech || '').trim();
  const meaningTr = String(raw.meaningTr || raw.meaningNative || '').trim();
  const definitionEn = String(raw.definitionEn || raw.definitionTarget || '').trim();
  const exampleEn = String(raw.exampleEn || raw.exampleTarget || '').trim();
  const exampleTr = String(raw.exampleTr || raw.exampleNative || '').trim();
  const quizOptions = Array.isArray(raw.quizOptions)
    ? raw.quizOptions.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
    : [];
  const correctIndex = Number(raw.correctIndex);

  if (!word || word.length < 2 || existingWords.has(word.toLowerCase())) return null;
  if (!phonetic.startsWith('/') || !phonetic.endsWith('/') || phonetic.includes('…')) return null;

  const targetLang = String(raw.targetLang || pairMeta.targetLang || 'en').trim().toLowerCase();
  const nativeLang = String(raw.nativeLang || pairMeta.nativeLang || 'tr').trim().toLowerCase();
  const targetInfo = ENABLED_LANG_MAP.get(targetLang);
  const romanization = typeof raw.romanization === 'string' ? raw.romanization.trim() : '';
  if (targetInfo?.needsRomanization && !romanization) return null;

  if (!['isim', 'sıfat', 'fiil', 'zarf', 'edat'].includes(partOfSpeech)) return null;
  if (!meaningTr || !definitionEn || !exampleEn || !exampleTr) return null;
  if ((quizOptions.length !== 3 && quizOptions.length !== 4) || new Set(quizOptions.map((o) => o.toLowerCase())).size !== quizOptions.length) {
    return null;
  }
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= quizOptions.length) {
    return null;
  }

  const rawCefr = String(raw.cefrLevel || 'B2').trim().toUpperCase();
  const cefrLevel = /^(A1|A2|B1|B2|C1|C2|B1\/B2|B2\/C1)$/.test(rawCefr) ? rawCefr : 'B2';

  const seenSyns = new Set([word.toLowerCase()]);
  const synonyms = [];
  if (Array.isArray(raw.synonyms)) {
    for (const s of raw.synonyms) {
      const cleaned = String(s || '').trim().slice(0, 40);
      if (cleaned && !seenSyns.has(cleaned.toLowerCase())) {
        seenSyns.add(cleaned.toLowerCase());
        synonyms.push(cleaned);
        if (synonyms.length >= 3) break;
      }
    }
  }

  const examTags = Array.isArray(raw.examTags) && raw.examTags.length > 0
    ? raw.examTags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 4)
    : (targetInfo?.examTags || ['B1', 'B2']).slice(0, 2);

  const rawVisuals = raw.visualIntentQueries && typeof raw.visualIntentQueries === 'object'
    ? raw.visualIntentQueries
    : {};
  const visualIntentQueries = buildVisualIntentQueriesMjs({
    gifQuery: rawVisuals.actionQuery || raw.gifQuery || '',
    visualQuery: rawVisuals.cinematicQuery || '',
    summaryEn: definitionEn,
    word: targetLang === 'en' ? word : '',
  });

  const slugWord = word
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'word';

  return {
    id: `vocab-${targetLang}-${nativeLang}-${slugWord}-${Date.now().toString(36).slice(-5)}`,
    category: 'vocabulary',
    word,
    phonetic,
    partOfSpeech,
    cefrLevel,
    synonyms,
    targetLang,
    nativeLang,
    romanization: romanization || null,
    examTags,
    nuanceNative: String(raw.nuanceNative || meaningTr).trim(),
    meaningTr,
    definitionEn,
    exampleEn,
    exampleTr,
    quizOptions,
    correctIndex,
    gifQuery: visualIntentQueries.actionQuery,
    visualIntentQueries,
    gifUrl: String(raw.gifUrl || '').startsWith('https://') ? raw.gifUrl : '',
  };
}

function buildPrompts(existingTitlesEn, topEngaged, batchOptions = {}) {
  const factsCount = Math.max(0, Number(batchOptions.factsCount ?? 1));
  const vocabCount = Math.max(0, Number(batchOptions.vocabCount ?? 2));
  const targetCategories =
    Array.isArray(batchOptions.targetCategories) && batchOptions.targetCategories.length > 0
      ? batchOptions.targetCategories
      : ['science'];
  const targetPairs = Array.isArray(batchOptions.targetPairs) ? batchOptions.targetPairs : [];
  const recentTitlesSample = Array.from(existingTitlesEn).slice(-80);
  const existingVocabSample = Array.from(batchOptions.existingVocabWords || []).slice(-80);

  const systemPrompt = `You are the chief scientific & linguistic editor for Scrolly (scrolly.live).
Generate strictly valid JSON matching the exact schema requested.
Every fact MUST be verifiable and cite a REAL deep primary https:// URL (NEVER a root homepage).
KRİTİK SPOILER KURALI: Hızlı Tahmin kartı başlığı (title_tr / title_en) ve 1 cümlelik özet ipucu kesinlikle answer_val sayısını (veya bunun bin/milyon çarpımını, noktalı/virgüllü biçimlerini) İÇEREMEZ; merak uyandıran soru veya etki odaklı başlık yaz. (Never leak answer_val or its scaled/formatted number in title_tr or title_en.)
STRICT ANTI-CLICHÉ BAN LIST: neutron star teaspoon, Neptune/Uranus diamond rain, grey flamingos, octopus 3 hearts, Egyptian tomb honey, Eiffel Tower summer growth, banana berries/radioactivity, sharks older than trees.`;

  const vocabBlock =
    vocabCount > 0
      ? `\n\nInclude "vocabulary" array with ${vocabCount} card(s) for these exact language pairs: ${JSON.stringify(targetPairs)}.
Existing words to avoid: ${existingVocabSample.join(', ') || 'none'}.
Each vocabulary item MUST have:
- "targetLang", "nativeLang", "cefrLevel", "word", "phonetic" (IPA in /.../), "romanization" (required if ja/ko/ar/ru/zh, else null), "partOfSpeech" ("isim"|"sıfat"|"fiil"|"zarf"|"edat"), "synonyms" (array of 2), "examTags" (array of 1-3), "nuanceNative" (1 line in nativeLang), "meaningTr" (meaning in nativeLang), "definitionEn" (definition in targetLang), "exampleEn" (sentence in targetLang containing word), "exampleTr" (translation in nativeLang), "quizOptions" (3-4 options in nativeLang), "correctIndex" (0-based), "visualIntentQueries": { "emotionQuery", "actionQuery", "cinematicQuery" } (concrete English words only).`
      : `\n\nInclude "vocabulary": [].`;

  const factsBlock =
    factsCount > 0
      ? `Create ${factsCount} bilingual (TR & EN) micro-fact card(s) for categories: ${targetCategories.join(', ')}.
Avoid existing titles: ${recentTitlesSample.join(' | ') || 'none'}.
Return "facts" array where each item has: slug, category, title_tr (MUST NOT contain answer_val number or its scaled/formatted equivalent — write a curiosity/impact headline), title_en (MUST NOT contain answer_val number), summary_tr, summary_en, detail_tr, detail_en, question_tr, question_en, unit_tr, unit_en, min_val, max_val, answer_val, sketch_type, visual_query, visualIntentQueries: { emotionQuery, actionQuery, cinematicQuery }, quiz_tr, quiz_en, source_name, source_url (deep https:// URL).`
      : `Include "facts": [].`;

  const userPrompt = `${factsBlock}${vocabBlock}`;
  return { systemPrompt, userPrompt };
}

function extractJsonCandidate(rawText) {
  const input = String(rawText || '').trim();
  if (!input) return null;
  const stripped = input.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(stripped);
  } catch {
    // fallback scan
  }
  const firstBrace = input.indexOf('{');
  const lastBrace = input.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(input.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function extractGroundedWebUrls(candidate) {
  const chunks = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
    ? candidate.groundingMetadata.groundingChunks
    : [];
  const urls = [];
  for (const c of chunks) {
    const uri = c?.web?.uri || c?.web?.url;
    if (typeof uri === 'string' && /^https:\/\//i.test(uri.trim()) && !isRootOrGenericUrl(uri.trim())) {
      if (!urls.includes(uri.trim())) urls.push(uri.trim());
    }
  }
  return urls;
}

async function requestNativeGemini({ modelName, token, systemPrompt, userPrompt, useSearch }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const postOnce = async (withSearch, withJsonMime) => {
    const generationConfig = { temperature: 0.65, maxOutputTokens: 16384 };
    if (withJsonMime) generationConfig.responseMimeType = 'application/json';
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    };
    if (withSearch) body.tools = [{ google_search: {} }];
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-goog-api-key': token,
      },
      signal: AbortSignal.timeout(GEMINI_FETCH_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
    const rawText = (await response.text()).trim();
    return { response, rawText };
  };

  let { response, rawText } = await postOnce(Boolean(useSearch), !useSearch);
  if (!response.ok && useSearch && /google_search|tools|Tool/i.test(rawText)) {
    ({ response, rawText } = await postOnce(false, true));
  }

  let data;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }
  let candidate = data?.candidates?.[0];
  let contentText = (candidate?.content?.parts || [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
  let parsedPayload = extractJsonCandidate(contentText);

  if (response.ok && !parsedPayload) {
    ({ response, rawText } = await postOnce(false, true));
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    candidate = data?.candidates?.[0];
    contentText = (candidate?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n')
      .trim();
    parsedPayload = extractJsonCandidate(contentText);
  }

  return {
    ok: response.ok,
    status: response.status,
    rawText,
    parsedPayload,
    groundedUrls: extractGroundedWebUrls(candidate),
  };
}

async function requestOpenAICompat({ endpoint, modelName, token, systemPrompt, userPrompt }) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(GEMINI_FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      model: modelName,
      response_format: { type: 'json_object' },
      temperature: 0.65,
      max_tokens: 16384,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  const rawText = (await response.text()).trim();
  const data = rawText ? JSON.parse(rawText) : null;
  const contentText = String(data?.choices?.[0]?.message?.content || '').trim();
  return {
    ok: response.ok,
    status: response.status,
    rawText,
    parsedPayload: extractJsonCandidate(contentText),
    groundedUrls: [],
  };
}

async function fetchGeneratedFactsFromModel(existingTitlesEn, topEngaged, batchOptions = {}) {
  const token = getGenerationToken();
  if (!token) throw new Error('Missing GEMINI_API_KEY, AI_API_KEY, or OPENAI_API_KEY.');

  const { systemPrompt, userPrompt } = buildPrompts(existingTitlesEn, topEngaged, batchOptions);
  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || CUSTOM_AI_MODELS_ENDPOINT).trim();
  const modelCandidates = getGeminiModelCandidates();
  const useSearch = Number(batchOptions.factsCount ?? 0) > 0;

  let lastError = 'unknown failure';
  for (const modelName of modelCandidates) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const res = customEndpoint
          ? await requestOpenAICompat({ endpoint: customEndpoint, modelName, token, systemPrompt, userPrompt })
          : await requestNativeGemini({ modelName, token, systemPrompt, userPrompt, useSearch });

        if (res.ok && res.parsedPayload) {
          const factsArr = Array.isArray(res.parsedPayload.facts) ? res.parsedPayload.facts : [];
          const vocabArr = Array.isArray(res.parsedPayload.vocabulary) ? res.parsedPayload.vocabulary : [];
          const groundedUrls = res.groundedUrls || [];
          const factsWithGrounding = factsArr.map((f) => {
            if (!f || typeof f !== 'object') return f;
            const url = String(f.source_url || '').trim();
            if (url && !isRootOrGenericUrl(url)) return f;
            return groundedUrls[0] ? { ...f, source_url: groundedUrls[0] } : f;
          });
          return {
            model: modelName,
            facts: factsWithGrounding,
            vocabulary: vocabArr,
            groundedUrls,
          };
        }
        if (isGeminiModelNotFound(res.status, res.rawText)) {
          lastError = `model=${modelName} status=404_not_found`;
          break;
        }
        lastError = `model=${modelName} status=${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      if (attempt < 2) await sleep(600 * attempt);
    }
  }
  throw new Error(`Model generation failed: ${lastError}`);
}

function toFactCardSchema(clean, idx = 0) {
  const meta = CATEGORY_VISUAL_DEFAULTS[clean.category] ?? CATEGORY_VISUAL_DEFAULTS.science;
  const createdMs = Date.now() + idx;
  const id = `gen-${String(clean.slug || `fact-${createdMs}`).slice(0, 44)}`;
  const buildGuess = (prompt, unit) => ({
    type: 'slider',
    prompt,
    min: clean.min_val,
    max: clean.max_val,
    step: Number.isInteger(clean.min_val) && Number.isInteger(clean.max_val) && Number.isInteger(clean.answer_val) ? 1 : 0.1,
    unit: unit || '',
    correctValue: clean.answer_val,
  });

  return {
    id,
    slug: clean.slug,
    category: clean.category,
    accentColor: meta.accentColor,
    iconName: meta.iconName,
    emoji: meta.emoji,
    sketchType: clean.sketch_type,
    visualQuery: clean.visual_query,
    gifQuery: clean.visual_intent_queries?.actionQuery || clean.visual_query,
    ...(clean.gif_url ? { gifUrl: clean.gif_url } : {}),
    readingTimeSec: 18,
    sourceName: clean.source_name,
    sourceUrl: clean.source_url,
    createdAt: new Date(createdMs).toISOString(),
    tr: {
      slug: clean.slug,
      title: clean.title_tr,
      factText: clean.summary_tr,
      deepDiveDetail: clean.detail_tr,
      sourceHint: clean.source_name,
      sourceName: clean.source_name,
      sourceUrl: clean.source_url,
      quiz: clean.quiz_tr || {
        question: clean.question_tr,
        options: [clean.title_tr, clean.summary_tr, clean.source_name],
        correctIndex: 0,
        explanation: clean.detail_tr,
      },
      guessChallenge: buildGuess(clean.question_tr, clean.unit_tr),
    },
    en: {
      slug: clean.slug,
      title: clean.title_en,
      factText: clean.summary_en,
      deepDiveDetail: clean.detail_en,
      sourceHint: clean.source_name,
      sourceName: clean.source_name,
      sourceUrl: clean.source_url,
      quiz: clean.quiz_en || {
        question: clean.question_en,
        options: [clean.title_en, clean.summary_en, clean.source_name],
        correctIndex: 0,
        explanation: clean.detail_en,
      },
      guessChallenge: buildGuess(clean.question_en, clean.unit_en),
    },
  };
}

async function appendGeneratedFacts(cleanFacts, seedSlugs = new Set(), seedIds = new Set()) {
  if (!cleanFacts.length) return 0;
  const target = path.join(ROOT_DIR, 'data', 'factsGenerated.json');
  let existing = [];
  try {
    const raw = await fs.readFile(target, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) existing = parsed;
  } catch {
    existing = [];
  }
  const seenSlugs = new Set(seedSlugs);
  const seenIds = new Set(seedIds);
  let added = 0;
  for (let i = 0; i < cleanFacts.length; i += 1) {
    const card = toFactCardSchema(cleanFacts[i], i);
    if (seenSlugs.has(card.slug) || seenIds.has(card.id)) continue;
    seenSlugs.add(card.slug);
    seenIds.add(card.id);
    existing.push(card);
    added += 1;
  }
  await fs.writeFile(target, `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
  return added;
}

async function loadLocalBaselineState() {
  const seedFacts = await loadSeedFactsFromDisk();
  const existingSlugs = new Set();
  const existingIds = new Set();
  const existingTitles = [];
  const existingSummaries = [];
  const existingTitlesEn = new Set();

  for (const item of seedFacts) {
    if (item?.id) existingIds.add(String(item.id));
    for (const s of [item?.slug, item?.tr?.slug, item?.en?.slug]) {
      if (s) existingSlugs.add(String(s));
    }
    if (item?.en?.title) {
      existingTitles.push(item.en.title);
      existingTitlesEn.add(item.en.title.trim().toLowerCase());
    }
    if (item?.tr?.title) existingTitles.push(item.tr.title);
    if (item?.en?.factText) existingSummaries.push(item.en.factText);
    if (item?.tr?.factText) existingSummaries.push(item.tr.factText);
  }

  const seedVocabWords = new Set();
  try {
    const seedRaw = await fs.readFile(path.join(ROOT_DIR, 'data', 'vocabularyFacts.ts'), 'utf8');
    for (const match of seedRaw.matchAll(/word:\s*'([^']+)'/g)) {
      seedVocabWords.add(match[1].toLowerCase());
    }
  } catch {
    // ignore
  }

  return {
    seedFacts,
    existingSlugs,
    existingIds,
    existingTitles,
    existingSummaries,
    existingTitlesEn,
    seedVocabWords,
  };
}

// =========================================================================
// Offline Dry-Run & Production Main
// =========================================================================

async function runDryRun() {
  const baseline = await loadLocalBaselineState();
  const { VERIFIED_FACT_RESERVOIR, selectAutonomousSixFacts } = await import('./scientificFactReservoir.mjs');

  if (baseline.seedFacts.length === 0) {
    throw new Error('Dry-run failed: no seed facts loaded from public/data/facts/*.json');
  }

  const shardCats = new Set(baseline.seedFacts.map((f) => f.category));
  if (shardCats.size < ALL_CATEGORIES.length) {
    throw new Error(`Dry-run failed: expected ${ALL_CATEGORIES.length} seed categories, got ${shardCats.size}`);
  }

  const reservoirSample = selectAutonomousSixFacts(new Set(), new Set(), []);
  if (reservoirSample.length === 0) {
    throw new Error('Dry-run failed: empty reservoir sample');
  }

  const tempSlugs = new Set();
  const tempTitles = new Set();
  const validatedSampleCards = [];
  for (const candidate of reservoirSample) {
    const clean = await validateGeneratedFact(candidate, tempSlugs, tempTitles, { skipUrlFetch: true });
    if (!clean) {
      throw new Error(`Dry-run failed: reservoir item failed schema validation (${candidate.slug})`);
    }
    tempSlugs.add(clean.slug);
    tempTitles.add(clean.title_en.toLowerCase());
    validatedSampleCards.push(toFactCardSchema(clean));
  }

  // Verify trigram similarity deduplication
  const simSame = computeTrigramSimilarity(
    'Olympus Mons on Mars Towers Nearly Three Times Higher Than Everest',
    'Olympus Mons on Mars Rises Almost Three Times Higher Than Everest'
  );
  const simDiff = computeTrigramSimilarity(
    'Olympus Mons on Mars Towers Nearly Three Times Higher Than Everest',
    'Quantum Entanglement Across Kilometers of Optical Fiber'
  );
  if (simSame < 0.58 || simDiff >= 0.58) {
    throw new Error(`Dry-run failed: trigram dedup calibration unexpected (same=${simSame}, diff=${simDiff})`);
  }

  // Verify multilingual language card validation (non-Latin romanization + examTags)
  const vocabJa = validateVocabularyCard(
    {
      word: '木漏れ日',
      phonetic: '/komorebi/',
      romanization: 'komorebi',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      targetLang: 'ja',
      nativeLang: 'es',
      synonyms: ['陽光'],
      examTags: ['JLPT N2'],
      nuanceNative: 'Describe la luz del sol filtrándose entre las hojas.',
      meaningTr: 'luz del sol entre las hojas',
      definitionEn: '太陽光が木々の葉の間から差し込む様子。',
      exampleEn: '森の中で美しい木漏れ日を見た。',
      exampleTr: 'Vi una hermosa luz filtrada entre los árboles del bosque.',
      quizOptions: ['luz del sol entre las hojas', 'lluvia nocturna', 'niebla marina', 'viento frío'],
      correctIndex: 0,
    },
    new Set(),
    { nativeLang: 'es', targetLang: 'ja' }
  );
  if (!vocabJa || vocabJa.romanization !== 'komorebi' || vocabJa.targetLang !== 'ja' || vocabJa.nativeLang !== 'es') {
    throw new Error('Dry-run failed: multilingual language card validation rejected valid es->ja sample');
  }

  const limits = resolveHourlyLimits();
  const prompts = buildPrompts(baseline.existingTitlesEn, [], {
    factsCount: limits.factsLimit,
    vocabCount: limits.vocabLimit,
    targetCategories: ALL_CATEGORIES.slice(0, Math.max(1, limits.factsLimit)),
    targetPairs: [{ nativeLang: 'tr', targetLang: 'en', cefrLevel: 'B2' }],
    existingVocabWords: baseline.seedVocabWords,
  });
  if (!prompts.systemPrompt || !prompts.userPrompt) {
    throw new Error('Dry-run failed: empty prompt template');
  }

  const rowGuardThreshold = Math.floor(MAX_DB_ROWS_DEFAULT * DB_ROW_GUARD_THRESHOLD);
  console.log(
    `[generateFacts] Dry-run OK: categories=${shardCats.size}/${ALL_CATEGORIES.length}, seedFacts=${baseline.seedFacts.length}, reservoirTotal=${VERIFIED_FACT_RESERVOIR.length}, validatedSample=${validatedSampleCards.length}, hourlyLimits=${limits.factsLimit}f+${limits.vocabLimit}v, rowGuard85%=${rowGuardThreshold}/${MAX_DB_ROWS_DEFAULT}, trigramSim=${simSame.toFixed(2)}`
  );
}

async function main(options = {}) {
  const runStartedAt = Date.now();
  const dryRun = process.argv.includes('--dry-run');
  const force = Boolean(options?.force || process.argv.includes('--force'));
  const gifsOnly = Boolean(options?.gifsOnly || process.argv.includes('--gifs-only'));
  const cardOwnerToken = String(options?.ownerToken || createSchedulerLockOwnerToken('cards')).trim();
  const geminiKeySet = Boolean(getGenerationToken());

  console.log(
    `[generateFacts] start at ${new Date().toISOString()} dryRun=${dryRun} gifsOnly=${gifsOnly} force=${force} owner=${cardOwnerToken} model=${DEFAULT_AI_MODEL_NAME}`
  );

  if (dryRun) {
    await runDryRun();
    console.log(`[generateFacts] finish dry-run ok at ${new Date().toISOString()}`);
    return;
  }

  if (!process.env.DATABASE_URL) {
    console.error('[generateFacts] Fatal: DATABASE_URL is required in production mode.');
    process.exit(1);
  }
  if (!gifsOnly && !geminiKeySet) {
    console.error('[generateFacts] Fatal: missing GEMINI_API_KEY/AI_API_KEY.');
    process.exit(1);
  }

  const limits = resolveHourlyLimits();
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: resolveSslConfig(process.env.DATABASE_URL),
    max: 2,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  let lockHeld = false;
  let insertedAny = false;
  try {
    await ensureSchemaAndSeed(pool);

    if (gifsOnly) {
      const gifOwnerToken = `${cardOwnerToken}:gif`;
      const gifLockHeld = await acquireGifMatchingLock(pool, gifOwnerToken);
      if (!gifLockHeld) {
        console.log('[generateFacts] Another run holds is_matching_gifs lock; exiting cleanly.');
        return;
      }
      try {
        const gifResult = await backfillMissingFactGifs(pool, { maxPerRun: 6 });
        console.log(
          `[generateFacts] GIF-only backfill complete in ${Date.now() - runStartedAt}ms: attempted=${gifResult.attempted}, updated=${gifResult.updated}`
        );
      } finally {
        await releaseGifMatchingLock(pool, gifOwnerToken);
      }
      return;
    }

    const rowGuard = await checkPostgresRowLimitGuard(pool);
    console.log(
      `[generateFacts] Postgres row guard: liveRows=${rowGuard.totalLiveRows}/${rowGuard.maxDbRows} (${(rowGuard.ratio * 100).toFixed(1)}%) paused=${rowGuard.paused}`
    );
    if (rowGuard.paused) {
      console.warn(
        `[generateFacts] Pausing generation cleanly — live rows reached >= 85% threshold (alertSent=${rowGuard.alertSent}).`
      );
      return;
    }

    lockHeld = await acquireCardGenerationLock(pool, cardOwnerToken, { force });
    if (!lockHeld) {
      console.log(
        '[generateFacts] Card generation skipped (lock held, not due yet, or in failure cooldown); exiting cleanly.'
      );
      return;
    }

    const [baseline, topRes, targetCategories, targetPairs] = await Promise.all([
      loadLocalBaselineState(),
      pool
        .query(`SELECT category, title_en, likes_count, avg_dwell_sec, detail_opens FROM fact_engagement_summary ORDER BY likes_count DESC LIMIT 5`)
        .catch(() => ({ rows: [] })),
      selectLeastPopulatedCategories(pool, limits.factsLimit),
      selectLeastPopulatedLanguagePairs(pool, limits.vocabLimit),
    ]);

    const nativeLangs = targetPairs.map((p) => String(p.nativeLang || 'tr').toLowerCase());
    const targetLangs = targetPairs.map((p) => String(p.targetLang || 'en').toLowerCase());

    const [existingFactsRes, existingVocabRes] = await Promise.all([
      targetCategories.length > 0
        ? pool.query(
            `SELECT slug, title_en, title_tr, summary_en, summary_tr
             FROM facts
             WHERE category = ANY($1::text[])
             ORDER BY created_at DESC, id DESC
             LIMIT $2`,
            [targetCategories, DEDUP_FACTS_QUERY_LIMIT]
          )
        : Promise.resolve({ rows: [] }),
      targetPairs.length > 0
        ? pool.query(
            `SELECT word, LOWER(COALESCE(target_lang, 'en')) AS target_lang, LOWER(COALESCE(native_lang, 'tr')) AS native_lang
             FROM vocabulary_cards
             WHERE (LOWER(COALESCE(native_lang, 'tr')), LOWER(COALESCE(target_lang, 'en'))) IN (
               SELECT * FROM unnest($1::text[], $2::text[])
             )`,
            [nativeLangs, targetLangs]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    for (const r of existingFactsRes.rows) {
      if (r.slug) baseline.existingSlugs.add(String(r.slug));
      if (r.title_en) {
        baseline.existingTitles.push(r.title_en);
        baseline.existingTitlesEn.add(String(r.title_en).trim().toLowerCase());
      }
      if (r.title_tr) baseline.existingTitles.push(r.title_tr);
      if (r.summary_en) baseline.existingSummaries.push(r.summary_en);
      if (r.summary_tr) baseline.existingSummaries.push(r.summary_tr);
    }

    const existingByPair = new Map();
    for (const r of existingVocabRes.rows) {
      if (!r.word) continue;
      baseline.seedVocabWords.add(String(r.word).trim().toLowerCase());
      const pairKey = `${r.native_lang}->${r.target_lang}`;
      if (!existingByPair.has(pairKey)) existingByPair.set(pairKey, new Set());
      existingByPair.get(pairKey).add(String(r.word).trim().toLowerCase());
    }

    if (Date.now() - runStartedAt >= MAX_RUN_DURATION_MS) {
      console.warn('[generateFacts] Runtime budget reached before model call; exiting cleanly.');
      return;
    }

    const modelPayload = await fetchGeneratedFactsFromModel(baseline.existingTitlesEn, topRes.rows, {
      factsCount: limits.factsLimit,
      vocabCount: limits.vocabLimit,
      targetCategories,
      targetPairs,
      existingVocabWords: baseline.seedVocabWords,
    });

    const insertedFactSlugs = [];
    let insertedVocabCount = 0;

    for (const candidate of modelPayload.facts.slice(0, limits.factsLimit)) {
      if (Date.now() - runStartedAt >= MAX_RUN_DURATION_MS) break;
      const clean = await validateGeneratedFact(candidate, baseline.existingSlugs, baseline.existingTitlesEn);
      if (!clean) continue;

      if (isNearDuplicateFact(clean, { titles: baseline.existingTitles, summaries: baseline.existingSummaries })) {
        console.warn(`[generateFacts] Trigram dedup rejected near-duplicate "${clean.title_en}"`);
        continue;
      }

      const media = await matchMedia3LayerMjs(pool, {
        visualIntentQueries: clean.visual_intent_queries,
        titleEn: clean.title_en,
        summaryEn: clean.summary_en,
        category: clean.category,
      });

      const primary = media.primary;
      const insRes = await pool.query(
        `INSERT INTO facts (
          slug, category, title_tr, title_en, summary_tr, summary_en,
          detail_tr, detail_en, question_tr, question_en,
          unit_tr, unit_en, min_val, max_val, answer_val,
          sketch_type, visual_query, gif_url, gif_query,
          media_type, media_source, media_credit, poster_url,
          quiz_tr, quiz_en, source_name, source_url, likes_count,
          card_type, verification_status, media_alternatives, visual_intent_queries
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13, $14, $15,
          $16, $17, $18, $19,
          $20, $21, $22, $23,
          $24::jsonb, $25::jsonb, $26, $27, 0,
          'fact', 'verified', $28::jsonb, $29::jsonb
        )
        ON CONFLICT (slug) DO NOTHING
        RETURNING id, slug`,
        [
          clean.slug,
          clean.category,
          clean.title_tr,
          clean.title_en,
          clean.summary_tr,
          clean.summary_en,
          clean.detail_tr,
          clean.detail_en,
          clean.question_tr,
          clean.question_en,
          clean.unit_tr,
          clean.unit_en,
          clean.min_val,
          clean.max_val,
          clean.answer_val,
          clean.sketch_type,
          clean.visual_query,
          primary?.url || null,
          clean.visual_intent_queries.actionQuery,
          primary?.type || 'gif',
          primary?.provider || null,
          primary?.credit || null,
          primary?.posterUrl || null,
          clean.quiz_tr ? JSON.stringify(clean.quiz_tr) : null,
          clean.quiz_en ? JSON.stringify(clean.quiz_en) : null,
          clean.source_name,
          clean.source_url,
          JSON.stringify(media.alternatives),
          JSON.stringify(clean.visual_intent_queries),
        ]
      );

      if (insRes.rows[0]) {
        insertedAny = true;
        insertedFactSlugs.push(clean.slug);
        baseline.existingSlugs.add(clean.slug);
        baseline.existingTitles.push(clean.title_en, clean.title_tr);
        baseline.existingSummaries.push(clean.summary_en, clean.summary_tr);
      }
    }

    for (let i = 0; i < modelPayload.vocabulary.slice(0, limits.vocabLimit).length; i += 1) {
      if (Date.now() - runStartedAt >= MAX_RUN_DURATION_MS) break;
      const rawVocab = modelPayload.vocabulary[i];
      const pair = targetPairs[i] || { nativeLang: 'tr', targetLang: 'en' };
      const pairKey = `${String(rawVocab?.nativeLang || pair.nativeLang).toLowerCase()}->${String(rawVocab?.targetLang || pair.targetLang).toLowerCase()}`;
      const existingPairSet = existingByPair.get(pairKey) || new Set();

      const vocab = validateVocabularyCard(rawVocab, existingPairSet, pair);
      if (!vocab) continue;

      const media = await matchMedia3LayerMjs(pool, {
        visualIntentQueries: vocab.visualIntentQueries,
        summaryEn: vocab.definitionEn,
        word: vocab.targetLang === 'en' ? vocab.word : '',
      });
      const primary = media.primary;

      const insVocab = await pool.query(
        `INSERT INTO vocabulary_cards (
          id, word, phonetic, part_of_speech, cefr_level, synonyms,
          meaning_tr, definition_en, example_en, example_tr,
          quiz_options, correct_index, gif_query, gif_url,
          media_type, media_source, media_credit, poster_url,
          target_lang, native_lang, romanization, exam_tags, nuance_native,
          media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
          media_alternatives, visual_intent_queries
        ) VALUES (
          $1, $2, $3, $4, $5, $6::jsonb,
          $7, $8, $9, $10,
          $11::jsonb, $12, $13, $14,
          $15, $16, $17, $18,
          $19, $20, $21, $22::text[], $23,
          $24, $25, $26, $27,
          $28::jsonb, $29::jsonb
        )
        ON CONFLICT (word, target_lang, native_lang) DO NOTHING
        RETURNING id`,
        [
          vocab.id,
          vocab.word,
          vocab.phonetic,
          vocab.partOfSpeech,
          vocab.cefrLevel,
          JSON.stringify(vocab.synonyms),
          vocab.meaningTr,
          vocab.definitionEn,
          vocab.exampleEn,
          vocab.exampleTr,
          JSON.stringify(vocab.quizOptions),
          vocab.correctIndex,
          vocab.gifQuery,
          primary?.url || null,
          primary?.type || 'gif',
          primary?.provider || null,
          primary?.credit || null,
          primary?.posterUrl || null,
          vocab.targetLang,
          vocab.nativeLang,
          vocab.romanization,
          vocab.examTags,
          vocab.nuanceNative,
          primary?.provider || null,
          primary?.mp4Url || (primary?.type === 'video' ? primary.url : null),
          primary?.posterUrl || null,
          primary?.aspectRatio || null,
          JSON.stringify(media.alternatives),
          JSON.stringify(vocab.visualIntentQueries),
        ]
      );

      if (insVocab.rows[0]) {
        insertedAny = true;
        insertedVocabCount += 1;
        existingPairSet.add(vocab.word.toLowerCase());
        existingByPair.set(pairKey, existingPairSet);
      }
    }

    if (insertedFactSlugs.length > 0) {
      await notifyIndexNow(buildIndexNowFactUrls(insertedFactSlugs)).catch(() => {});
    }

    // Backfill missing media inside the same one-off dyno if enough time budget remains.
    if (Date.now() - runStartedAt < MAX_RUN_DURATION_MS - 12_000) {
      const gifOwnerToken = `${cardOwnerToken}:gif`;
      const gifLockHeld = await acquireGifMatchingLock(pool, gifOwnerToken);
      if (gifLockHeld) {
        try {
          const gifResult = await backfillMissingFactGifs(pool, { maxPerRun: 4 });
          if (gifResult.attempted > 0) {
            console.log(
              `[generateFacts] Post-run GIF backfill: attempted=${gifResult.attempted}, updated=${gifResult.updated}`
            );
          }
        } catch (err) {
          console.warn(
            '[generateFacts] Post-run GIF backfill skipped:',
            err instanceof Error ? err.message : err
          );
        } finally {
          await releaseGifMatchingLock(pool, gifOwnerToken);
        }
      }
    }

    console.log(
      `[generateFacts] Hourly run complete in ${Date.now() - runStartedAt}ms: model=${modelPayload.model}, insertedFacts=${insertedFactSlugs.length}, insertedVocab=${insertedVocabCount}`
    );
  } finally {
    if (lockHeld) {
      await releaseCardGenerationLock(pool, cardOwnerToken, insertedAny);
    }
    await pool.end().catch(() => {});
  }
}

export {
  acquireCardGenerationLock,
  acquireGifMatchingLock,
  appendGeneratedFacts,
  backfillMissingFactGifs,
  buildBatchPlan,
  buildGifSearchQuery,
  buildVocabularyGifQuery,
  canConsumeGifQuota,
  consumeGifQuota,
  createSchedulerLockOwnerToken,
  extractJsonCandidate,
  fetchGeneratedFactsFromModel,
  fetchGifCandidate,
  getGeminiModelCandidates,
  getHourlyGifQuotaStatus,
  lockGifQuotaForWindow,
  main,
  pickGiphyCandidateUrl,
  pickTenorCandidateUrl,
  releaseCardGenerationLock,
  releaseGifMatchingLock,
  resetGifQuotaForTest,
  resolveServerGifForFact,
  resolveTargetCardsPerRun,
  selectTopicRelevantCleanGif,
  toFactCardSchema,
  validateGeneratedFact,
  validateVocabularyCard,
};

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  main()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error('[generateFacts] Fatal error:', err);
      process.exit(1);
    });
}
