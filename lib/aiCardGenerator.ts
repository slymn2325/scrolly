import dns from 'node:dns/promises';
import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import {
  getDefaultTargetLang,
  getLanguageMeta,
  getSmartExamTagsForLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import {
  buildVisualIntentQueries,
  sanitizeVisualIntentQuery,
  type VisualIntentQueries,
} from '@/lib/mediaMatcher';
import { isBlockedMediaHost } from '@/lib/mediaProxyPolicy';
import { extractPlainTextFromHtml } from '@/lib/htmlText';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import {
  createRequestBudget,
  isTimeoutError,
  mapWithConcurrency,
  RequestTimeoutError,
  type RequestBudget,
} from '@/lib/requestBudget';
import { enforceSameOrigin, timingSafeStringEqual } from '@/lib/requestSecurity';
import type { AuthUserDto } from '@/types/auth';
import type {
  CategoryId,
  FactQuizContent,
  LocalizedContent,
  MythFactPayload,
  TimelineEventItem,
} from '@/types/fact';
import type { VocabPartOfSpeech } from '@/types/vocabulary';

export type UnifiedCardType = 'fact' | 'language' | 'myth_fact' | 'timeline';

export const ALL_CATEGORY_IDS: readonly CategoryId[] = [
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
] as const;

export const VALID_CATEGORY_SET = new Set<string>(ALL_CATEGORY_IDS);

export const VALID_SKETCH_TYPES: readonly string[] = [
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

const VALID_SKETCH_SET = new Set<string>(VALID_SKETCH_TYPES);
const SKETCH_ID_PATTERN = /^(space|nature|human|history|science|weird|statistics)-(0[1-9]|10)$/;

const BANNED_CLICHE_PATTERNS: readonly RegExp[] = [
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

export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
] as const;

export function getDefaultGeminiModel(): string {
  const raw = String(process.env.GEMINI_MODEL || process.env.AI_MODEL_NAME || '').trim();
  if (
    raw &&
    !/^gemini-2\.0-flash/i.test(raw) &&
    !(/hydrogen|carbon|composer|cursor/i.test(raw) && !/^gemini-\d/i.test(raw))
  ) {
    return raw;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function getGeminiModelCandidates(): string[] {
  const rawCandidates = [
    process.env.GEMINI_MODEL,
    process.env.AI_MODEL_NAME,
    ...GEMINI_FALLBACK_MODELS,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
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

export function isGeminiModelNotFound(status: number, rawBody?: string): boolean {
  if (status === 404) return true;
  const body = String(rawBody || '');
  return /NOT_FOUND|model.+not\s+found|models\/[^\s]+ is not found|deprecated/i.test(body);
}
const SOURCE_FETCH_TIMEOUT_MS = 6000;
const SOURCE_FETCH_MAX_TEXT_BYTES = 16 * 1024;
const SOURCE_HTML_MAX_DOWNLOAD_BYTES = 256 * 1024;
const SOURCE_VERIFY_TIMEOUT_MS = 3500;
const LLM_REQUEST_TIMEOUT_MS = 10_000;
const AI_CARD_REQUEST_BUDGET_MS = 24_000;
const LLM_MIN_ATTEMPT_BUDGET_MS = 2_000;
const LLM_RETRY_MIN_BUDGET_MS = 5_000;
const SOURCE_VERIFY_CONCURRENCY = 3;

export interface GenerateCardInput {
  cardType: UnifiedCardType;
  topic?: string;
  category?: CategoryId;
  nativeLang?: EnabledLanguageCode | string;
  targetLang?: EnabledLanguageCode | string;
  cefrLevel?: string;
  sourceUrl?: string;
  sourceText?: string;
  count?: number;
  targetLanguages?: string[];
  existingTitles?: string[];
  existingSlugs?: string[];
  existingSummaries?: string[];
  existingWords?: string[];
  engagementContext?: string[];
  skipUrlVerify?: boolean;
  allowNeedsReview?: boolean;
  useSearchGrounding?: boolean;
  budget?: RequestBudget;
}

export interface GeneratedFactPayload {
  cardType: 'fact' | 'myth_fact' | 'timeline';
  slug: string;
  category: CategoryId;
  title_tr: string;
  title_en: string;
  summary_tr: string;
  summary_en: string;
  detail_tr: string;
  detail_en: string;
  question_tr: string;
  question_en: string;
  unit_tr: string;
  unit_en: string;
  min_val: number;
  max_val: number;
  answer_val: number;
  sketch_type: string;
  visual_query: string;
  gif_query: string;
  visual_intent_queries: VisualIntentQueries;
  quiz_tr: FactQuizContent | null;
  quiz_en: FactQuizContent | null;
  translations: Partial<Record<string, Partial<LocalizedContent>>>;
  source_name: string;
  source_url: string;
  verification_status: 'verified' | 'needs_review';
  myth_fact_payload?: MythFactPayload | null;
  timeline_payload?: TimelineEventItem[] | null;
}

export interface GeneratedLanguagePayload {
  cardType: 'language';
  id: string;
  word: string;
  phonetic: string;
  partOfSpeech: VocabPartOfSpeech;
  cefrLevel: string;
  synonyms: string[];
  targetLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  romanization: string | null;
  examTags: string[];
  nuanceNative: string;
  meaningNative: string;
  meaningTr: string;
  definitionTarget: string;
  definitionEn: string;
  exampleTarget: string;
  exampleEn: string;
  exampleNative: string;
  exampleTr: string;
  quizOptions: [string, string, string] | [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  gifQuery: string;
  visualIntentQueries: VisualIntentQueries;
}

export interface GenerateCardsResult {
  ok: boolean;
  cardType: UnifiedCardType;
  modelUsed: string | null;
  facts: GeneratedFactPayload[];
  languageCards: GeneratedLanguagePayload[];
  sourceExtracted?: {
    finalUrl: string;
    pageTitle: string;
    charCount: number;
  };
  rejectedCount: number;
  error?: string;
}

export function verifyAuthSecretHeader(request: Request): boolean {
  const candidates = [
    process.env.AUTH_SECRET?.trim(),
    process.env.ADMIN_API_SECRET?.trim(),
    process.env.CRON_SECRET?.trim(),
  ].filter((s): s is string => Boolean(s));
  if (candidates.length === 0) return false;

  const authHeader = (request.headers.get('authorization') || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const suppliedTokens = [
    bearerMatch?.[1]?.trim(),
    request.headers.get('x-auth-secret')?.trim(),
    request.headers.get('x-admin-secret')?.trim(),
  ].filter((t): t is string => Boolean(t));

  for (const supplied of suppliedTokens) {
    for (const secret of candidates) {
      if (timingSafeStringEqual(supplied, secret)) {
        return true;
      }
    }
  }
  return false;
}

export async function resolveStudioOrSecretAuth(request: Request): Promise<
  | { ok: true; mode: 'secret'; user: null }
  | { ok: true; mode: 'session'; user: AuthUserDto }
  | { ok: false; response: NextResponse }
> {
  if (verifyAuthSecretHeader(request)) {
    return { ok: true, mode: 'secret', user: null };
  }

  const originErr = enforceSameOrigin(request);
  if (originErr) {
    return { ok: false, response: originErr };
  }

  const user = await getSessionUserFromRequest(request).catch(() => null);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  return { ok: true, mode: 'session', user };
}

export function getAiGenerationToken(): string {
  return String(
    process.env.GEMINI_API_KEY || process.env.AI_API_KEY || process.env.OPENAI_API_KEY || ''
  ).trim();
}

function redactSecrets(text: string): string {
  return String(text || '').replace(/([?&](?:api_key|key|token)=)[^&\s]+/gi, '$1[REDACTED]');
}

function sleep(ms: number): Promise<void> {
  if (!ms || ms <= 0 || process.env.SCROLLY_NO_RETRY_DELAY === '1') {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isBannedCliche(item: Record<string, unknown> | null | undefined): boolean {
  if (!item || typeof item !== 'object') return false;
  const tr = item.tr as Record<string, unknown> | undefined;
  const en = item.en as Record<string, unknown> | undefined;
  const myth = item.myth_fact_payload as Record<string, unknown> | undefined;
  const fieldsToScan = [
    item.slug,
    item.title_tr,
    item.title_en,
    item.summary_tr,
    item.summary_en,
    item.detail_tr,
    item.detail_en,
    tr?.title,
    tr?.factText,
    tr?.deepDiveDetail,
    en?.title,
    en?.factText,
    en?.deepDiveDetail,
    myth?.claim,
    myth?.explanation,
  ]
    .filter(Boolean)
    .map(String)
    .join(' ');

  return BANNED_CLICHE_PATTERNS.some((pattern) => pattern.test(fieldsToScan));
}

export function normalizeDedupText(raw: unknown): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCharTrigrams(normalized: string): Set<string> {
  const padded = `  ${normalized} `;
  const out = new Set<string>();
  if (padded.length < 3) return out;
  for (let i = 0; i <= padded.length - 3; i += 1) {
    out.add(padded.slice(i, i + 3));
  }
  return out;
}

export function computeTrigramSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeDedupText(aRaw);
  const b = normalizeDedupText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const triA = buildCharTrigrams(a);
  const triB = buildCharTrigrams(b);
  if (triA.size === 0 || triB.size === 0) return 0;
  let intersection = 0;
  for (const gram of triA) {
    if (triB.has(gram)) intersection += 1;
  }
  const union = triA.size + triB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function isNearDuplicateFactText(
  candidate: { titleEn: string; titleTr: string; summaryEn: string; summaryTr: string },
  existing: { titles: Iterable<string>; summaries?: Iterable<string> },
  options: { titleThreshold?: number; summaryThreshold?: number } = {}
): { duplicate: boolean; reason?: string } {
  const titleThreshold = options.titleThreshold ?? 0.58;
  const summaryThreshold = options.summaryThreshold ?? 0.68;

  const normTitleEn = normalizeDedupText(candidate.titleEn);
  const normTitleTr = normalizeDedupText(candidate.titleTr);
  const normSummaryEn = normalizeDedupText(candidate.summaryEn);
  const normSummaryTr = normalizeDedupText(candidate.summaryTr);

  for (const existingTitle of existing.titles) {
    const normExisting = normalizeDedupText(existingTitle);
    if (!normExisting) continue;
    if (normExisting === normTitleEn || normExisting === normTitleTr) {
      return { duplicate: true, reason: `exact_title_match:${normExisting.slice(0, 48)}` };
    }
    if (
      (normTitleEn.length >= 12 && computeTrigramSimilarity(normTitleEn, normExisting) >= titleThreshold) ||
      (normTitleTr.length >= 12 && computeTrigramSimilarity(normTitleTr, normExisting) >= titleThreshold)
    ) {
      return { duplicate: true, reason: `trigram_title_match:${normExisting.slice(0, 48)}` };
    }
  }

  for (const existingSummary of existing.summaries ?? []) {
    const normExisting = normalizeDedupText(existingSummary);
    if (!normExisting || normExisting.length < 24) continue;
    if (
      (normSummaryEn.length >= 24 &&
        computeTrigramSimilarity(normSummaryEn, normExisting) >= summaryThreshold) ||
      (normSummaryTr.length >= 24 &&
        computeTrigramSimilarity(normSummaryTr, normExisting) >= summaryThreshold)
    ) {
      return { duplicate: true, reason: `trigram_summary_match:${normExisting.slice(0, 48)}` };
    }
  }

  return { duplicate: false };
}

export function isRootOrGenericUrl(urlStr: string): boolean {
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

const SOURCE_URL_POLICY_ERROR_CODES = new Set([
  'invalid_source_url',
  'unsupported_protocol',
  'credentials_not_allowed',
  'port_not_allowed',
  'blocked_private_host',
  'blocked_private_ip',
  'dns_resolution_failed',
  'too_many_redirects',
  'root-or-invalid-url',
  'redirected-to-root-homepage',
]);

function isSourceUrlPolicyViolation(reason?: string): boolean {
  return Boolean(reason && SOURCE_URL_POLICY_ERROR_CODES.has(reason));
}

export async function verifySourceUrlLive(
  urlStr: string,
  timeoutMs = SOURCE_VERIFY_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<{ ok: boolean; status: number; finalUrl: string; reason?: string }> {
  const cleanUrl = String(urlStr || '').trim();
  if (!cleanUrl || /\s/.test(cleanUrl)) {
    return { ok: false, status: 0, finalUrl: cleanUrl, reason: 'invalid_source_url' };
  }
  if (isRootOrGenericUrl(cleanUrl)) {
    return { ok: false, status: 0, finalUrl: cleanUrl, reason: 'root-or-invalid-url' };
  }

  const effectiveTimeoutMs = Math.min(Math.floor(timeoutMs), 5000);
  if (effectiveTimeoutMs <= 0 || parentSignal?.aborted) {
    return { ok: false, status: 0, finalUrl: cleanUrl, reason: 'request_timeout' };
  }

  let initialUrl: URL;
  try {
    initialUrl = await assertPublicHttpTarget(cleanUrl, { requireHttps: true });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'invalid_source_url';
    return {
      ok: false,
      status: 0,
      finalUrl: cleanUrl,
      reason: SOURCE_URL_POLICY_ERROR_CODES.has(code) ? code : 'invalid_source_url',
    };
  }

  const attemptBudget = createRequestBudget(effectiveTimeoutMs, { parentSignal });
  const { signal, cleanup } = attemptBudget.createAttemptSignal(effectiveTimeoutMs);
  const headers = {
    'User-Agent': 'ScrollyFactVerifier/1.0 (+https://scrolly.live)',
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  };

  const followVerifiedRedirects = async (
    startUrl: URL,
    method: 'HEAD' | 'GET'
  ): Promise<{ res: Response; finalUrl: string }> => {
    let currentUrl = startUrl;
    for (let hop = 0; hop <= 3; hop += 1) {
      if (signal.aborted || attemptBudget.isExpired()) {
        throw new RequestTimeoutError('request_timeout');
      }
      const res = await fetch(currentUrl.toString(), {
        method,
        redirect: 'manual',
        signal,
        headers,
      });

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        const location = res.headers.get('location');
        if (!location || hop === 3) {
          throw new Error('too_many_redirects');
        }
        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          throw new Error('invalid_source_url');
        }
        currentUrl = await assertPublicHttpTarget(nextUrl.toString(), { requireHttps: true });
        continue;
      }

      return { res, finalUrl: currentUrl.toString() };
    }
    throw new Error('too_many_redirects');
  };

  try {
    let attempt = await followVerifiedRedirects(initialUrl, 'HEAD');
    if (attempt.res.status === 405 || attempt.res.status === 403 || attempt.res.status === 501) {
      await attempt.res.body?.cancel().catch(() => {});
      attempt = await followVerifiedRedirects(initialUrl, 'GET');
    }
    const { res, finalUrl } = attempt;
    await res.body?.cancel().catch(() => {});

    if (res.status >= 200 && res.status < 300) {
      if (isRootOrGenericUrl(finalUrl)) {
        return {
          ok: false,
          status: res.status,
          finalUrl,
          reason: 'redirected-to-root-homepage',
        };
      }
      return { ok: true, status: res.status, finalUrl };
    }
    return { ok: false, status: res.status, finalUrl, reason: `http-${res.status}` };
  } catch (err) {
    const isAbort =
      signal.aborted ||
      isTimeoutError(err) ||
      (err instanceof Error && (err.name === 'AbortError' || err.message === 'timeout'));
    const code = err instanceof Error ? err.message : '';
    const safeReason = SOURCE_URL_POLICY_ERROR_CODES.has(code)
      ? code
      : isAbort
        ? 'request_timeout'
        : 'network-error';
    return {
      ok: false,
      status: 0,
      finalUrl: cleanUrl,
      reason: safeReason,
    };
  } finally {
    cleanup();
  }
}

const HTML_NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|apos|lt|gt|nbsp));/gi,
    (match, hex, dec, named) => {
      if (hex) {
        const code = Number.parseInt(hex, 16);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (dec) {
        const code = Number.parseInt(dec, 10);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (named) {
        return HTML_NAMED_ENTITIES[named.toLowerCase()] ?? match;
      }
      return match;
    }
  );
}

async function assertPublicHttpTarget(
  rawUrl: string,
  options?: { requireHttps?: boolean }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('invalid_source_url');
  }
  if (options?.requireHttps) {
    if (parsed.protocol !== 'https:') {
      throw new Error('unsupported_protocol');
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('unsupported_protocol');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('credentials_not_allowed');
  }
  const allowedPorts = options?.requireHttps ? ['', '443'] : ['', '80', '443'];
  if (!allowedPorts.includes(parsed.port)) {
    throw new Error('port_not_allowed');
  }
  if (isBlockedMediaHost(parsed.hostname)) {
    throw new Error('blocked_private_host');
  }

  const lookupResults = await dns.lookup(parsed.hostname, { all: true }).catch(() => null);
  if (!lookupResults || lookupResults.length === 0) {
    throw new Error('dns_resolution_failed');
  }
  for (const record of lookupResults) {
    if (isBlockedMediaHost(record.address)) {
      throw new Error('blocked_private_ip');
    }
  }
  return parsed;
}

async function readBoundedBytesText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    const remaining = maxBytes - total;
    if (remaining <= 0) {
      await reader.cancel().catch(() => {});
      break;
    }
    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining));
      total += remaining;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

function truncateUtf8ToBytes(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) return text;
  return buf.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/g, '').trim();
}

export async function fetchAndSanitizeSourceUrl(
  rawUrl: string,
  options?: { budget?: RequestBudget }
): Promise<{
  finalUrl: string;
  hostLabel: string;
  pageTitle: string;
  text: string;
}> {
  const fetchBudget = options?.budget
    ? options.budget.createSubBudget(SOURCE_FETCH_TIMEOUT_MS)
    : createRequestBudget(SOURCE_FETCH_TIMEOUT_MS);

  if (fetchBudget.isExpired()) {
    throw new RequestTimeoutError('request_timeout');
  }

  let currentUrl = await assertPublicHttpTarget(rawUrl);

  for (let hop = 0; hop <= 3; hop += 1) {
    if (fetchBudget.isExpired()) {
      throw new RequestTimeoutError('request_timeout');
    }

    const { signal, cleanup } = fetchBudget.createAttemptSignal(fetchBudget.remainingMs());
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          Accept: 'text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8',
          'User-Agent': 'ScrollyCardGenerator/1.0 (+https://scrolly.live)',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        const location = res.headers.get('location');
        if (!location || hop === 3) throw new Error('too_many_redirects');
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await assertPublicHttpTarget(nextUrl.toString());
        continue;
      }

      if (!res.ok) {
        throw new Error(`source_http_${res.status}`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('application/xhtml+xml')
      ) {
        throw new Error('unsupported_content_type');
      }

      const rawBody = await readBoundedBytesText(res, SOURCE_HTML_MAX_DOWNLOAD_BYTES);
      let pageTitle = '';
      let stripped = rawBody;
      if (!contentType.includes('text/plain')) {
        const extracted = extractPlainTextFromHtml(rawBody);
        pageTitle = sanitizeDisplayText(decodeHtmlEntities(extracted.rawTitle), 140);
        stripped = extracted.plainText;
      }

      const cleanText = truncateUtf8ToBytes(
        decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim(),
        SOURCE_FETCH_MAX_TEXT_BYTES
      );

      if (cleanText.length < 60) {
        throw new Error('insufficient_source_text');
      }

      return {
        finalUrl: currentUrl.toString(),
        hostLabel: currentUrl.hostname.replace(/^www\./i, ''),
        pageTitle,
        text: cleanText,
      };
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new RequestTimeoutError('request_timeout');
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  throw new Error('source_fetch_failed');
}

function extractJsonCandidate(rawText: string): Record<string, unknown> | null {
  const input = String(rawText || '').trim();
  if (!input) return null;
  const stripped = input.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(stripped) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    // scan embedded JSON braces
  }
  const firstBrace = input.indexOf('{');
  const lastBrace = input.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(input.slice(firstBrace, lastBrace + 1)) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function extractGroundedUrls(candidate: unknown): string[] {
  if (!candidate || typeof candidate !== 'object') return [];
  const meta = (candidate as { groundingMetadata?: { groundingChunks?: unknown[] } }).groundingMetadata;
  const chunks = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : [];
  const urls: string[] = [];
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: unknown; url?: unknown } })?.web;
    const uri = typeof web?.uri === 'string' ? web.uri : typeof web?.url === 'string' ? web.url : '';
    const trimmed = uri.trim();
    if (/^https:\/\//i.test(trimmed) && !isRootOrGenericUrl(trimmed)) {
      if (!urls.includes(trimmed)) urls.push(trimmed);
    }
  }
  return urls;
}

async function callStructuredLlm(params: {
  systemPrompt: string;
  userPrompt: string;
  useSearchGrounding?: boolean;
  budget?: RequestBudget;
  reserveMs?: number;
}): Promise<{
  ok: boolean;
  model: string;
  payload: Record<string, unknown> | null;
  groundedUrls: string[];
  error?: string;
}> {
  const token = getAiGenerationToken();
  if (!token) {
    return {
      ok: false,
      model: '',
      payload: null,
      groundedUrls: [],
      error: 'missing_ai_api_key',
    };
  }

  const budget = params.budget ?? createRequestBudget(AI_CARD_REQUEST_BUDGET_MS);
  const reserveMs = params.reserveMs ?? 0;
  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || '').trim();
  const modelCandidates = getGeminiModelCandidates();
  const defaultModel = getDefaultGeminiModel();

  let lastError = 'generation_failed';
  let sawTimeout = false;

  for (const modelName of modelCandidates) {
    if (budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs) < LLM_MIN_ATTEMPT_BUDGET_MS) {
      sawTimeout = true;
      break;
    }

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const attemptTimeoutMs = budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs);
      if (attemptTimeoutMs < LLM_MIN_ATTEMPT_BUDGET_MS) {
        sawTimeout = true;
        break;
      }

      try {
        if (customEndpoint) {
          const { signal, cleanup } = budget.createAttemptSignal(LLM_REQUEST_TIMEOUT_MS, reserveMs);
          let response: Response;
          let rawText: string;
          try {
            response = await fetch(customEndpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
              },
              signal,
              body: JSON.stringify({
                model: modelName,
                response_format: { type: 'json_object' },
                temperature: 0.65,
                max_tokens: 16384,
                messages: [
                  { role: 'system', content: params.systemPrompt },
                  { role: 'user', content: params.userPrompt },
                ],
              }),
            });
            rawText = (await response.text()).trim();
          } finally {
            cleanup();
          }
          const data = rawText ? (JSON.parse(rawText) as { choices?: Array<{ message?: { content?: string } }> }) : null;
          const content = String(data?.choices?.[0]?.message?.content || '').trim();
          const payload = extractJsonCandidate(content);
          if (response.ok && payload) {
            return { ok: true, model: modelName, payload, groundedUrls: [] };
          }
          lastError = isGeminiModelNotFound(response.status, rawText)
            ? 'http_404_model_not_found'
            : `http_${response.status}`;
          if (isGeminiModelNotFound(response.status, rawText)) {
            break;
          }
        } else {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
          const sendGemini = async (withSearch: boolean, withJsonMime: boolean) => {
            const subTimeoutMs = budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs);
            if (subTimeoutMs < LLM_MIN_ATTEMPT_BUDGET_MS) {
              throw new RequestTimeoutError('request_timeout');
            }
            const generationConfig: Record<string, unknown> = {
              temperature: 0.65,
              maxOutputTokens: 16384,
            };
            if (withJsonMime) {
              generationConfig.responseMimeType = 'application/json';
            }
            const body: Record<string, unknown> = {
              systemInstruction: { parts: [{ text: params.systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
              generationConfig,
            };
            if (withSearch) {
              body.tools = [{ google_search: {} }];
            }
            const { signal, cleanup } = budget.createAttemptSignal(LLM_REQUEST_TIMEOUT_MS, reserveMs);
            try {
              const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json',
                  'x-goog-api-key': token,
                },
                signal,
                body: JSON.stringify(body),
              });
              const rawText = (await res.text()).trim();
              return { res, rawText };
            } finally {
              cleanup();
            }
          };

          let { res, rawText } = await sendGemini(
            Boolean(params.useSearchGrounding),
            !params.useSearchGrounding
          );

          if (isGeminiModelNotFound(res.status, rawText)) {
            lastError = 'http_404_model_not_found';
            break;
          }

          if (
            !res.ok &&
            params.useSearchGrounding &&
            /google_search|tools|Tool/i.test(rawText) &&
            budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs) >= LLM_MIN_ATTEMPT_BUDGET_MS
          ) {
            ({ res, rawText } = await sendGemini(false, true));
          }

          let parsedResp: { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> } | null = null;
          try {
            parsedResp = rawText ? JSON.parse(rawText) : null;
          } catch {
            parsedResp = null;
          }

          const candidate = parsedResp?.candidates?.[0];
          const text = (candidate?.content?.parts || [])
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join('\n')
            .trim();
          let payload = extractJsonCandidate(text);
          let groundedUrls = extractGroundedUrls(candidate);

          if (
            res.ok &&
            !payload &&
            budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs) >= LLM_MIN_ATTEMPT_BUDGET_MS
          ) {
            ({ res, rawText } = await sendGemini(false, true));
            try {
              parsedResp = rawText ? JSON.parse(rawText) : null;
            } catch {
              parsedResp = null;
            }
            const fallbackCand = parsedResp?.candidates?.[0];
            const fallbackText = (fallbackCand?.content?.parts || [])
              .filter((p) => !p.thought && typeof p.text === 'string')
              .map((p) => p.text)
              .join('\n')
              .trim();
            payload = extractJsonCandidate(fallbackText);
            if (groundedUrls.length === 0) {
              groundedUrls = extractGroundedUrls(fallbackCand);
            }
          }

          if (res.ok && payload) {
            return { ok: true, model: modelName, payload, groundedUrls };
          }
          lastError = isGeminiModelNotFound(res.status, rawText)
            ? 'http_404_model_not_found'
            : `http_${res.status}`;
          if (isGeminiModelNotFound(res.status, rawText)) {
            break;
          }
        }
      } catch (err) {
        if (isTimeoutError(err)) {
          sawTimeout = true;
          lastError = 'request_timeout';
          break;
        }
        lastError = redactSecrets(err instanceof Error ? err.message : String(err));
      }

      if (attempt < 2) {
        if (budget.clampTimeoutMs(LLM_REQUEST_TIMEOUT_MS, reserveMs) < LLM_RETRY_MIN_BUDGET_MS) {
          break;
        }
        await sleep(Math.min(600 * attempt, Math.max(0, budget.remainingMs() - reserveMs - LLM_MIN_ATTEMPT_BUDGET_MS)));
      }
    }
  }

  return {
    ok: false,
    model: modelCandidates[0] || defaultModel,
    payload: null,
    groundedUrls: [],
    error: sawTimeout || budget.isExpired(reserveMs) ? 'request_timeout' : lastError,
  };
}

function normalizeSlug(rawSlug: unknown, fallbackTitle: string): string {
  const base = String(rawSlug || fallbackTitle || `fact-${Date.now()}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || `scrolly-card-${Date.now()}`;
}

function normalizeQuiz(rawQuiz: unknown, fallbackExplanation: string): FactQuizContent | null {
  if (!rawQuiz || typeof rawQuiz !== 'object') return null;
  const q = rawQuiz as Record<string, unknown>;
  const question = typeof q.question === 'string' ? q.question.trim() : '';
  const correctIndex = Number(q.correctIndex);
  if (!question || !Array.isArray(q.options) || q.options.length !== 3) return null;
  if (correctIndex !== 0 && correctIndex !== 1 && correctIndex !== 2) return null;

  const options = q.options.map((o) => String(o || '').trim());
  const uniqueCount = new Set(options.map((o) => o.toLowerCase())).size;
  const allPureNumbers = options.every((o) => /^[\d.,%+\-\s]+$/.test(o));
  if (uniqueCount !== 3 || options.some((o) => !o) || allPureNumbers) {
    return null;
  }

  return {
    question,
    options: [options[0], options[1], options[2]],
    correctIndex: correctIndex as 0 | 1 | 2,
    explanation:
      typeof q.explanation === 'string' && q.explanation.trim()
        ? q.explanation.trim()
        : fallbackExplanation,
  };
}

function normalizePartOfSpeech(raw: unknown): VocabPartOfSpeech {
  const clean = String(raw || '').trim().toLowerCase();
  switch (clean) {
    case 'isim':
    case 'noun':
    case 'n':
    case 'substantiv':
    case 'sustantivo':
    case 'nom':
      return 'isim';
    case 'sıfat':
    case 'sifat':
    case 'adjective':
    case 'adj':
    case 'adjektiv':
    case 'adjetivo':
      return 'sıfat';
    case 'fiil':
    case 'verb':
    case 'v':
    case 'verbo':
    case 'verbe':
      return 'fiil';
    case 'zarf':
    case 'adverb':
    case 'adv':
    case 'adverbio':
      return 'zarf';
    case 'edat':
    case 'preposition':
    case 'prep':
    case 'particle':
      return 'edat';
    default:
      return 'isim';
  }
}

function normalizeSketchType(raw: unknown, category: CategoryId): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (VALID_SKETCH_SET.has(clean) || SKETCH_ID_PATTERN.test(clean)) {
    return clean;
  }
  const catFallback: Record<CategoryId, string> = {
    space: 'orbit',
    nature: 'ocean',
    human_body: 'brain',
    history: 'hourglass',
    science: 'atom',
    records: 'lightning',
    statistics: 'statistics',
    psychology: 'brain',
    tech_ai: 'atom',
    economics: 'statistics',
    art_design: 'prism',
    philosophy: 'hourglass',
    food_science: 'protein',
    geography: 'compass',
    mythology: 'lightning',
    etymology: 'printing',
    everyday_physics: 'prism',
  };
  return VALID_SKETCH_SET.has(catFallback[category]) ? catFallback[category] : 'atom';
}

function buildLanguageCardPrompt(input: {
  count: number;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefrLevel: string;
  topic?: string;
  sourceText?: string;
  existingWords: string[];
}) {
  const nativeMeta = getLanguageMeta(input.nativeLang);
  const targetMeta = getLanguageMeta(input.targetLang);
  const examTagsHint = getSmartExamTagsForLang(input.targetLang);
  const needsRomanization = Boolean(targetMeta?.needsRomanization);

  const systemPrompt = `You are a master applied linguist and curriculum designer for Scrolly Word Lab.
Generate strictly valid JSON matching the exact schema requested.
Create practical, memorable, high-utility vocabulary cards for a ${nativeMeta?.englishName || input.nativeLang} (${input.nativeLang}) speaker learning ${targetMeta?.englishName || input.targetLang} (${input.targetLang}) at CEFR level ${input.cefrLevel}.
Every visual query MUST be concrete English words suitable for Giphy/Pexels/Pixabay video search (never meme, reaction, anime, text, quote, caption, or sticker).`;

  const topicContext = input.topic ? `Requested topic/theme: ${input.topic}.` : '';
  const sourceContext = input.sourceText
    ? `\n\nExtract/align vocabulary inspired by this source passage:\n${input.sourceText.slice(0, 6000)}`
    : '';
  const romanizationSpec = needsRomanization
    ? `REQUIRED non-empty Latin romanization (e.g., romaji / pinyin / revised romanization / ALA-LC) because ${input.targetLang} uses non-Latin script`
    : `null or optional phonetic guide`;

  const userPrompt = `Create exactly ${input.count} distinct ${targetMeta?.englishName || input.targetLang} (${input.targetLang}) vocabulary learning card${input.count === 1 ? '' : 's'} for a native ${nativeMeta?.englishName || input.nativeLang} (${input.nativeLang}) learner at CEFR ${input.cefrLevel}.
${topicContext}${sourceContext}

Do NOT repeat any of these existing words: ${input.existingWords.slice(-80).join(', ') || 'none'}.
Suggested relevant exam tags for ${input.targetLang}: ${examTagsHint.join(', ')}.

Return a JSON object: { "cards": [ ... ] } where each item has EXACTLY these keys:
- "word": target-language lemma/phrase in ${input.targetLang}
- "phonetic": accurate IPA enclosed in slashes (e.g. "/.../")
- "romanization": ${romanizationSpec}
- "partOfSpeech": one of "isim" | "sıfat" | "fiil" | "zarf" | "edat"
- "cefrLevel": "${input.cefrLevel}" (or one of "A1" | "A2" | "B1" | "B2" | "C1" | "C2")
- "synonyms": array of 2 concise synonyms in ${input.targetLang}
- "examTags": array of 1-3 relevant tags (e.g. from ${JSON.stringify(examTagsHint.slice(0, 4))})
- "meaningNative": natural concise meaning in ${input.nativeLang}
- "nuanceNative": 1 crisp sentence in ${input.nativeLang} explaining tone/register/usage nuance (max 140 chars)
- "definitionTarget": 1 clear definition sentence in ${input.targetLang}
- "exampleTarget": 1 vivid natural sentence in ${input.targetLang} that CONTAINS "word"
- "exampleNative": natural translation of exampleTarget in ${input.nativeLang}
- "quizOptions": array of 4 distinct meaning choices in ${input.nativeLang} (with 1 exact meaningNative and 3 plausible distractors)
- "correctIndex": 0 | 1 | 2 | 3 matching the right answer in quizOptions
- "visualIntentQueries": {
    "emotionQuery": "2-4 concrete English words for emotional mood",
    "actionQuery": "2-4 concrete English words for observable action",
    "cinematicQuery": "2-4 concrete English words for cinematic scene"
  }`;

  return { systemPrompt, userPrompt };
}

export function buildFactFamilyPrompt(input: {
  cardType: 'fact' | 'myth_fact' | 'timeline';
  count: number;
  categories: CategoryId[];
  topic?: string;
  sourceUrl?: string;
  sourceText?: string;
  extraLangs: EnabledLanguageCode[];
  existingTitles: string[];
  engagementContext: string[];
}) {
  const systemPrompt = `You are the chief scientific & cultural editor for Scrolly (scrolly.live), a multilingual micro-learning discovery feed.
Generate strictly valid JSON matching the exact schema requested.
Every claim MUST be verifiable, accurate, and cite a REAL deep primary https:// source URL (specific NASA/ESA/NOAA/NIH/Nature/Science/Smithsonian/UNESCO/Britannica/university article URL — NEVER a root homepage like https://www.nasa.gov/).
Keep summary_tr/summary_en crisp and DISTINCT from detail_tr/detail_en.
KRİTİK SPOILER KURALI: Hızlı Tahmin kartı başlığı (title_tr / title_en) kesinlikle answer_val sayısını (veya bunun bin/milyon çarpımını, noktalı/virgüllü biçimlerini) İÇEREMEZ; merak uyandıran soru veya etki odaklı bir başlık yaz. (CRITICAL ANTI-SPOILER RULE: title_tr and title_en MUST NEVER reveal answer_val or its scaled/formatted number — write a curiosity-driven or impact-focused headline instead.)

STRICT ANTI-CLICHÉ BAN LIST — NEVER generate or paraphrase these:
1. A teaspoon of neutron star weighing billions of tons
2. Diamond rain on Neptune or Uranus
3. Flamingos being born grey/white
4. Octopuses having 3 hearts
5. Honey never spoiling / 3,000-year-old Egyptian tomb honey
6. The Eiffel Tower growing taller in summer
7. Bananas being botanical berries / strawberries not being berries / bananas being radioactive
8. Sharks being older than trees or Saturn's rings`;

  const extraLangInstruction =
    input.extraLangs.length > 0
      ? `\n- "translations": object keyed by language code(s) ${JSON.stringify(input.extraLangs)}, each containing { "title", "factText", "deepDiveDetail", "quiz": { "question", "options": [3 strings], "correctIndex": 0|1|2, "explanation" } } naturally localized into that language.`
      : `\n- "translations": {} (optional additional language translations)`;

  const typeSpecificBlock =
    input.cardType === 'myth_fact'
      ? `\n- "card_type": "myth_fact"
- "myth_fact_payload": {
    "claim": "common misconception or surprising true statement in English (max 180 chars)",
    "claim_tr": "same swipe claim in Turkish (max 180 chars)",
    "claim_en": "same swipe claim in English (max 180 chars)",
    "verdict": "myth" or "fact",
    "explanation": "clear 1-2 sentence reveal in English",
    "explanation_tr": "clear 1-2 sentence reveal in Turkish",
    "explanation_en": "clear 1-2 sentence reveal in English"
  }`
      : input.cardType === 'timeline'
        ? `\n- "card_type": "timeline"
- "timeline_payload": array of EXACTLY 3 chronological milestone objects ordered from earliest to latest:
  [
    { "year": "e.g. 1928", "sortYear": 1928, "title": "English milestone title", "title_tr": "Turkish milestone title", "title_en": "English milestone title", "detail": "concise English context", "detail_tr": "concise Turkish context", "detail_en": "concise English context" },
    ... (3 items total)
  ]`
        : `\n- "card_type": "fact"`;

  const sourceConstraint = input.sourceText
    ? `\n\nBase the card(s) strictly on facts from this source URL (${input.sourceUrl || 'provided text'}):\n${input.sourceText.slice(0, 12000)}\nUse "${input.sourceUrl || ''}" as source_url if it is a deep URL.`
    : '';

  const engagementBlock =
    input.engagementContext.length > 0
      ? `\nHigh-engagement examples for tone inspiration:\n${input.engagementContext.slice(0, 5).join('\n')}`
      : '';

  const userPrompt = `Create exactly ${input.count} brand-new ${input.cardType} card${input.count === 1 ? '' : 's'} distributed across categories: ${input.categories.join(', ')}.
${input.topic ? `Topic focus: ${input.topic}.` : ''}${sourceConstraint}${engagementBlock}

Forbidden existing titles (DO NOT duplicate or paraphrase):
${input.existingTitles.slice(-80).join(' | ') || 'none'}

Available sketch_type values (pick one exact value):
${VALID_SKETCH_TYPES.slice(0, 70).join(', ')}

Return a JSON object { "cards": [ ... ] } where each item has EXACTLY these keys:
- "slug": lowercase ASCII kebab-case slug
- "category": one of ${JSON.stringify(ALL_CATEGORY_IDS)}
- "title_tr": punchy curiosity/impact Turkish headline (max 95 chars, MUST NOT contain answer_val number or its scaled/formatted equivalent)
- "title_en": punchy curiosity/impact English headline (max 95 chars, MUST NOT contain answer_val number or its scaled/formatted equivalent)
- "summary_tr": 1-2 engaging Turkish sentences (max 220 chars, distinct from detail_tr)
- "summary_en": 1-2 engaging English sentences (max 220 chars, distinct from detail_en)
- "detail_tr": deeper Turkish mechanism (2-3 sentences, max 420 chars)
- "detail_en": deeper English mechanism (2-3 sentences, max 420 chars)
- "question_tr": interactive numerical estimation prompt in Turkish ending in "?"
- "question_en": interactive numerical estimation prompt in English ending in "?"
- "unit_tr": short Turkish unit string (e.g. "km", "%", "yıl", "")
- "unit_en": short English unit string (e.g. "km", "%", "years", "")
- "min_val": realistic minimum slider number < max_val
- "max_val": realistic maximum slider number > min_val
- "answer_val": exact verified number between min_val and max_val
- "quiz_tr": { "question": conceptual WHY/HOW question in Turkish, "options": [3 distinct conceptual strings], "correctIndex": 0|1|2, "explanation": "concise TR takeaway" }
- "quiz_en": { "question": conceptual WHY/HOW question in English, "options": [3 distinct conceptual strings], "correctIndex": 0|1|2, "explanation": "concise EN takeaway" }
- "sketch_type": exact value from sketch_type list
- "visualIntentQueries": {
    "emotionQuery": "2-4 concrete English words for emotional tone",
    "actionQuery": "2-4 concrete English words for physical action",
    "cinematicQuery": "2-4 concrete English words for visual scene"
  }
- "source_name": authoritative institution or journal name
- "source_url": real deep https:// article/DOI URL (NEVER a root homepage)${extraLangInstruction}${typeSpecificBlock}`;

  return { systemPrompt, userPrompt };
}

function buildMultilingualTranslationsJson(
  rawTranslations: unknown,
  slug: string,
  base: {
    titleTr: string;
    titleEn: string;
    summaryTr: string;
    summaryEn: string;
    detailTr: string;
    detailEn: string;
    questionTr: string;
    questionEn: string;
    unitTr: string;
    unitEn: string;
    minVal: number;
    maxVal: number;
    answerVal: number;
    sourceName: string;
    sourceUrl: string;
    quizTr: FactQuizContent | null;
    quizEn: FactQuizContent | null;
  }
): Partial<Record<string, Partial<LocalizedContent>>> {
  const out: Partial<Record<string, Partial<LocalizedContent>>> = {
    tr: {
      slug,
      title: base.titleTr,
      factText: base.summaryTr,
      deepDiveDetail: base.detailTr,
      sourceHint: base.sourceName,
      sourceName: base.sourceName,
      sourceUrl: base.sourceUrl,
      ...(base.quizTr ? { quiz: base.quizTr } : {}),
      guessChallenge: {
        type: 'slider',
        prompt: base.questionTr,
        min: base.minVal,
        max: base.maxVal,
        unit: base.unitTr,
        correctValue: base.answerVal,
      },
    },
    en: {
      slug,
      title: base.titleEn,
      factText: base.summaryEn,
      deepDiveDetail: base.detailEn,
      sourceHint: base.sourceName,
      sourceName: base.sourceName,
      sourceUrl: base.sourceUrl,
      ...(base.quizEn ? { quiz: base.quizEn } : {}),
      guessChallenge: {
        type: 'slider',
        prompt: base.questionEn,
        min: base.minVal,
        max: base.maxVal,
        unit: base.unitEn,
        correctValue: base.answerVal,
      },
    },
  };

  if (rawTranslations && typeof rawTranslations === 'object' && !Array.isArray(rawTranslations)) {
    for (const [rawLang, rawVal] of Object.entries(rawTranslations as Record<string, unknown>)) {
      const langCode = normalizeEnabledLanguage(rawLang);
      if (!langCode || langCode === 'tr' || langCode === 'en') continue;
      if (!rawVal || typeof rawVal !== 'object') continue;
      const obj = rawVal as Record<string, unknown>;
      const title = String(obj.title || '').trim();
      const factText = String(obj.factText || obj.summary || '').trim();
      const deepDiveDetail = String(obj.deepDiveDetail || obj.detail || '').trim();
      if (!title || !factText) continue;
      const quiz = normalizeQuiz(obj.quiz, deepDiveDetail || factText);
      out[langCode] = {
        slug,
        title,
        factText,
        ...(deepDiveDetail ? { deepDiveDetail } : {}),
        sourceHint: base.sourceName,
        sourceName: base.sourceName,
        sourceUrl: base.sourceUrl,
        ...(quiz ? { quiz } : {}),
      };
    }
  }

  return out;
}

function normalizeTimelinePayload(raw: unknown): TimelineEventItem[] | null {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const normalized: Array<TimelineEventItem & { sortYear: number }> = [];

  for (const item of raw.slice(0, 3)) {
    if (!item || typeof item !== 'object') return null;
    const obj = item as Record<string, unknown>;
    const year = String(obj.year || '').trim();
    const titleEn = String(obj.title_en || obj.title || '').trim();
    const titleTr = String(obj.title_tr || obj.title || titleEn).trim();
    const detailEn = String(obj.detail_en || obj.detail || '').trim();
    const detailTr = String(obj.detail_tr || obj.detail || detailEn).trim();
    if (!year || (!titleEn && !titleTr)) return null;

    const yearNumMatch = /-?\d{1,6}/.exec(year.replace(/,/g, ''));
    const parsedYear = Number(obj.sortYear ?? (yearNumMatch ? Number(yearNumMatch[0]) : normalized.length));
    const isBce = /bce|bc|m\.?ö/i.test(year);
    const sortYear = isBce && parsedYear > 0 ? -parsedYear : parsedYear;

    normalized.push({
      year,
      sortYear: Number.isFinite(sortYear) ? sortYear : normalized.length,
      title: titleEn || titleTr,
      title_tr: titleTr,
      title_en: titleEn || titleTr,
      detail: detailEn || detailTr,
      detail_tr: detailTr,
      detail_en: detailEn || detailTr,
    });
  }

  if (normalized.length !== 3) return null;
  normalized.sort((a, b) => a.sortYear - b.sortYear);
  return normalized;
}

function normalizeMythFactPayload(raw: unknown, fallbackTitleEn: string, fallbackDetailEn: string): MythFactPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const claimEn = String(obj.claim_en || obj.claim || fallbackTitleEn).trim();
  const claimTr = String(obj.claim_tr || obj.claim || claimEn).trim();
  const verdictRaw = String(obj.verdict || '').trim().toLowerCase();
  const verdict: 'myth' | 'fact' = verdictRaw === 'fact' ? 'fact' : 'myth';
  const explanationEn = String(obj.explanation_en || obj.explanation || fallbackDetailEn).trim();
  const explanationTr = String(obj.explanation_tr || obj.explanation || explanationEn).trim();
  if (!claimEn && !claimTr) return null;
  return {
    claim: claimEn || claimTr,
    claim_tr: claimTr,
    claim_en: claimEn || claimTr,
    verdict,
    explanation: explanationEn || explanationTr,
    explanation_tr: explanationTr,
    explanation_en: explanationEn || explanationTr,
  };
}

function validateLanguageCandidate(
  raw: unknown,
  nativeLang: EnabledLanguageCode,
  targetLang: EnabledLanguageCode,
  defaultCefr: string,
  seenWords: Set<string>
): GeneratedLanguagePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const word = String(item.word || '').trim();
  const phonetic = String(item.phonetic || '').trim();
  if (!word || word.length < 2 || seenWords.has(word.toLowerCase())) return null;
  if (!phonetic.startsWith('/') || !phonetic.endsWith('/') || phonetic.includes('…')) return null;

  const targetMeta = getLanguageMeta(targetLang);
  const romanizationRaw = typeof item.romanization === 'string' ? item.romanization.trim() : '';
  if (targetMeta?.needsRomanization && !romanizationRaw) {
    return null;
  }

  const meaningNative = String(item.meaningNative || item.meaningTr || '').trim();
  const definitionTarget = String(item.definitionTarget || item.definitionEn || '').trim();
  const exampleTarget = String(item.exampleTarget || item.exampleEn || '').trim();
  const exampleNative = String(item.exampleNative || item.exampleTr || '').trim();
  const nuanceNative = String(item.nuanceNative || '').trim();
  if (!meaningNative || !definitionTarget || !exampleTarget || !exampleNative) {
    return null;
  }

  const rawQuizOpts = Array.isArray(item.quizOptions)
    ? item.quizOptions.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
    : [];
  if (
    (rawQuizOpts.length !== 3 && rawQuizOpts.length !== 4) ||
    new Set(rawQuizOpts.map((o) => o.toLowerCase())).size !== rawQuizOpts.length
  ) {
    return null;
  }
  const correctIndex = Number(item.correctIndex);
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= rawQuizOpts.length) {
    return null;
  }

  const rawCefr = String(item.cefrLevel || defaultCefr).trim().toUpperCase();
  const cefrLevel = /^(A1|A2|B1|B2|C1|C2|B1\/B2|B2\/C1|C1\/C2)$/.test(rawCefr)
    ? rawCefr
    : defaultCefr;

  const wordLower = word.toLowerCase();
  const synSet = new Set<string>([wordLower]);
  const synonyms: string[] = [];
  if (Array.isArray(item.synonyms)) {
    for (const s of item.synonyms) {
      const clean = String(s || '').trim().slice(0, 40);
      if (clean && !synSet.has(clean.toLowerCase())) {
        synSet.add(clean.toLowerCase());
        synonyms.push(clean);
        if (synonyms.length >= 3) break;
      }
    }
  }

  const defaultExams = getSmartExamTagsForLang(targetLang);
  const rawExamTags = Array.isArray(item.examTags)
    ? item.examTags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 4)
    : [];
  const examTags = rawExamTags.length > 0 ? rawExamTags : defaultExams.slice(0, 2);

  const rawVisuals = (item.visualIntentQueries && typeof item.visualIntentQueries === 'object'
    ? item.visualIntentQueries
    : {}) as Record<string, unknown>;
  const visualIntentQueries = buildVisualIntentQueries({
    emotionQuery: typeof rawVisuals.emotionQuery === 'string' ? rawVisuals.emotionQuery : undefined,
    actionQuery: typeof rawVisuals.actionQuery === 'string' ? rawVisuals.actionQuery : undefined,
    cinematicQuery: typeof rawVisuals.cinematicQuery === 'string' ? rawVisuals.cinematicQuery : undefined,
    gifQuery: typeof item.gifQuery === 'string' ? item.gifQuery : undefined,
    word: targetLang === 'en' ? word : undefined,
    summary: definitionTarget,
  });

  const slugWord = word
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'word';

  return {
    cardType: 'language',
    id: `vocab-${targetLang}-${nativeLang}-${slugWord}-${Date.now().toString(36).slice(-5)}`,
    word,
    phonetic,
    partOfSpeech: normalizePartOfSpeech(item.partOfSpeech),
    cefrLevel,
    synonyms,
    targetLang,
    nativeLang,
    romanization: romanizationRaw || null,
    examTags,
    nuanceNative: nuanceNative || meaningNative,
    meaningNative,
    meaningTr: meaningNative,
    definitionTarget,
    definitionEn: definitionTarget,
    exampleTarget,
    exampleEn: exampleTarget,
    exampleNative,
    exampleTr: exampleNative,
    quizOptions:
      rawQuizOpts.length === 4
        ? [rawQuizOpts[0], rawQuizOpts[1], rawQuizOpts[2], rawQuizOpts[3]]
        : [rawQuizOpts[0], rawQuizOpts[1], rawQuizOpts[2]],
    correctIndex: correctIndex as 0 | 1 | 2 | 3,
    gifQuery: sanitizeVisualIntentQuery(visualIntentQueries.actionQuery) || visualIntentQueries.cinematicQuery,
    visualIntentQueries,
  };
}

async function validateFactCandidate(
  raw: unknown,
  cardType: 'fact' | 'myth_fact' | 'timeline',
  options: {
    fallbackCategory: CategoryId;
    groundedUrls: string[];
    providedSourceUrl?: string;
    existingSlugs: Set<string>;
    existingTitles: string[];
    existingSummaries: string[];
    skipUrlVerify: boolean;
    allowNeedsReview: boolean;
    budget?: RequestBudget;
  }
): Promise<GeneratedFactPayload | null> {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;

  if (isBannedCliche(item)) return null;

  const rawCat = String(item.category || options.fallbackCategory).trim().toLowerCase();
  const category: CategoryId = VALID_CATEGORY_SET.has(rawCat)
    ? (rawCat as CategoryId)
    : options.fallbackCategory;

  const titleTr = String(item.title_tr || '').trim();
  const titleEn = String(item.title_en || '').trim();
  const summaryTr = String(item.summary_tr || '').trim();
  const summaryEn = String(item.summary_en || '').trim();
  const detailTr = String(item.detail_tr || '').trim();
  const detailEn = String(item.detail_en || '').trim();
  const questionTr = String(item.question_tr || '').trim();
  const questionEn = String(item.question_en || '').trim();
  const sourceName = String(item.source_name || '').trim();

  if (
    !titleTr ||
    !titleEn ||
    !summaryTr ||
    !summaryEn ||
    !detailTr ||
    !detailEn ||
    !questionTr ||
    !questionEn ||
    !sourceName
  ) {
    return null;
  }

  if (
    normalizeDedupText(summaryTr) === normalizeDedupText(detailTr) ||
    normalizeDedupText(summaryEn) === normalizeDedupText(detailEn)
  ) {
    return null;
  }

  const dedupCheck = isNearDuplicateFactText(
    { titleEn, titleTr, summaryEn, summaryTr },
    { titles: options.existingTitles, summaries: options.existingSummaries }
  );
  if (dedupCheck.duplicate) {
    return null;
  }

  const rawSourceUrl = String(item.source_url || '').trim();
  const candidateUrls = [
    ...(rawSourceUrl && /^https:\/\//i.test(rawSourceUrl) && !isRootOrGenericUrl(rawSourceUrl)
      ? [rawSourceUrl]
      : []),
    ...(options.providedSourceUrl &&
    /^https:\/\//i.test(options.providedSourceUrl) &&
    !isRootOrGenericUrl(options.providedSourceUrl)
      ? [options.providedSourceUrl]
      : []),
    ...options.groundedUrls,
  ];

  const chosenSourceUrl = candidateUrls[0] || '';
  if (!chosenSourceUrl || !/^https:\/\/[^\s]+$/i.test(chosenSourceUrl) || isRootOrGenericUrl(chosenSourceUrl)) {
    return null;
  }

  let verifiedUrl = chosenSourceUrl;
  let verificationStatus: 'verified' | 'needs_review';

  if (options.skipUrlVerify) {
    verificationStatus =
      options.providedSourceUrl || options.groundedUrls.includes(chosenSourceUrl)
        ? 'verified'
        : 'needs_review';
  } else {
    const verifyTimeoutMs = options.budget
      ? options.budget.clampTimeoutMs(SOURCE_VERIFY_TIMEOUT_MS)
      : SOURCE_VERIFY_TIMEOUT_MS;
    const check = await verifySourceUrlLive(chosenSourceUrl, verifyTimeoutMs);
    if (check.ok) {
      verifiedUrl = check.finalUrl;
      verificationStatus = 'verified';
    } else if (
      options.allowNeedsReview &&
      (check.status === 401 || check.status === 403 || check.status === 0) &&
      !isRootOrGenericUrl(chosenSourceUrl) &&
      !isSourceUrlPolicyViolation(check.reason)
    ) {
      verificationStatus = 'needs_review';
    } else {
      // Never publish broken/404/root links or policy-violating URLs
      return null;
    }
  }

  const rawMin = Number(item.min_val);
  const rawMax = Number(item.max_val);
  const rawAnswer = Number(item.answer_val);
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || !Number.isFinite(rawAnswer)) {
    return null;
  }
  const minVal = Math.min(rawMin, rawMax);
  const maxVal = rawMax <= minVal ? minVal + 10 : rawMax;
  const answerVal = Math.min(maxVal, Math.max(minVal, rawAnswer));

  let slug = normalizeSlug(item.slug, titleEn);
  if (options.existingSlugs.has(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const quizTr = normalizeQuiz(item.quiz_tr, detailTr);
  const quizEn = normalizeQuiz(item.quiz_en, detailEn);
  const sketchType = normalizeSketchType(item.sketch_type, category);

  const rawVisuals = (item.visualIntentQueries && typeof item.visualIntentQueries === 'object'
    ? item.visualIntentQueries
    : {}) as Record<string, unknown>;
  const visualIntentQueries = buildVisualIntentQueries({
    emotionQuery: typeof rawVisuals.emotionQuery === 'string' ? rawVisuals.emotionQuery : undefined,
    actionQuery: typeof rawVisuals.actionQuery === 'string' ? rawVisuals.actionQuery : undefined,
    cinematicQuery: typeof rawVisuals.cinematicQuery === 'string' ? rawVisuals.cinematicQuery : undefined,
    visualQuery: typeof item.visual_query === 'string' ? item.visual_query : undefined,
    title: titleEn,
    summary: summaryEn,
    category,
  });

  const mythFactPayload =
    cardType === 'myth_fact'
      ? normalizeMythFactPayload(item.myth_fact_payload, titleEn, detailEn)
      : null;
  if (cardType === 'myth_fact' && !mythFactPayload) return null;

  const timelinePayload =
    cardType === 'timeline' ? normalizeTimelinePayload(item.timeline_payload) : null;
  if (cardType === 'timeline' && !timelinePayload) return null;

  const unitTr = String(item.unit_tr || '').trim();
  const unitEn = String(item.unit_en || '').trim();

  const translations = buildMultilingualTranslationsJson(item.translations, slug, {
    titleTr,
    titleEn,
    summaryTr,
    summaryEn,
    detailTr,
    detailEn,
    questionTr,
    questionEn,
    unitTr,
    unitEn,
    minVal,
    maxVal,
    answerVal,
    sourceName,
    sourceUrl: verifiedUrl,
    quizTr,
    quizEn,
  });

  return {
    cardType,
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
    unit_tr: unitTr,
    unit_en: unitEn,
    min_val: minVal,
    max_val: maxVal,
    answer_val: answerVal,
    sketch_type: sketchType,
    visual_query: visualIntentQueries.cinematicQuery,
    gif_query: visualIntentQueries.actionQuery,
    visual_intent_queries: visualIntentQueries,
    quiz_tr: quizTr,
    quiz_en: quizEn,
    translations,
    source_name: sourceName,
    source_url: verifiedUrl,
    verification_status: verificationStatus,
    ...(mythFactPayload ? { myth_fact_payload: mythFactPayload } : {}),
    ...(timelinePayload ? { timeline_payload: timelinePayload } : {}),
  };
}

/**
 * Unified Gemini Structured-JSON Card Generator supporting `fact`, `language`,
 * `myth_fact`, and `timeline` cards across all 17 categories & 12 active languages.
 */
export async function generateUnifiedCards(
  input: GenerateCardInput
): Promise<GenerateCardsResult> {
  const budget = input.budget ?? createRequestBudget(AI_CARD_REQUEST_BUDGET_MS);
  const cardType: UnifiedCardType =
    input.cardType === 'language' ||
    input.cardType === 'myth_fact' ||
    input.cardType === 'timeline'
      ? input.cardType
      : 'fact';
  const count = Math.max(1, Math.min(6, Math.floor(Number(input.count ?? 1))));

  let sourceExtracted: GenerateCardsResult['sourceExtracted'] | undefined;
  let sourceText = input.sourceText ? truncateUtf8ToBytes(input.sourceText.trim(), SOURCE_FETCH_MAX_TEXT_BYTES) : '';
  let resolvedSourceUrl = input.sourceUrl?.trim() || undefined;

  if (resolvedSourceUrl && !sourceText) {
    const extracted = await fetchAndSanitizeSourceUrl(resolvedSourceUrl, { budget });
    resolvedSourceUrl = extracted.finalUrl;
    sourceText = extracted.text;
    sourceExtracted = {
      finalUrl: extracted.finalUrl,
      pageTitle: extracted.pageTitle,
      charCount: extracted.text.length,
    };
  } else if (resolvedSourceUrl) {
    const validatedUrl = await assertPublicHttpTarget(resolvedSourceUrl, { requireHttps: true });
    resolvedSourceUrl = validatedUrl.toString();
  }

  if (cardType === 'language') {
    const nativeLang = normalizeEnabledLanguage(input.nativeLang) ?? 'tr';
    let targetLang = normalizeEnabledLanguage(input.targetLang) ?? getDefaultTargetLang(nativeLang);
    if (targetLang === nativeLang) {
      targetLang = getDefaultTargetLang(nativeLang);
    }
    const rawCefr = String(input.cefrLevel || 'B2').trim().toUpperCase();
    const cefrLevel = /^(A1|A2|B1|B2|C1|C2)$/.test(rawCefr) ? rawCefr : 'B2';

    const { systemPrompt, userPrompt } = buildLanguageCardPrompt({
      count,
      nativeLang,
      targetLang,
      cefrLevel,
      topic: input.topic,
      sourceText: sourceText || undefined,
      existingWords: input.existingWords ?? [],
    });

    const llm = await callStructuredLlm({
      systemPrompt,
      userPrompt,
      useSearchGrounding: false,
      budget,
    });
    if (!llm.ok || !llm.payload) {
      return {
        ok: false,
        cardType,
        modelUsed: llm.model || null,
        facts: [],
        languageCards: [],
        ...(sourceExtracted ? { sourceExtracted } : {}),
        rejectedCount: 0,
        error: llm.error || 'llm_generation_failed',
      };
    }

    const rawCards = Array.isArray(llm.payload.cards)
      ? llm.payload.cards
      : Array.isArray(llm.payload.vocabulary)
        ? llm.payload.vocabulary
        : [];
    const seenWords = new Set((input.existingWords ?? []).map((w) => w.trim().toLowerCase()));
    const languageCards: GeneratedLanguagePayload[] = [];
    let rejectedCount = 0;

    for (const candidate of rawCards) {
      const valid = validateLanguageCandidate(candidate, nativeLang, targetLang, cefrLevel, seenWords);
      if (!valid) {
        rejectedCount += 1;
        continue;
      }
      seenWords.add(valid.word.toLowerCase());
      languageCards.push(valid);
      if (languageCards.length >= count) break;
    }

    return {
      ok: languageCards.length > 0,
      cardType,
      modelUsed: llm.model,
      facts: [],
      languageCards,
      ...(sourceExtracted ? { sourceExtracted } : {}),
      rejectedCount,
      ...(languageCards.length === 0 ? { error: 'no_valid_language_cards' } : {}),
    };
  }

  const fallbackCategory: CategoryId =
    input.category && VALID_CATEGORY_SET.has(input.category) ? input.category : 'science';
  const extraLangs = Array.from(
    new Set(
      [
        ...(input.targetLanguages ?? []),
        ...(input.nativeLang ? [input.nativeLang] : []),
        ...(input.targetLang ? [input.targetLang] : []),
      ]
        .map((l) => normalizeEnabledLanguage(l))
        .filter((l): l is EnabledLanguageCode => Boolean(l) && l !== 'tr' && l !== 'en')
    )
  ).slice(0, 4);

  const existingSlugs = new Set(input.existingSlugs ?? []);
  const existingTitles = [...(input.existingTitles ?? [])];
  const existingSummaries = [...(input.existingSummaries ?? [])];

  const { systemPrompt, userPrompt } = buildFactFamilyPrompt({
    cardType,
    count,
    categories: [fallbackCategory],
    topic: input.topic,
    sourceUrl: resolvedSourceUrl,
    sourceText: sourceText || undefined,
    extraLangs,
    existingTitles,
    engagementContext: input.engagementContext ?? [],
  });

  const useSearch = Boolean(input.useSearchGrounding ?? !sourceText);
  const llm = await callStructuredLlm({
    systemPrompt,
    userPrompt,
    useSearchGrounding: useSearch,
    budget,
    reserveMs: input.skipUrlVerify ? 0 : 2_500,
  });

  if (!llm.ok || !llm.payload) {
    return {
      ok: false,
      cardType,
      modelUsed: llm.model || null,
      facts: [],
      languageCards: [],
      ...(sourceExtracted ? { sourceExtracted } : {}),
      rejectedCount: 0,
      error: llm.error || 'llm_generation_failed',
    };
  }

  const rawCards = Array.isArray(llm.payload.cards)
    ? llm.payload.cards
    : Array.isArray(llm.payload.facts)
      ? llm.payload.facts
      : [];

  const boundedCandidates = rawCards.slice(0, Math.max(count + 2, 6));
  const validatedCandidates = await mapWithConcurrency(
    boundedCandidates,
    SOURCE_VERIFY_CONCURRENCY,
    async (candidate) =>
      validateFactCandidate(candidate, cardType, {
        fallbackCategory,
        groundedUrls: llm.groundedUrls,
        providedSourceUrl: resolvedSourceUrl,
        existingSlugs,
        existingTitles,
        existingSummaries,
        skipUrlVerify: Boolean(input.skipUrlVerify),
        allowNeedsReview: Boolean(input.allowNeedsReview),
        budget,
      })
  );

  const facts: GeneratedFactPayload[] = [];
  let rejectedCount = 0;

  for (const valid of validatedCandidates) {
    if (!valid) {
      rejectedCount += 1;
      continue;
    }

    const batchDup = isNearDuplicateFactText(
      {
        titleEn: valid.title_en,
        titleTr: valid.title_tr,
        summaryEn: valid.summary_en,
        summaryTr: valid.summary_tr,
      },
      { titles: existingTitles, summaries: existingSummaries }
    );
    if (batchDup.duplicate) {
      rejectedCount += 1;
      continue;
    }

    let finalSlug = valid.slug;
    if (existingSlugs.has(finalSlug)) {
      finalSlug = `${finalSlug}-${Date.now().toString(36).slice(-4)}`;
    }
    const dedupedCard = finalSlug === valid.slug ? valid : { ...valid, slug: finalSlug };

    existingSlugs.add(dedupedCard.slug);
    existingTitles.push(dedupedCard.title_en, dedupedCard.title_tr);
    existingSummaries.push(dedupedCard.summary_en, dedupedCard.summary_tr);
    facts.push(dedupedCard);
    if (facts.length >= count) break;
  }

  return {
    ok: facts.length > 0,
    cardType,
    modelUsed: llm.model,
    facts,
    languageCards: [],
    ...(sourceExtracted ? { sourceExtracted } : {}),
    rejectedCount,
    ...(facts.length === 0 ? { error: budget.isExpired() ? 'request_timeout' : 'no_valid_cards_generated' } : {}),
  };
}
