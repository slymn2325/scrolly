import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Language } from '@/i18n/translations';
import {
  sanitizeAttribution,
  toDbAttributionFields,
  type FirstTouchAttribution,
} from '@/lib/attribution';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import {
  getMemoryProfileMap,
  getProfileByDeviceId,
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeNonNegInt,
  sanitizeStringArray,
  sanitizeVocabNotebook,
} from '@/lib/dbActions';
import { isDisposableEmailDomain } from '@/lib/disposableDomains';
import { sendOtpEmail } from '@/lib/mailer';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import type {
  AccountPlan,
  AccountProgressSummary,
  AuthUserDto,
  GuestMergeMode,
  LocalMemorySnapshot,
} from '@/types/auth';
import type { SavedVocabularyEntry } from '@/types/vocabulary';

export const SESSION_COOKIE_NAME = 'scrolly_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const PENDING_MERGE_COOKIE_NAME = 'scrolly_pending_merge';
export const OTP_TTL_SECONDS = 480; // 8 minutes
export const PENDING_MERGE_TTL_SECONDS = OTP_TTL_SECONDS; // 8 minutes (matches OTP flow window)
export const OTP_COOLDOWN_SECONDS = 60;
export const OTP_HOURLY_EMAIL_LIMIT = 5;
export const OTP_HOURLY_IP_LIMIT = 12;
export const OTP_MAX_ATTEMPTS = 5;

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const GENERIC_NICKNAME_PATTERN =
  /^(?:merak\s+k[aâ]şifi|meraklı\s+k[aâ]şif|curiosity\s+explorer|k[aâ]şif|explorer)(?:\s*#\s*\d+)?$/i;

type MemoryUserRecord = AuthUserDto;

interface PendingMergeMeta {
  existingAccountSummary: AccountProgressSummary;
  guestSummary: AccountProgressSummary;
}

interface MemorySessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAtMs: number;
  lastSeenAtMs: number;
  createdAtMs: number;
  pendingMergeGuestId?: string | null;
  pendingMergeMeta?: PendingMergeMeta | null;
}

interface MemoryGuestMergeRecord {
  mode: GuestMergeMode;
  completedAt: string;
}

interface MemoryOtpRecord {
  id: string;
  email: string;
  canonicalEmail: string;
  codeHash: string;
  expiresAtMs: number;
  attempts: number;
  consumedAtMs: number | null;
  ipHash: string;
  createdAtMs: number;
}

declare global {
  var __scrollyMemoryUsersById: Map<string, MemoryUserRecord> | undefined;
  var __scrollyMemoryUserIdByEmail: Map<string, string> | undefined;
  var __scrollyMemorySessionsByHash: Map<string, MemorySessionRecord> | undefined;
  var __scrollyMemoryGuestMerges: Map<string, MemoryGuestMergeRecord> | undefined;
  var __scrollyMemoryOtps: MemoryOtpRecord[] | undefined;
  var __scrollyMemoryUserActiveDate: Map<string, string> | undefined;
}

export function getMemoryUsersById(): Map<string, MemoryUserRecord> {
  if (!globalThis.__scrollyMemoryUsersById) {
    globalThis.__scrollyMemoryUsersById = new Map<string, MemoryUserRecord>();
  }
  return globalThis.__scrollyMemoryUsersById;
}

export function normalizeAccountPlan(raw: unknown): AccountPlan {
  return raw === 'pro' ? 'pro' : 'starter';
}

export async function getUserPlanById(userId: string): Promise<AccountPlan> {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return 'starter';

  if (!hasDatabaseUrl()) {
    const user = getMemoryUsersById().get(cleanId);
    return normalizeAccountPlan(user?.plan);
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{ plan: string | null }>(
    `SELECT plan FROM users WHERE id = $1 LIMIT 1`,
    [cleanId]
  );
  return normalizeAccountPlan(res.rows[0]?.plan);
}

export function setMemoryUserPlan(userId: string, plan: AccountPlan): void {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return;
  const map = getMemoryUsersById();
  const existing = map.get(cleanId);
  if (existing) {
    map.set(cleanId, { ...existing, plan: normalizeAccountPlan(plan), updatedAt: new Date().toISOString() });
  }
}

function getMemoryUserIdByEmail(): Map<string, string> {
  if (!globalThis.__scrollyMemoryUserIdByEmail) {
    globalThis.__scrollyMemoryUserIdByEmail = new Map<string, string>();
  }
  return globalThis.__scrollyMemoryUserIdByEmail;
}

function getMemorySessionsByHash(): Map<string, MemorySessionRecord> {
  if (!globalThis.__scrollyMemorySessionsByHash) {
    globalThis.__scrollyMemorySessionsByHash = new Map<string, MemorySessionRecord>();
  }
  return globalThis.__scrollyMemorySessionsByHash;
}

function getMemoryGuestMerges(): Map<string, MemoryGuestMergeRecord> {
  if (!globalThis.__scrollyMemoryGuestMerges) {
    globalThis.__scrollyMemoryGuestMerges = new Map<string, MemoryGuestMergeRecord>();
  }
  return globalThis.__scrollyMemoryGuestMerges;
}

function getMemoryOtps(): MemoryOtpRecord[] {
  if (!globalThis.__scrollyMemoryOtps) {
    globalThis.__scrollyMemoryOtps = [];
  }
  return globalThis.__scrollyMemoryOtps;
}

function getMemoryUserActiveDateMap(): Map<string, string> {
  if (!globalThis.__scrollyMemoryUserActiveDate) {
    globalThis.__scrollyMemoryUserActiveDate = new Map<string, string>();
  }
  return globalThis.__scrollyMemoryUserActiveDate;
}

let weakPepperWarned = false;

function getOtpPepper(): string {
  const secret =
    process.env.AUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim() || '';
  if (secret) {
    if (process.env.NODE_ENV === 'production' && secret.length < 32 && !weakPepperWarned) {
      weakPepperWarned = true;
      console.error(
        '[lib/auth] AUTH_SECRET/SESSION_SECRET is shorter than 32 characters in production.'
      );
    }
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'AUTH_SECRET (or SESSION_SECRET) must be set in production — refusing insecure OTP/session pepper.'
    );
  }
  return 'scrolly-dev-otp-pepper';
}

/**
 * Normalize for display / OTP targeting (lowercase trim).
 */
export function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

/**
 * Canonical identity key: Gmail/Googlemail +tag and dot stripping so
 * a.b+tag@gmail.com === ab@gmail.com.
 */
export function canonicalizeEmail(raw: unknown): string {
  const normalized = normalizeEmail(raw);
  if (!normalized.includes('@')) return normalized;
  const [localRaw, domainRaw] = normalized.split('@');
  const domain = domainRaw === 'googlemail.com' ? 'gmail.com' : domainRaw;
  let local = localRaw.split('+')[0] || localRaw;
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

function signScopedAuthCookie(domain: 'session-cookie' | 'pending-merge-cookie', rawToken: string): string {
  const sig = createHmac('sha256', getOtpPepper())
    .update(`${domain}:${rawToken}`)
    .digest('base64url');
  return `${rawToken}.${sig}`;
}

function unsignScopedAuthCookie(
  domain: 'session-cookie' | 'pending-merge-cookie',
  cookieValue: string
): string | null {
  const raw = String(cookieValue || '').trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const token = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!token || !sig) return null;
  const expected = createHmac('sha256', getOtpPepper())
    .update(`${domain}:${token}`)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return token;
}

function signSessionToken(rawToken: string): string {
  return signScopedAuthCookie('session-cookie', rawToken);
}

function unsignSessionToken(cookieValue: string): string | null {
  return unsignScopedAuthCookie('session-cookie', cookieValue);
}

function signPendingMergeToken(rawToken: string): string {
  return signScopedAuthCookie('pending-merge-cookie', rawToken);
}

function unsignPendingMergeToken(cookieValue: string): string | null {
  return unsignScopedAuthCookie('pending-merge-cookie', cookieValue);
}

export function isValidEmailFormat(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && EMAIL_FORMAT_REGEX.test(email);
}

function hashOtpCode(email: string, code: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:otp:${email}:${code}`)
    .digest('hex');
}

function hashSessionToken(rawToken: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:session:${rawToken}`)
    .digest('hex');
}

function hashClientIp(ip: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:ip:${ip || 'unknown'}`)
    .digest('hex');
}

function timingSafeHexMatch(expectedHex: string, actualHex: string): boolean {
  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(actualHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function shouldUseSecureCookie(request?: Request): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  if (!request) return true;
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto !== 'https') {
    const hostHeader = (request.headers.get('host') || '').split(',')[0]?.trim().toLowerCase() || '';
    const hostWithoutPort = hostHeader.replace(/:\d+$/, '');
    if (hostWithoutPort === 'localhost' || hostWithoutPort === '127.0.0.1') {
      return false;
    }
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return false;
      }
    } catch {
      // Fallback to secure in production
    }
  }
  return true;
}

export function readSessionCookieFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  const prefix = `${SESSION_COOKIE_NAME}=`;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      let raw = trimmed.slice(prefix.length).trim();
      if (!raw) return null;
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
      // Prefer HMAC-signed cookies; accept unsigned only outside production for migration.
      const unsigned = unsignSessionToken(raw);
      if (unsigned) return unsigned;
      if (process.env.NODE_ENV !== 'production' && !raw.includes('.')) {
        return raw;
      }
      return null;
    }
  }
  return null;
}

/** Build the HttpOnly cookie value (HMAC-signed opaque token). */
export function buildSignedSessionCookieValue(rawToken: string): string {
  return signSessionToken(rawToken);
}

export function buildSignedPendingMergeCookieValue(rawToken: string): string {
  return signPendingMergeToken(rawToken);
}

export function readPendingMergeCookieFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  const prefix = `${PENDING_MERGE_COOKIE_NAME}=`;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      let raw = trimmed.slice(prefix.length).trim();
      if (!raw) return null;
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
      return unsignPendingMergeToken(raw);
    }
  }
  return null;
}

export function hasPendingMergeCookieInRequest(request: Request): boolean {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return false;
  const prefix = `${PENDING_MERGE_COOKIE_NAME}=`;
  return cookieHeader.split(';').some((part) => part.trim().startsWith(prefix));
}

function isGenericNickname(name: string): boolean {
  const clean = name.trim();
  if (!clean) return true;
  return GENERIC_NICKNAME_PATTERN.test(clean);
}

function pickPreferredNickname(...candidates: Array<string | undefined | null>): string {
  const cleaned = candidates
    .map((c) => (typeof c === 'string' ? sanitizeDisplayText(c, 28) : ''))
    .filter(Boolean);
  const custom = cleaned.find((c) => !isGenericNickname(c));
  if (custom) return custom;
  return cleaned[0] || '';
}

function normalizeBadgeList(raw: unknown): string[] {
  const items = sanitizeStringArray(raw, 60).map((b) =>
    b === 'weird_records' ? 'records' : b
  );
  return Array.from(new Set(items));
}

function mergeCategoryWeights(
  ...maps: Array<Record<string, number> | undefined>
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const rawMap of maps) {
    const clean = sanitizeCategoryWeights(rawMap);
    for (const [k, v] of Object.entries(clean)) {
      merged[k] = Math.max(merged[k] ?? 0, v);
    }
  }
  return merged;
}

function mergeCategoryAccuracy(
  ...maps: Array<Record<string, { attempts: number; totalPct: number }> | undefined>
): Record<string, { attempts: number; totalPct: number }> {
  const merged: Record<string, { attempts: number; totalPct: number }> = {};
  for (const rawMap of maps) {
    const clean = sanitizeCategoryAccuracy(rawMap);
    for (const [k, v] of Object.entries(clean)) {
      const existing = merged[k];
      if (
        !existing ||
        v.attempts > existing.attempts ||
        (v.attempts === existing.attempts && v.totalPct > existing.totalPct)
      ) {
        merged[k] = v;
      }
    }
  }
  return merged;
}

function resolveMergedDailyBest(
  candidates: Array<{ date: string; score: number }>
): { lastDailyQuizDate: string; dailyBestScore: number } {
  let bestDate = '';
  let bestScore = 0;

  for (const item of candidates) {
    const cleanDate = sanitizeDateStr(item.date);
    const cleanScore = sanitizeNonNegInt(item.score, 0, 50_000);
    if (!cleanDate) continue;
    if (!bestDate || cleanDate > bestDate) {
      bestDate = cleanDate;
      bestScore = cleanScore;
    } else if (cleanDate === bestDate) {
      bestScore = Math.max(bestScore, cleanScore);
    }
  }

  return { lastDailyQuizDate: bestDate, dailyBestScore: bestScore };
}

function resolveLatestDateStr(...dates: Array<string | undefined>): string {
  let latest = '';
  for (const d of dates) {
    const clean = sanitizeDateStr(d);
    if (clean && (!latest || clean > latest)) {
      latest = clean;
    }
  }
  return latest;
}

const USER_COLUMNS = [
  'id',
  'email',
  'canonical_email',
  'plan',
  'nickname',
  'xp',
  'weekly_xp',
  'daily_best_score',
  'last_daily_quiz_date',
  'streak',
  'last_visit_date',
  'seen_ids',
  'favorite_ids',
  'liked_ids',
  'vocab_notebook',
  'category_weights',
  'category_accuracy',
  'badges',
  'linked_device_ids',
  'guest_merged_at',
  'acquisition_source',
  'acquisition_medium',
  'acquisition_campaign',
  'acquisition_ref',
  'landing_path',
  'referrer_host',
  'first_touch_attribution',
  'created_at',
  'updated_at',
] as const;

const USER_SELECT_COLUMNS = USER_COLUMNS.join(', ');
const USER_SELECT_COLUMNS_U = USER_COLUMNS.map((c) => `u.${c}`).join(', ');

interface DbUserRow {
  id: string;
  email: string;
  canonical_email?: string | null;
  plan?: string | null;
  nickname: string | null;
  xp: number | null;
  weekly_xp: number | null;
  daily_best_score: number | null;
  last_daily_quiz_date: string | null;
  streak: number | null;
  last_visit_date: string | null;
  seen_ids: unknown;
  favorite_ids: unknown;
  liked_ids: unknown;
  vocab_notebook: unknown;
  category_weights: unknown;
  category_accuracy: unknown;
  badges: unknown;
  linked_device_ids: unknown;
  guest_merged_at?: Date | string | null;
  acquisition_source?: string | null;
  acquisition_medium?: string | null;
  acquisition_campaign?: string | null;
  acquisition_ref?: string | null;
  landing_path?: string | null;
  referrer_host?: string | null;
  first_touch_attribution?: unknown;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

function mapDbUserRowToDto(row: DbUserRow): AuthUserDto {
  const nowIso = new Date().toISOString();
  const guestMergedAt =
    row.guest_merged_at instanceof Date
      ? row.guest_merged_at.toISOString()
      : row.guest_merged_at
        ? String(row.guest_merged_at)
        : null;
  return {
    id: row.id,
    email: normalizeEmail(row.email),
    plan: normalizeAccountPlan(row.plan),
    nickname: typeof row.nickname === 'string' ? sanitizeDisplayText(row.nickname, 28) : '',
    xp: sanitizeNonNegInt(row.xp, 0),
    weeklyXp: sanitizeNonNegInt(row.weekly_xp, 0),
    dailyBestScore: sanitizeNonNegInt(row.daily_best_score, 0),
    lastDailyQuizDate: sanitizeDateStr(row.last_daily_quiz_date),
    streak: sanitizeNonNegInt(row.streak, 0, 36500),
    lastVisitDate: sanitizeDateStr(row.last_visit_date),
    seenIds: sanitizeStringArray(row.seen_ids, 2500),
    favoriteIds: sanitizeStringArray(row.favorite_ids, 500),
    likedIds: sanitizeStringArray(row.liked_ids, 500),
    vocabNotebook: sanitizeVocabNotebook(row.vocab_notebook, 250),
    categoryWeights: sanitizeCategoryWeights(row.category_weights),
    categoryAccuracy: sanitizeCategoryAccuracy(row.category_accuracy),
    badges: normalizeBadgeList(row.badges),
    linkedDeviceIds: sanitizeStringArray(row.linked_device_ids, 50),
    guestMergedAt,
    acquisitionSource: row.acquisition_source ?? null,
    acquisitionMedium: row.acquisition_medium ?? null,
    acquisitionCampaign: row.acquisition_campaign ?? null,
    acquisitionRef: row.acquisition_ref ?? null,
    landingPath: row.landing_path ?? null,
    referrerHost: row.referrer_host ?? null,
    firstTouchAttribution: sanitizeAttribution(row.first_touch_attribution),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at || nowIso),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at || nowIso),
  };
}

function createZeroStartUserRecord(
  email: string,
  id = randomUUID(),
  initialAttribution?: FirstTouchAttribution | null
): AuthUserDto {
  const nowIso = new Date().toISOString();
  const attr = toDbAttributionFields(initialAttribution);
  return {
    id,
    email: normalizeEmail(email),
    plan: 'starter',
    nickname: '',
    xp: 0,
    weeklyXp: 0,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    streak: 0,
    lastVisitDate: '',
    seenIds: [],
    favoriteIds: [],
    likedIds: [],
    vocabNotebook: [],
    categoryWeights: {},
    categoryAccuracy: {},
    badges: [],
    linkedDeviceIds: [],
    guestMergedAt: null,
    acquisitionSource: attr.acquisitionSource,
    acquisitionMedium: attr.acquisitionMedium,
    acquisitionCampaign: attr.acquisitionCampaign,
    acquisitionRef: attr.acquisitionRef,
    landingPath: attr.landingPath,
    referrerHost: attr.referrerHost,
    firstTouchAttribution: attr.firstTouchAttribution,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

interface GuestDbExtra {
  likedSlugs: string[];
  dailyBestScore: number;
  dailyQuizDate: string;
}

async function fetchGuestDbExtras(
  guestId: string,
  queryClient?: PoolClient
): Promise<GuestDbExtra> {
  if (!isValidDeviceId(guestId) || !hasDatabaseUrl()) {
    return { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };
  }
  const executor = queryClient ?? getPool();
  const [likesRes, quizRes] = await Promise.all([
    executor.query<{ fact_slug: string }>(
      `SELECT fact_slug FROM fact_likes WHERE device_id = $1`,
      [guestId]
    ),
    executor.query<{ quiz_date: string; max_score: number }>(
      `SELECT quiz_date, MAX(score)::INT AS max_score
       FROM quiz_submissions
       WHERE device_id = $1 AND mode = 'daily' AND quiz_date <> ''
       GROUP BY quiz_date
       ORDER BY quiz_date DESC
       LIMIT 1`,
      [guestId]
    ),
  ]);

  return {
    likedSlugs: likesRes.rows.map((r) => r.fact_slug).filter(Boolean),
    dailyBestScore: Number(quizRes.rows[0]?.max_score ?? 0),
    dailyQuizDate: sanitizeDateStr(quizRes.rows[0]?.quiz_date),
  };
}

function mergeUserProgress(
  base: AuthUserDto,
  guestProfile: Awaited<ReturnType<typeof getProfileByDeviceId>>['profile'],
  guestExtra: GuestDbExtra,
  guestId?: string,
  localSnapshot?: LocalMemorySnapshot,
  options?: { trustedDailyBestScore?: boolean; addUnlinkedDeviceXp?: boolean }
): AuthUserDto {
  const snap = localSnapshot ?? {};
  const cleanGuestId = isValidDeviceId(guestId) ? guestId.trim().slice(0, 128) : null;
  const isNewDeviceForAccount = Boolean(
    cleanGuestId && !base.linkedDeviceIds.includes(cleanGuestId)
  );

  // Never trust client snapshot XP/streak/dailyBestScore for awards unless explicitly trusted from server-capped leaderboard submission.
  const mergedDaily = resolveMergedDailyBest([
    { date: base.lastDailyQuizDate, score: base.dailyBestScore },
    { date: guestProfile?.lastDailyQuizDate ?? '', score: guestProfile?.dailyBestScore ?? 0 },
    { date: guestExtra.dailyQuizDate, score: guestExtra.dailyBestScore },
    ...(options?.trustedDailyBestScore
      ? [{ date: snap.lastDailyQuizDate ?? '', score: snap.dailyBestScore ?? 0 }]
      : []),
  ]);

  const mergedSeen = sanitizeStringArray(
    [
      ...base.seenIds,
      ...(guestProfile?.seenIds ?? []),
      ...(Array.isArray(snap.seenIds) ? snap.seenIds : []),
    ],
    2500
  );

  const mergedFavorites = sanitizeStringArray(
    [
      ...base.favoriteIds,
      ...(guestProfile?.favoriteIds ?? []),
      ...(Array.isArray(snap.favoriteIds) ? snap.favoriteIds : []),
    ],
    500
  );

  const mergedLiked = sanitizeStringArray(
    [
      ...base.likedIds,
      ...(guestProfile?.likedIds ?? []),
      ...guestExtra.likedSlugs,
      ...(Array.isArray(snap.likedIds) ? snap.likedIds : []),
    ],
    500
  );

  const mergedVocab: SavedVocabularyEntry[] = sanitizeVocabNotebook(
    [
      ...base.vocabNotebook,
      ...(guestProfile?.vocabNotebook ?? []),
      ...(Array.isArray(snap.vocabNotebook) ? snap.vocabNotebook : []),
    ],
    250
  );

  const mergedBadges = normalizeBadgeList([
    ...base.badges,
    ...(guestProfile?.badges ?? []),
    ...(Array.isArray(snap.badges) ? snap.badges : []),
  ]);

  const mergedDeviceIds = sanitizeStringArray(
    [...base.linkedDeviceIds, ...(cleanGuestId ? [cleanGuestId] : [])],
    50
  );

  const verifiedGuestXp = Math.max(0, guestProfile?.xp ?? 0);
  const verifiedGuestWeeklyXp = Math.max(0, guestProfile?.weeklyXp ?? 0);
  const mergedXp =
    options?.addUnlinkedDeviceXp && isNewDeviceForAccount && base.xp > 0 && verifiedGuestXp > 0
      ? base.xp + verifiedGuestXp
      : Math.max(base.xp, verifiedGuestXp);
  const mergedWeeklyXp =
    options?.addUnlinkedDeviceXp && isNewDeviceForAccount && base.weeklyXp > 0 && verifiedGuestWeeklyXp > 0
      ? base.weeklyXp + verifiedGuestWeeklyXp
      : Math.max(base.weeklyXp, verifiedGuestWeeklyXp);
  const mergedStreak = Math.max(0, base.streak, guestProfile?.streak ?? 0);

  return {
    ...base,
    nickname: pickPreferredNickname(base.nickname, snap.nickname, guestProfile?.username),
    xp: mergedXp,
    weeklyXp: mergedWeeklyXp,
    dailyBestScore: mergedDaily.dailyBestScore,
    lastDailyQuizDate: mergedDaily.lastDailyQuizDate,
    streak: mergedStreak,
    lastVisitDate: resolveLatestDateStr(
      base.lastVisitDate,
      guestProfile?.lastVisitDate,
      snap.lastVisitDate
    ),
    seenIds: mergedSeen,
    favoriteIds: mergedFavorites,
    likedIds: mergedLiked,
    vocabNotebook: mergedVocab,
    categoryWeights: mergeCategoryWeights(
      base.categoryWeights,
      guestProfile?.categoryWeights,
      snap.categoryWeights
    ),
    categoryAccuracy: mergeCategoryAccuracy(
      base.categoryAccuracy,
      guestProfile?.categoryAccuracy,
      snap.categoryAccuracy
    ),
    badges: mergedBadges,
    linkedDeviceIds: mergedDeviceIds,
    updatedAt: new Date().toISOString(),
  };
}

async function isDeviceLinkedToAnotherUser(
  deviceId: string,
  excludeUserId: string,
  queryClient?: PoolClient
): Promise<boolean> {
  if (!isValidDeviceId(deviceId)) return false;
  const cleanDeviceId = deviceId.trim().slice(0, 128);

  if (!hasDatabaseUrl()) {
    const profileOwner = getMemoryProfileMap().get(cleanDeviceId)?.userId;
    if (profileOwner && profileOwner !== excludeUserId) return true;
    for (const user of getMemoryUsersById().values()) {
      if (user.id !== excludeUserId && user.linkedDeviceIds.includes(cleanDeviceId)) {
        return true;
      }
    }
    return false;
  }

  if (!queryClient) {
    await ensureSchema();
  }
  const executor = queryClient ?? getPool();
  const [profileRes, userRes] = await Promise.all([
    executor.query<{ owner: string | null }>(
      `SELECT user_id AS owner FROM profiles
       WHERE device_id = $1 AND user_id IS NOT NULL AND user_id <> $2
       LIMIT 1`,
      [cleanDeviceId, excludeUserId]
    ),
    executor.query<{ id: string }>(
      `SELECT id FROM users
       WHERE id <> $1 AND linked_device_ids ? $2
       LIMIT 1`,
      [excludeUserId, cleanDeviceId]
    ),
  ]);
  return Boolean(profileRes.rows[0] || userRes.rows[0]);
}

async function claimUnownedGuestDevice(
  deviceId: string,
  userId: string,
  fallbackUsername: string,
  queryClient?: PoolClient
): Promise<boolean> {
  if (!isValidDeviceId(deviceId) || !userId) return false;
  const cleanDeviceId = deviceId.trim().slice(0, 128);
  if (await isDeviceLinkedToAnotherUser(cleanDeviceId, userId, queryClient)) return false;

  if (!hasDatabaseUrl()) {
    const profileMap = getMemoryProfileMap();
    const existing = profileMap.get(cleanDeviceId);
    if (existing) {
      if (existing.userId) return false;
      profileMap.set(cleanDeviceId, { ...existing, userId });
      return true;
    }
    profileMap.set(cleanDeviceId, {
      deviceId: cleanDeviceId,
      userId,
      username: sanitizeDisplayText(fallbackUsername, 28) || 'Curiosity Explorer',
      handle: '',
      xp: 0,
      weeklyXp: 0,
      dailyBestScore: 0,
      lastDailyQuizDate: '',
      streak: 0,
      lastVisitDate: '',
      seenIds: [],
      favoriteIds: [],
      likedIds: [],
      vocabNotebook: [],
      categoryWeights: {},
      categoryAccuracy: {},
      badges: [],
      updatedAt: new Date().toISOString(),
    });
    return true;
  }

  if (!queryClient) {
    await ensureSchema();
  }
  const executor = queryClient ?? getPool();
  const updRes = await executor.query<{ device_id: string }>(
    `UPDATE profiles
     SET user_id = $2, updated_at = NOW()
     WHERE device_id = $1 AND user_id IS NULL
     RETURNING device_id`,
    [cleanDeviceId, userId]
  );
  if ((updRes.rowCount ?? 0) > 0) return true;

  const insRes = await executor.query<{ device_id: string }>(
    `INSERT INTO profiles (device_id, user_id, username, xp, weekly_xp, streak, updated_at)
     VALUES ($1, $2, $3, 0, 0, 0, NOW())
     ON CONFLICT (device_id) DO NOTHING
     RETURNING device_id`,
    [cleanDeviceId, userId, sanitizeDisplayText(fallbackUsername, 28) || 'Curiosity Explorer']
  );
  if ((insRes.rowCount ?? 0) > 0) return true;

  const retryRes = await executor.query<{ device_id: string }>(
    `UPDATE profiles
     SET user_id = $2, updated_at = NOW()
     WHERE device_id = $1 AND user_id IS NULL
     RETURNING device_id`,
    [cleanDeviceId, userId]
  );
  return (retryRes.rowCount ?? 0) > 0;
}

async function saveMergedUserToDb(
  user: AuthUserDto,
  linkedGuestId?: string | null,
  options?: {
    overwriteGuestProfile?: boolean;
    skipCurrentDeviceProfileUpdate?: boolean;
    skipFactEventsBackfill?: boolean;
    queryClient?: PoolClient;
  }
): Promise<AuthUserDto> {
  const validLinkedGuestId =
    linkedGuestId && isValidDeviceId(linkedGuestId) ? linkedGuestId.trim().slice(0, 128) : null;

  if (!hasDatabaseUrl()) {
    const usersById = getMemoryUsersById();
    const userIdByEmail = getMemoryUserIdByEmail();
    const prevUser = usersById.get(user.id);
    const mergedWithAttr: AuthUserDto = {
      ...user,
      acquisitionSource: prevUser?.acquisitionSource ?? user.acquisitionSource ?? null,
      acquisitionMedium: prevUser?.acquisitionMedium ?? user.acquisitionMedium ?? null,
      acquisitionCampaign: prevUser?.acquisitionCampaign ?? user.acquisitionCampaign ?? null,
      acquisitionRef: prevUser?.acquisitionRef ?? user.acquisitionRef ?? null,
      landingPath: prevUser?.landingPath ?? user.landingPath ?? null,
      referrerHost: prevUser?.referrerHost ?? user.referrerHost ?? null,
      firstTouchAttribution: prevUser?.firstTouchAttribution ?? user.firstTouchAttribution ?? null,
    };
    usersById.set(user.id, mergedWithAttr);
    userIdByEmail.set(user.email, user.id);

    if (validLinkedGuestId) {
      const profileMap = getMemoryProfileMap();
      const existingProfile = profileMap.get(validLinkedGuestId);
      if (options?.overwriteGuestProfile) {
        if (!existingProfile?.userId || existingProfile.userId === user.id) {
          profileMap.set(validLinkedGuestId, {
            deviceId: validLinkedGuestId,
            userId: user.id,
            username: user.nickname || existingProfile?.username || 'Curiosity Explorer',
            handle: existingProfile?.handle || '',
            xp: user.xp,
            weeklyXp: user.weeklyXp,
            dailyBestScore: user.dailyBestScore,
            lastDailyQuizDate: user.lastDailyQuizDate,
            streak: user.streak,
            lastVisitDate: user.lastVisitDate,
            seenIds: [...user.seenIds],
            favoriteIds: [...user.favoriteIds],
            likedIds: [...user.likedIds],
            vocabNotebook: [...user.vocabNotebook],
            categoryWeights: { ...user.categoryWeights },
            categoryAccuracy: { ...user.categoryAccuracy },
            badges: [...user.badges],
            acquisitionSource: existingProfile?.acquisitionSource ?? user.acquisitionSource ?? null,
            acquisitionMedium: existingProfile?.acquisitionMedium ?? user.acquisitionMedium ?? null,
            acquisitionCampaign: existingProfile?.acquisitionCampaign ?? user.acquisitionCampaign ?? null,
            acquisitionRef: existingProfile?.acquisitionRef ?? user.acquisitionRef ?? null,
            landingPath: existingProfile?.landingPath ?? user.landingPath ?? null,
            referrerHost: existingProfile?.referrerHost ?? user.referrerHost ?? null,
            firstTouchAttribution:
              existingProfile?.firstTouchAttribution ?? user.firstTouchAttribution ?? null,
            createdAt: existingProfile?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      } else if (existingProfile && (!existingProfile.userId || existingProfile.userId === user.id)) {
        profileMap.set(validLinkedGuestId, {
          ...existingProfile,
          userId: user.id,
        });
      }
    }
    return usersById.get(user.id) ?? user;
  }

  const queryClient = options?.queryClient;
  if (!queryClient) {
    await ensureSchema();
  }
  const executor = queryClient ?? getPool();
  const attrFields = toDbAttributionFields(user.firstTouchAttribution);
  const res = await executor.query<DbUserRow>(
    `UPDATE users
     SET nickname = $2,
         xp = $3,
         weekly_xp = $4,
         daily_best_score = $5,
         last_daily_quiz_date = $6,
         streak = $7,
         last_visit_date = $8,
         last_active_date = CASE WHEN $3 > 0 OR $7 > 0 THEN CURRENT_DATE ELSE last_active_date END,
         seen_ids = $9::jsonb,
         favorite_ids = $10::jsonb,
         liked_ids = $11::jsonb,
         vocab_notebook = $12::jsonb,
         category_weights = $13::jsonb,
         category_accuracy = $14::jsonb,
         badges = $15::jsonb,
         linked_device_ids = $16::jsonb,
         guest_merged_at = COALESCE(guest_merged_at, $17::timestamptz),
         canonical_email = COALESCE(canonical_email, $18),
         acquisition_source = COALESCE(acquisition_source, $19),
         acquisition_medium = COALESCE(acquisition_medium, $20),
         acquisition_campaign = COALESCE(acquisition_campaign, $21),
         acquisition_ref = COALESCE(acquisition_ref, $22),
         landing_path = COALESCE(landing_path, $23),
         referrer_host = COALESCE(referrer_host, $24),
         first_touch_attribution = COALESCE(first_touch_attribution, $25::jsonb),
         updated_at = NOW()
     WHERE id = $1
     RETURNING ${USER_SELECT_COLUMNS}`,
    [
      user.id,
      user.nickname,
      user.xp,
      user.weeklyXp,
      user.dailyBestScore,
      user.lastDailyQuizDate,
      user.streak,
      user.lastVisitDate,
      JSON.stringify(user.seenIds),
      JSON.stringify(user.favoriteIds),
      JSON.stringify(user.likedIds),
      JSON.stringify(user.vocabNotebook),
      JSON.stringify(user.categoryWeights),
      JSON.stringify(user.categoryAccuracy),
      JSON.stringify(user.badges),
      JSON.stringify(user.linkedDeviceIds),
      user.guestMergedAt || null,
      canonicalizeEmail(user.email),
      user.acquisitionSource ?? attrFields.acquisitionSource,
      user.acquisitionMedium ?? attrFields.acquisitionMedium,
      user.acquisitionCampaign ?? attrFields.acquisitionCampaign,
      user.acquisitionRef ?? attrFields.acquisitionRef,
      user.landingPath ?? attrFields.landingPath,
      user.referrerHost ?? attrFields.referrerHost,
      attrFields.firstTouchAttribution ? JSON.stringify(attrFields.firstTouchAttribution) : null,
    ]
  );

  const allDeviceIds = Array.from(
    new Set(
      [...(user.linkedDeviceIds || []), ...(validLinkedGuestId ? [validLinkedGuestId] : [])].filter(
        (id) => isValidDeviceId(id)
      )
    )
  );
  const excludeCurrentDevice = Boolean(
    validLinkedGuestId &&
      (options?.overwriteGuestProfile || options?.skipCurrentDeviceProfileUpdate)
  );
  const otherDeviceIds = excludeCurrentDevice
    ? allDeviceIds.filter((id) => id !== validLinkedGuestId)
    : allDeviceIds;

  if (otherDeviceIds.length > 0) {
    await executor.query(
      `UPDATE profiles
       SET user_id = $2,
           username = CASE
             WHEN NULLIF(TRIM($3), '') IS NOT NULL THEN $3
             ELSE username
           END,
           xp = GREATEST(COALESCE(xp, 0), $4),
           weekly_xp = GREATEST(COALESCE(weekly_xp, 0), $5),
           streak = GREATEST(COALESCE(streak, 0), $6),
           updated_at = NOW()
       WHERE device_id = ANY($1::text[])
         AND (user_id IS NULL OR user_id = $2)
         AND (
           user_id IS NULL
           OR (NULLIF(TRIM($3), '') IS NOT NULL AND username IS DISTINCT FROM $3)
           OR COALESCE(xp, 0) < $4
           OR COALESCE(weekly_xp, 0) < $5
           OR COALESCE(streak, 0) < $6
         )`,
      [otherDeviceIds, user.id, user.nickname, user.xp, user.weeklyXp, user.streak]
    );
  }

  if (options?.overwriteGuestProfile && validLinkedGuestId) {
    await executor.query(
      `UPDATE profiles
       SET user_id = $2,
           username = CASE
             WHEN NULLIF(TRIM($3), '') IS NOT NULL THEN $3
             ELSE username
           END,
           xp = $4,
           weekly_xp = $5,
           daily_best_score = $6,
           last_daily_quiz_date = $7,
           streak = $8,
           last_visit_date = $9,
           last_active_date = CASE WHEN $4 > 0 OR $8 > 0 THEN CURRENT_DATE ELSE NULL END,
           seen_ids = $10::jsonb,
           favorite_ids = $11::jsonb,
           liked_ids = $12::jsonb,
           vocab_notebook = $13::jsonb,
           badges = $14::jsonb,
           updated_at = NOW()
       WHERE device_id = $1
         AND (user_id IS NULL OR user_id = $2)`,
      [
        validLinkedGuestId,
        user.id,
        user.nickname,
        user.xp,
        user.weeklyXp,
        user.dailyBestScore,
        user.lastDailyQuizDate,
        user.streak,
        user.lastVisitDate,
        JSON.stringify(user.seenIds),
        JSON.stringify(user.favoriteIds),
        JSON.stringify(user.likedIds),
        JSON.stringify(user.vocabNotebook),
        JSON.stringify(user.badges),
      ]
    );
  }

  if (allDeviceIds.length > 0 && !options?.skipFactEventsBackfill) {
    await executor.query(
      `UPDATE fact_events
       SET user_id = $2
       WHERE device_id = ANY($1::text[])
         AND user_id IS NULL`,
      [allDeviceIds, user.id]
    );
    await executor.query(
      `UPDATE growth_events
       SET user_id = $2
       WHERE device_id = ANY($1::text[])
         AND (user_id IS NULL OR user_id = $2)`,
      [allDeviceIds, user.id]
    );
  }

  return res.rows[0] ? mapDbUserRowToDto(res.rows[0]) : user;
}

async function resolveOrCreateUserByEmail(
  email: string,
  initialAttribution?: FirstTouchAttribution | null
): Promise<{ user: AuthUserDto; isExistingAccount: boolean }> {
  const cleanEmail = normalizeEmail(email);
  const canonical = canonicalizeEmail(cleanEmail);

  if (!hasDatabaseUrl()) {
    const usersById = getMemoryUsersById();
    const userIdByEmail = getMemoryUserIdByEmail();
    const existingId = userIdByEmail.get(canonical) || userIdByEmail.get(cleanEmail);
    if (existingId) {
      const existing = usersById.get(existingId);
      if (existing) return { user: existing, isExistingAccount: true };
    }
    const created = createZeroStartUserRecord(cleanEmail, randomUUID(), initialAttribution);
    usersById.set(created.id, created);
    userIdByEmail.set(canonical, created.id);
    userIdByEmail.set(cleanEmail, created.id);
    return { user: created, isExistingAccount: false };
  }

  await ensureSchema();
  const pool = getPool();

  const existing = await pool.query<DbUserRow>(
    `SELECT ${USER_SELECT_COLUMNS} FROM users
     WHERE canonical_email = $1 OR email = $2 OR email = $3
     ORDER BY created_at ASC
     LIMIT 1`,
    [canonical, cleanEmail, canonical]
  );
  if (existing.rows[0]) {
    const row = existing.rows[0];
    if (!row.canonical_email || row.canonical_email !== canonical) {
      await pool.query(
        `UPDATE users SET canonical_email = $2, updated_at = NOW() WHERE id = $1`,
        [row.id, canonical]
      );
      row.canonical_email = canonical;
    }
    return { user: mapDbUserRowToDto(row), isExistingAccount: true };
  }

  const newId = randomUUID();
  const attr = toDbAttributionFields(initialAttribution);
  const insertRes = await pool.query<DbUserRow>(
    `INSERT INTO users (
       id, email, canonical_email,
       acquisition_source, acquisition_medium, acquisition_campaign, acquisition_ref,
       landing_path, referrer_host, first_touch_attribution
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     ON CONFLICT DO NOTHING
     RETURNING ${USER_SELECT_COLUMNS}`,
    [
      newId,
      cleanEmail,
      canonical,
      attr.acquisitionSource,
      attr.acquisitionMedium,
      attr.acquisitionCampaign,
      attr.acquisitionRef,
      attr.landingPath,
      attr.referrerHost,
      attr.firstTouchAttribution ? JSON.stringify(attr.firstTouchAttribution) : null,
    ]
  );
  if (insertRes.rows[0]) {
    return { user: mapDbUserRowToDto(insertRes.rows[0]), isExistingAccount: false };
  }

  const res = await pool.query<DbUserRow>(
    `SELECT ${USER_SELECT_COLUMNS} FROM users
     WHERE canonical_email = $1 OR email = $2 OR email = $3
     ORDER BY created_at ASC
     LIMIT 1`,
    [canonical, cleanEmail, canonical]
  );
  if (!res.rows[0]) {
    throw new Error('Failed to resolve user record.');
  }
  return { user: mapDbUserRowToDto(res.rows[0]), isExistingAccount: true };
}

export async function getUserById(userId: string): Promise<AuthUserDto | null> {
  if (!userId) return null;

  if (!hasDatabaseUrl()) {
    return getMemoryUsersById().get(userId) ?? null;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<DbUserRow>(
    `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  return res.rows[0] ? mapDbUserRowToDto(res.rows[0]) : null;
}

export interface RequestOtpOutcome {
  ok: boolean;
  status: number;
  cooldownSec: number;
  expiresInSec: number;
  delivery: 'resend' | 'dev_preview';
  devOtpCode?: string;
  retryAfterSec?: number;
  error?: string;
}

export async function requestOtpChallenge(params: {
  email: string;
  lang?: Language;
  clientIp: string;
}): Promise<RequestOtpOutcome> {
  const lang: Language = params.lang === 'en' ? 'en' : 'tr';
  const email = normalizeEmail(params.email);

  if (!isValidEmailFormat(email)) {
    return {
      ok: false,
      status: 400,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Please enter a valid email address.'
          : 'Lütfen geçerli bir e-posta adresi girin.',
    };
  }

  if (isDisposableEmailDomain(email)) {
    return {
      ok: false,
      status: 400,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Temporary or disposable email addresses are not supported. Please use a permanent email.'
          : 'Geçici veya tek kullanımlık e-posta adresleri desteklenmiyor. Lütfen kalıcı bir e-posta kullanın.',
    };
  }

  const canonical = canonicalizeEmail(email);
  const ipHash = hashClientIp(params.clientIp);
  const nowMs = Date.now();
  const oneHourAgoMs = nowMs - 3_600_000;

  if (!hasDatabaseUrl()) {
    const otps = getMemoryOtps();
    // Prune records older than 24h to keep memory bounded
    const cutoff = nowMs - 86_400_000;
    for (let i = otps.length - 1; i >= 0; i -= 1) {
      if (otps[i].createdAtMs < cutoff) {
        otps.splice(i, 1);
      }
    }

    const emailRecent = otps
      .filter(
        (o) =>
          (o.email === email || o.canonicalEmail === canonical) &&
          o.createdAtMs > oneHourAgoMs
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    const latestForEmail = emailRecent[0];
    if (latestForEmail) {
      const elapsedSec = Math.floor((nowMs - latestForEmail.createdAtMs) / 1000);
      if (elapsedSec < OTP_COOLDOWN_SECONDS) {
        const waitSec = Math.max(1, OTP_COOLDOWN_SECONDS - elapsedSec);
        return {
          ok: false,
          status: 429,
          cooldownSec: waitSec,
          expiresInSec: OTP_TTL_SECONDS,
          delivery: 'resend',
          retryAfterSec: waitSec,
          error:
            lang === 'en'
              ? `Please wait ${waitSec} seconds before requesting a new code.`
              : `Yeni bir kod istemeden önce lütfen ${waitSec} saniye bekleyin.`,
        };
      }
    }

    if (emailRecent.length >= OTP_HOURLY_EMAIL_LIMIT) {
      const oldestInWindow = emailRecent[emailRecent.length - 1];
      const waitSec = Math.max(
        60,
        Math.ceil((oldestInWindow.createdAtMs + 3_600_000 - nowMs) / 1000)
      );
      return {
        ok: false,
        status: 429,
        cooldownSec: waitSec,
        expiresInSec: OTP_TTL_SECONDS,
        delivery: 'resend',
        retryAfterSec: waitSec,
        error:
          lang === 'en'
            ? 'Hourly verification code limit reached for this email. Please try again later.'
            : 'Bu e-posta için saatlik doğrulama kodu limitine ulaşıldı. Lütfen daha sonra tekrar deneyin.',
      };
    }

    const ipRecent = otps
      .filter((o) => o.ipHash === ipHash && o.createdAtMs > oneHourAgoMs)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    if (ipRecent.length >= OTP_HOURLY_IP_LIMIT) {
      const waitSec = Math.max(
        60,
        Math.ceil((ipRecent[0].createdAtMs + 3_600_000 - nowMs) / 1000)
      );
      return {
        ok: false,
        status: 429,
        cooldownSec: waitSec,
        expiresInSec: OTP_TTL_SECONDS,
        delivery: 'resend',
        retryAfterSec: waitSec,
        error:
          lang === 'en'
            ? 'Too many verification requests from this network. Please try again later.'
            : 'Bu ağdan çok fazla doğrulama kodu isteği gönderildi. Lütfen daha sonra tekrar deneyin.',
      };
    }

    const code = String(randomInt(100_000, 1_000_000));
    const codeHash = hashOtpCode(email, code);

    for (const existing of otps) {
      if (
        (existing.email === email || existing.canonicalEmail === canonical) &&
        existing.consumedAtMs === null
      ) {
        existing.consumedAtMs = nowMs;
        existing.codeHash = '';
      }
    }

    const otpId = randomUUID();
    otps.push({
      id: otpId,
      email,
      canonicalEmail: canonical,
      codeHash,
      expiresAtMs: nowMs + OTP_TTL_SECONDS * 1000,
      attempts: 0,
      consumedAtMs: null,
      ipHash,
      createdAtMs: nowMs,
    });

    const mailResult = await sendOtpEmail({
      to: email,
      code,
      locale: lang,
      lang,
      expiresInMin: OTP_TTL_SECONDS / 60,
    });

    if (!mailResult.ok) {
      const idx = otps.findIndex((o) => o.id === otpId);
      if (idx >= 0) otps.splice(idx, 1);
      console.error('[lib/auth] OTP email delivery failed (memory path)', {
        error: mailResult.error,
        errorCode: mailResult.errorCode || mailResult.error,
        delivery: mailResult.delivery,
      });
      return {
        ok: false,
        status: 503,
        cooldownSec: 0,
        expiresInSec: OTP_TTL_SECONDS,
        delivery: 'resend',
        error:
          lang === 'en'
            ? 'Verification email could not be delivered right now. Please try again shortly.'
            : 'Doğrulama e-postası şu anda gönderilemedi. Lütfen biraz sonra tekrar deneyin.',
      };
    }

    const exposeDevOtp =
      mailResult.delivery === 'dev_preview' && process.env.NODE_ENV !== 'production';

    return {
      ok: true,
      status: 200,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: mailResult.delivery,
      ...(exposeDevOtp ? { devOtpCode: code } : {}),
    };
  }

  await ensureSchema();
  const pool = getPool();

  const [emailStatsRes, ipStatsRes] = await Promise.all([
    pool.query<{
      hourly_count: number;
      latest_created_at: Date | string | null;
      oldest_created_at: Date | string | null;
    }>(
      `SELECT
         COUNT(*)::INT AS hourly_count,
         MAX(created_at) AS latest_created_at,
         MIN(created_at) AS oldest_created_at
       FROM auth_otps
       WHERE (email = $1 OR canonical_email = $2)
         AND created_at > NOW() - INTERVAL '1 hour'`,
      [email, canonical]
    ),
    pool.query<{
      hourly_count: number;
      oldest_created_at: Date | string | null;
    }>(
      `SELECT
         COUNT(*)::INT AS hourly_count,
         MIN(created_at) AS oldest_created_at
       FROM auth_otps
       WHERE ip_hash = $1
         AND created_at > NOW() - INTERVAL '1 hour'`,
      [ipHash]
    ),
  ]);

  const emailStats = emailStatsRes.rows[0];
  const latestEmailMs = emailStats?.latest_created_at
    ? new Date(emailStats.latest_created_at).getTime()
    : 0;
  if (latestEmailMs > 0) {
    const elapsedSec = Math.floor((nowMs - latestEmailMs) / 1000);
    if (elapsedSec < OTP_COOLDOWN_SECONDS) {
      const waitSec = Math.max(1, OTP_COOLDOWN_SECONDS - elapsedSec);
      return {
        ok: false,
        status: 429,
        cooldownSec: waitSec,
        expiresInSec: OTP_TTL_SECONDS,
        delivery: 'resend',
        retryAfterSec: waitSec,
        error:
          lang === 'en'
            ? `Please wait ${waitSec} seconds before requesting a new code.`
            : `Yeni bir kod istemeden önce lütfen ${waitSec} saniye bekleyin.`,
      };
    }
  }

  if (Number(emailStats?.hourly_count ?? 0) >= OTP_HOURLY_EMAIL_LIMIT) {
    const oldestMs = emailStats?.oldest_created_at
      ? new Date(emailStats.oldest_created_at).getTime()
      : nowMs;
    const waitSec = Math.max(60, Math.ceil((oldestMs + 3_600_000 - nowMs) / 1000));
    return {
      ok: false,
      status: 429,
      cooldownSec: waitSec,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      retryAfterSec: waitSec,
      error:
        lang === 'en'
          ? 'Hourly verification code limit reached for this email. Please try again later.'
          : 'Bu e-posta için saatlik doğrulama kodu limitine ulaşıldı. Lütfen daha sonra tekrar deneyin.',
    };
  }

  const ipStats = ipStatsRes.rows[0];
  if (Number(ipStats?.hourly_count ?? 0) >= OTP_HOURLY_IP_LIMIT) {
    const oldestIpMs = ipStats?.oldest_created_at
      ? new Date(ipStats.oldest_created_at).getTime()
      : nowMs;
    const waitSec = Math.max(60, Math.ceil((oldestIpMs + 3_600_000 - nowMs) / 1000));
    return {
      ok: false,
      status: 429,
      cooldownSec: waitSec,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      retryAfterSec: waitSec,
      error:
        lang === 'en'
          ? 'Too many verification requests from this network. Please try again later.'
          : 'Bu ağdan çok fazla doğrulama kodu isteği gönderildi. Lütfen daha sonra tekrar deneyin.',
    };
  }

  const code = String(randomInt(100_000, 1_000_000));
  const codeHash = hashOtpCode(email, code);
  const otpId = randomUUID();

  await pool.query(
    `UPDATE auth_otps
     SET consumed_at = NOW(),
         code_hash = ''
     WHERE (email = $1 OR canonical_email = $2)
       AND consumed_at IS NULL`,
    [email, canonical]
  );

  await pool.query(
    `INSERT INTO auth_otps (id, email, canonical_email, code_hash, expires_at, attempts, ip_hash)
     VALUES ($1, $2, $3, $4, NOW() + ($6::int * INTERVAL '1 second'), 0, $5)`,
    [otpId, email, canonical, codeHash, ipHash, OTP_TTL_SECONDS]
  );

  const mailResult = await sendOtpEmail({
    to: email,
    code,
    locale: lang,
    lang,
    expiresInMin: OTP_TTL_SECONDS / 60,
  });

  if (!mailResult.ok) {
    await pool.query(`DELETE FROM auth_otps WHERE id = $1`, [otpId]).catch(() => {});
    console.error('[lib/auth] OTP email delivery failed (postgres path)', {
      error: mailResult.error,
      errorCode: mailResult.errorCode || mailResult.error,
      delivery: mailResult.delivery,
    });
    return {
      ok: false,
      status: 503,
      cooldownSec: 0,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Verification email could not be delivered right now. Please try again shortly.'
          : 'Doğrulama e-postası şu anda gönderilemedi. Lütfen biraz sonra tekrar deneyin.',
    };
  }

  const exposeDevOtp =
    mailResult.delivery === 'dev_preview' && process.env.NODE_ENV !== 'production';

  return {
    ok: true,
    status: 200,
    cooldownSec: OTP_COOLDOWN_SECONDS,
    expiresInSec: OTP_TTL_SECONDS,
    delivery: mailResult.delivery,
    ...(exposeDevOtp ? { devOtpCode: code } : {}),
  };
}

export interface VerifyOtpOutcome {
  ok: boolean;
  status: number;
  user: AuthUserDto | null;
  sessionToken?: string;
  pendingMergeToken?: string;
  replaceLocal?: boolean;
  resetDeviceId?: boolean;
  needsMergeChoice?: boolean;
  existingAccountSummary?: AccountProgressSummary;
  guestSummary?: AccountProgressSummary;
  error?: string;
}

export async function verifyOtpAndCreateSession(params: {
  email: string;
  code: string;
  guestId?: string;
  boundDeviceId?: string | null;
  localSnapshot?: LocalMemorySnapshot;
  lang?: Language;
  requestAttribution?: FirstTouchAttribution | null;
}): Promise<VerifyOtpOutcome> {
  const lang: Language = params.lang === 'en' ? 'en' : 'tr';
  const email = normalizeEmail(params.email);
  const code = String(params.code || '').replace(/\s+/g, '');

  if (!isValidEmailFormat(email) || isDisposableEmailDomain(email)) {
    return {
      ok: false,
      status: 400,
      user: null,
      error:
        lang === 'en'
          ? 'Please enter a valid email address.'
          : 'Lütfen geçerli bir e-posta adresi girin.',
    };
  }

  if (!/^\d{6}$/.test(code)) {
    return {
      ok: false,
      status: 400,
      user: null,
      error:
        lang === 'en'
          ? 'Please enter the 6-digit verification code.'
          : 'Lütfen 6 haneli doğrulama kodunu girin.',
    };
  }

  const candidateHash = hashOtpCode(email, code);
  const nowMs = Date.now();

  if (!hasDatabaseUrl()) {
    const otps = getMemoryOtps();
    const recentForEmail = otps
      .filter((o) => o.email === email)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const active = recentForEmail.find((o) => o.consumedAtMs === null);

    if (!active) {
      const latest = recentForEmail[0];
      if (latest && latest.attempts >= OTP_MAX_ATTEMPTS && latest.expiresAtMs > nowMs) {
        return {
          ok: false,
          status: 429,
          user: null,
          error:
            lang === 'en'
              ? 'Too many incorrect attempts. Please request a new verification code.'
              : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni bir doğrulama kodu isteyin.',
        };
      }
      return {
        ok: false,
        status: 400,
        user: null,
        error:
          lang === 'en'
            ? 'No active verification code found. Please request a new code.'
            : 'Aktif bir doğrulama kodu bulunamadı. Lütfen yeni bir kod isteyin.',
      };
    }

    if (active.expiresAtMs <= nowMs) {
      active.consumedAtMs = nowMs;
      active.codeHash = '';
      return {
        ok: false,
        status: 400,
        user: null,
        error:
          lang === 'en'
            ? 'This verification code has expired. Please request a new one.'
            : 'Bu doğrulama kodunun süresi doldu. Lütfen yeni bir kod isteyin.',
      };
    }

    if (active.attempts >= OTP_MAX_ATTEMPTS) {
      active.consumedAtMs = nowMs;
      active.codeHash = '';
      return {
        ok: false,
        status: 429,
        user: null,
        error:
          lang === 'en'
            ? 'Too many incorrect attempts. Please request a new verification code.'
            : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni bir doğrulama kodu isteyin.',
      };
    }

    if (!timingSafeHexMatch(active.codeHash, candidateHash)) {
      active.attempts += 1;
      if (active.attempts >= OTP_MAX_ATTEMPTS) {
        active.consumedAtMs = nowMs;
        active.codeHash = '';
        return {
          ok: false,
          status: 429,
          user: null,
          error:
            lang === 'en'
              ? 'Too many incorrect attempts. This code is locked, please request a new one.'
              : 'Çok fazla hatalı deneme yapıldı. Bu kod kilitlendi, lütfen yeni bir kod isteyin.',
        };
      }
      const left = OTP_MAX_ATTEMPTS - active.attempts;
      return {
        ok: false,
        status: 401,
        user: null,
        error:
          lang === 'en'
            ? `Incorrect verification code. ${left} attempt(s) left.`
            : `Hatalı doğrulama kodu. ${left} deneme hakkınız kaldı.`,
      };
    }

    active.consumedAtMs = nowMs;
    active.codeHash = '';
  } else {
    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const activeRes = await client.query<{
        id: string;
        code_hash: string;
        expires_at: Date | string;
        attempts: number;
        consumed_at: Date | string | null;
      }>(
        `SELECT id, code_hash, expires_at, attempts, consumed_at
         FROM auth_otps
         WHERE email = $1
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [email]
      );

      const latest = activeRes.rows[0];
      if (!latest) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          status: 400,
          user: null,
          error:
            lang === 'en'
              ? 'No active verification code found. Please request a new code.'
              : 'Aktif bir doğrulama kodu bulunamadı. Lütfen yeni bir kod isteyin.',
        };
      }

      const expiresMs = new Date(latest.expires_at).getTime();
      if (latest.consumed_at !== null) {
        await client.query('ROLLBACK');
        if (Number(latest.attempts) >= OTP_MAX_ATTEMPTS && expiresMs > nowMs) {
          return {
            ok: false,
            status: 429,
            user: null,
            error:
              lang === 'en'
                ? 'Too many incorrect attempts. Please request a new verification code.'
                : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni bir doğrulama kodu isteyin.',
          };
        }
        return {
          ok: false,
          status: 400,
          user: null,
          error:
            lang === 'en'
              ? 'This verification code has already been used. Please request a new code.'
              : 'Bu doğrulama kodu daha önce kullanıldı. Lütfen yeni bir kod isteyin.',
        };
      }

      if (expiresMs <= nowMs) {
        await client.query(
          `UPDATE auth_otps SET consumed_at = NOW(), code_hash = '' WHERE id = $1`,
          [latest.id]
        );
        await client.query('COMMIT');
        return {
          ok: false,
          status: 400,
          user: null,
          error:
            lang === 'en'
              ? 'This verification code has expired. Please request a new one.'
              : 'Bu doğrulama kodunun süresi doldu. Lütfen yeni bir kod isteyin.',
        };
      }

      if (Number(latest.attempts) >= OTP_MAX_ATTEMPTS) {
        await client.query(
          `UPDATE auth_otps SET consumed_at = NOW(), code_hash = '' WHERE id = $1`,
          [latest.id]
        );
        await client.query('COMMIT');
        return {
          ok: false,
          status: 429,
          user: null,
          error:
            lang === 'en'
              ? 'Too many incorrect attempts. Please request a new verification code.'
              : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni bir doğrulama kodu isteyin.',
        };
      }

      if (!timingSafeHexMatch(latest.code_hash, candidateHash)) {
        const updRes = await client.query<{ attempts: number }>(
          `UPDATE auth_otps
           SET attempts = attempts + 1,
               consumed_at = CASE WHEN attempts + 1 >= $2 THEN NOW() ELSE consumed_at END,
               code_hash = CASE WHEN attempts + 1 >= $2 THEN '' ELSE code_hash END
           WHERE id = $1 AND consumed_at IS NULL
           RETURNING attempts`,
          [latest.id, OTP_MAX_ATTEMPTS]
        );
        await client.query('COMMIT');
        const nextAttempts = Number(updRes.rows[0]?.attempts ?? Number(latest.attempts) + 1);
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
          return {
            ok: false,
            status: 429,
            user: null,
            error:
              lang === 'en'
                ? 'Too many incorrect attempts. This code is locked, please request a new one.'
                : 'Çok fazla hatalı deneme yapıldı. Bu kod kilitlendi, lütfen yeni bir kod isteyin.',
          };
        }
        const left = Math.max(1, OTP_MAX_ATTEMPTS - nextAttempts);
        return {
          ok: false,
          status: 401,
          user: null,
          error:
            lang === 'en'
              ? `Incorrect verification code. ${left} attempt(s) left.`
              : `Hatalı doğrulama kodu. ${left} deneme hakkınız kaldı.`,
        };
      }

      const consumeRes = await client.query<{ id: string }>(
        `UPDATE auth_otps
         SET consumed_at = NOW(),
             code_hash = ''
         WHERE id = $1
           AND consumed_at IS NULL
           AND expires_at > NOW()
           AND attempts < $2
         RETURNING id`,
        [latest.id, OTP_MAX_ATTEMPTS]
      );

      if ((consumeRes.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          status: 400,
          user: null,
          error:
            lang === 'en'
              ? 'This verification code is no longer valid. Please request a new code.'
              : 'Bu doğrulama kodu artık geçerli değil. Lütfen yeni bir kod isteyin.',
        };
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const cleanGuestId = isValidDeviceId(params.guestId) ? params.guestId.trim().slice(0, 128) : undefined;
  const boundMismatch = Boolean(
    params.boundDeviceId && cleanGuestId && params.boundDeviceId !== cleanGuestId
  );
  const guestProfileRes =
    cleanGuestId && !boundMismatch
      ? await getProfileByDeviceId(cleanGuestId)
      : { profile: null };
  const initialAttribution: FirstTouchAttribution | null =
    (!guestProfileRes.profile?.userId ? guestProfileRes.profile?.firstTouchAttribution : null) ??
    sanitizeAttribution(params.requestAttribution) ??
    null;

  const { user: baseUser, isExistingAccount } = await resolveOrCreateUserByEmail(
    email,
    initialAttribution
  );
  const deviceOwnedByOtherUser = Boolean(
    cleanGuestId &&
      ((guestProfileRes.profile?.userId && guestProfileRes.profile.userId !== baseUser.id) ||
        (await isDeviceLinkedToAnotherUser(cleanGuestId, baseUser.id)))
  );
  const deviceAlreadyLinkedToUser = Boolean(
    cleanGuestId &&
      !deviceOwnedByOtherUser &&
      (baseUser.linkedDeviceIds.includes(cleanGuestId) ||
        guestProfileRes.profile?.userId === baseUser.id)
  );
  const isUnownedGuestDevice = Boolean(
    cleanGuestId &&
      !boundMismatch &&
      !deviceOwnedByOtherUser &&
      !deviceAlreadyLinkedToUser &&
      (!guestProfileRes.profile || !guestProfileRes.profile.userId)
  );
  const safeSnapshot = isUnownedGuestDevice ? params.localSnapshot : undefined;
  const guestExtra =
    isUnownedGuestDevice && cleanGuestId
      ? await fetchGuestDbExtras(cleanGuestId)
      : { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };

  const guestXp = isUnownedGuestDevice ? Math.max(0, guestProfileRes.profile?.xp ?? 0) : 0;
  const guestStreak = isUnownedGuestDevice ? Math.max(0, guestProfileRes.profile?.streak ?? 0) : 0;
  const guestSavedItemsSet = isUnownedGuestDevice
    ? new Set<string>([
        ...(guestProfileRes.profile?.favoriteIds ?? []),
        ...(Array.isArray(safeSnapshot?.favoriteIds) ? safeSnapshot.favoriteIds : []),
        ...(guestProfileRes.profile?.likedIds ?? []),
        ...guestExtra.likedSlugs,
        ...(Array.isArray(safeSnapshot?.likedIds) ? safeSnapshot.likedIds : []),
      ])
    : new Set<string>();
  const guestVocabCount = isUnownedGuestDevice
    ? Math.max(
        guestProfileRes.profile?.vocabNotebook?.length ?? 0,
        Array.isArray(safeSnapshot?.vocabNotebook) ? safeSnapshot.vocabNotebook.length : 0
      )
    : 0;
  const guestSavedCount = guestSavedItemsSet.size + guestVocabCount;
  const hasUnlinkedGuestProgress = Boolean(
    isUnownedGuestDevice && (guestXp > 0 || guestSavedCount > 0)
  );

  let persistedUser: AuthUserDto;
  let replaceLocal = false;
  let resetDeviceId = false;
  let needsMergeChoice = false;
  let existingAccountSummary: AccountProgressSummary | undefined;
  let guestSummary: AccountProgressSummary | undefined;

  if (deviceOwnedByOtherUser || boundMismatch) {
    // Device already belongs to another user or failed device-cookie binding: NEVER copy/merge its data or link it!
    persistedUser = baseUser;
    replaceLocal = true;
    resetDeviceId = true;
  } else if (isExistingAccount && hasUnlinkedGuestProgress) {
    // Existing account + genuinely unowned guest progress on this device: NEVER auto-merge or overwrite; ask user!
    needsMergeChoice = true;
    const existingSavedSet = new Set<string>([
      ...baseUser.favoriteIds,
      ...baseUser.likedIds,
    ]);
    existingAccountSummary = {
      nickname: baseUser.nickname || (lang === 'en' ? 'Curiosity Explorer' : 'Merak Kâşifi'),
      xp: baseUser.xp,
      streak: baseUser.streak,
      savedCount: existingSavedSet.size + baseUser.vocabNotebook.length,
    };
    guestSummary = {
      nickname:
        guestProfileRes.profile?.username ||
        (typeof safeSnapshot?.nickname === 'string' && safeSnapshot.nickname.trim()
          ? sanitizeDisplayText(safeSnapshot.nickname, 28)
          : lang === 'en'
            ? 'Guest Explorer'
            : 'Misafir Kâşif'),
      xp: guestXp,
      streak: guestStreak,
      savedCount: guestSavedCount,
    };
    persistedUser = baseUser;
  } else if (isExistingAccount && !hasUnlinkedGuestProgress) {
    // Existing account + zero unowned guest progress (or device already belongs to this user)
    let canAttachDevice = deviceAlreadyLinkedToUser;
    if (isUnownedGuestDevice && cleanGuestId) {
      canAttachDevice = await claimUnownedGuestDevice(cleanGuestId, baseUser.id, baseUser.nickname);
    }
    const linkedDeviceIds = sanitizeStringArray(
      [...baseUser.linkedDeviceIds, ...(canAttachDevice && cleanGuestId ? [cleanGuestId] : [])],
      50
    );
    persistedUser = await saveMergedUserToDb(
      {
        ...baseUser,
        linkedDeviceIds,
        updatedAt: new Date().toISOString(),
      },
      canAttachDevice ? cleanGuestId : null
    );
    replaceLocal = true;
  } else {
    // Brand new email account: only carry over guest progress if device is genuinely unowned and atomically claimed
    let claimedNewGuest = false;
    if (isUnownedGuestDevice && cleanGuestId) {
      claimedNewGuest = await claimUnownedGuestDevice(cleanGuestId, baseUser.id, baseUser.nickname);
    }
    if (claimedNewGuest && cleanGuestId) {
      const mergedUser = mergeUserProgress(
        baseUser,
        guestProfileRes.profile,
        guestExtra,
        cleanGuestId,
        safeSnapshot
      );
      mergedUser.guestMergedAt = new Date().toISOString();
      persistedUser = await saveMergedUserToDb(mergedUser, cleanGuestId);
      replaceLocal = true;
    } else {
      persistedUser = baseUser;
      replaceLocal = true;
      if (cleanGuestId && !deviceAlreadyLinkedToUser) {
        resetDeviceId = true;
      }
    }
  }

  if (needsMergeChoice && existingAccountSummary && guestSummary && cleanGuestId) {
    const pendingMergeToken = randomBytes(32).toString('base64url');
    const pendingTokenHash = hashSessionToken(pendingMergeToken);
    const pendingSessionId = randomUUID();
    const pendingMeta: PendingMergeMeta = {
      existingAccountSummary,
      guestSummary,
    };

    if (!hasDatabaseUrl()) {
      getMemorySessionsByHash().set(pendingTokenHash, {
        id: pendingSessionId,
        userId: persistedUser.id,
        tokenHash: pendingTokenHash,
        expiresAtMs: nowMs + PENDING_MERGE_TTL_SECONDS * 1000,
        lastSeenAtMs: nowMs,
        createdAtMs: nowMs,
        pendingMergeGuestId: cleanGuestId,
        pendingMergeMeta: pendingMeta,
      });
    } else {
      const pool = getPool();
      await pool.query(
        `INSERT INTO user_sessions (
           id, user_id, token_hash, expires_at, pending_merge_guest_id, pending_merge_meta
         )
         VALUES (
           $1, $2, $3, NOW() + ($4::int * INTERVAL '1 second'), $5, $6::jsonb
         )`,
        [
          pendingSessionId,
          persistedUser.id,
          pendingTokenHash,
          PENDING_MERGE_TTL_SECONDS,
          cleanGuestId,
          JSON.stringify(pendingMeta),
        ]
      );
    }

    return {
      ok: true,
      status: 200,
      user: null,
      pendingMergeToken,
      needsMergeChoice: true,
      existingAccountSummary,
      guestSummary,
    };
  }

  const sessionToken = randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(sessionToken);
  const sessionId = randomUUID();

  if (!hasDatabaseUrl()) {
    getMemorySessionsByHash().set(tokenHash, {
      id: sessionId,
      userId: persistedUser.id,
      tokenHash,
      expiresAtMs: nowMs + SESSION_MAX_AGE_SECONDS * 1000,
      lastSeenAtMs: nowMs,
      createdAtMs: nowMs,
      pendingMergeGuestId: null,
      pendingMergeMeta: null,
    });
  } else {
    const pool = getPool();
    await pool.query(
      `INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')`,
      [sessionId, persistedUser.id, tokenHash]
    );
  }

  return {
    ok: true,
    status: 200,
    user: persistedUser,
    sessionToken,
    ...(replaceLocal ? { replaceLocal: true } : {}),
    ...(resetDeviceId ? { resetDeviceId: true } : {}),
  };
}

export async function mergeGuestDataIntoUser(params: {
  userId: string;
  guestId?: string;
  boundDeviceId?: string | null;
  localSnapshot?: LocalMemorySnapshot;
  mode?: GuestMergeMode;
  /** Internal test hook invoked after claiming the guest device and before persisting the user record. */
  __beforeSaveHook?: () => void | Promise<void>;
}): Promise<AuthUserDto | null> {
  const mode: GuestMergeMode = params.mode === 'keep_existing' ? 'keep_existing' : 'merge';
  const cleanGuestId = isValidDeviceId(params.guestId) ? params.guestId.trim().slice(0, 128) : undefined;
  const boundMismatch = Boolean(
    params.boundDeviceId && cleanGuestId && params.boundDeviceId !== cleanGuestId
  );

  if (!hasDatabaseUrl()) {
    const usersById = getMemoryUsersById();
    const userIdByEmail = getMemoryUserIdByEmail();
    const profileMap = getMemoryProfileMap();
    const guestMerges = getMemoryGuestMerges();

    const user = usersById.get(params.userId) ?? null;
    if (!user) return null;

    const mergeKey = cleanGuestId ? `${user.id}:${cleanGuestId}` : null;
    if (mergeKey && guestMerges.has(mergeKey)) {
      return user;
    }

    const existingProfile = cleanGuestId && !boundMismatch ? (profileMap.get(cleanGuestId) ?? null) : null;
    const deviceOwnedByOtherUser = Boolean(
      cleanGuestId &&
        ((existingProfile?.userId && existingProfile.userId !== user.id) ||
          (await isDeviceLinkedToAnotherUser(cleanGuestId, user.id)))
    );

    if (deviceOwnedByOtherUser || boundMismatch) {
      return user;
    }

    // Snapshot for atomic rollback on any failure in memory mode
    const userSnapshot = structuredClone(user);
    const profileSnapshot = existingProfile ? structuredClone(existingProfile) : null;
    const hadProfile = Boolean(cleanGuestId && profileMap.has(cleanGuestId));

    try {
      if (mode === 'keep_existing') {
        let canOverwriteAndLink = Boolean(
          cleanGuestId && (!existingProfile?.userId || existingProfile.userId === user.id)
        );
        if (cleanGuestId && !existingProfile?.userId) {
          canOverwriteAndLink = await claimUnownedGuestDevice(cleanGuestId, user.id, user.nickname);
        }
        if (params.__beforeSaveHook) {
          await params.__beforeSaveHook();
        }
        const linkedDeviceIds = sanitizeStringArray(
          [...user.linkedDeviceIds, ...(canOverwriteAndLink && cleanGuestId ? [cleanGuestId] : [])],
          50
        );
        const updatedUser: AuthUserDto = {
          ...user,
          linkedDeviceIds,
          updatedAt: new Date().toISOString(),
        };
        const saved = await saveMergedUserToDb(
          updatedUser,
          canOverwriteAndLink ? cleanGuestId : null,
          { overwriteGuestProfile: true }
        );
        if (mergeKey && canOverwriteAndLink) {
          guestMerges.set(mergeKey, {
            mode: 'keep_existing',
            completedAt: new Date().toISOString(),
          });
        }
        return saved;
      }

      if (!cleanGuestId || user.linkedDeviceIds.includes(cleanGuestId) || existingProfile?.userId) {
        return user;
      }

      const claimed = await claimUnownedGuestDevice(cleanGuestId, user.id, user.nickname);
      if (!claimed) {
        return user;
      }

      if (params.__beforeSaveHook) {
        await params.__beforeSaveHook();
      }

      const guestExtra = await fetchGuestDbExtras(cleanGuestId);
      const merged = mergeUserProgress(
        user,
        existingProfile,
        guestExtra,
        cleanGuestId,
        params.localSnapshot,
        { addUnlinkedDeviceXp: true }
      );
      merged.guestMergedAt = new Date().toISOString();

      const saved = await saveMergedUserToDb(merged, cleanGuestId);
      if (mergeKey) {
        guestMerges.set(mergeKey, {
          mode: 'merge',
          completedAt: new Date().toISOString(),
        });
      }
      return saved;
    } catch (err) {
      // Atomic rollback of in-memory state
      usersById.set(userSnapshot.id, userSnapshot);
      userIdByEmail.set(userSnapshot.email, userSnapshot.id);
      if (cleanGuestId) {
        if (hadProfile && profileSnapshot) {
          profileMap.set(cleanGuestId, profileSnapshot);
        } else {
          profileMap.delete(cleanGuestId);
        }
      }
      if (mergeKey) {
        guestMerges.delete(mergeKey);
      }
      throw err;
    }
  }

  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userRes = await client.query<DbUserRow>(
      `SELECT ${USER_SELECT_COLUMNS}
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [params.userId]
    );
    const userRow = userRes.rows[0];
    if (!userRow) {
      await client.query('ROLLBACK');
      return null;
    }
    const user = mapDbUserRowToDto(userRow);

    if (cleanGuestId) {
      const existingMergeRes = await client.query<{ mode: string }>(
        `SELECT mode
         FROM guest_merges
         WHERE user_id = $1 AND guest_device_id = $2
         LIMIT 1`,
        [user.id, cleanGuestId]
      );
      if ((existingMergeRes.rowCount ?? 0) > 0) {
        await client.query('COMMIT');
        return user;
      }
    }

    if (boundMismatch) {
      await client.query('COMMIT');
      return user;
    }

    // Lock the guest profile row if it exists so concurrent merge attempts serialize cleanly.
    let guestProfile: Awaited<ReturnType<typeof getProfileByDeviceId>>['profile'] = null;
    if (cleanGuestId) {
      const profRes = await client.query<{
        device_id: string;
        user_id: string | null;
        username: string | null;
        handle: string | null;
        xp: number | null;
        weekly_xp: number | null;
        daily_best_score: number | null;
        last_daily_quiz_date: string | null;
        streak: number | null;
        last_visit_date: string | null;
        seen_ids: unknown;
        favorite_ids: unknown;
        liked_ids: unknown;
        vocab_notebook: unknown;
        category_weights: unknown;
        category_accuracy: unknown;
        badges: unknown;
        updated_at: Date | string | null;
      }>(
        `SELECT device_id, user_id, username, handle, xp, weekly_xp, daily_best_score,
                last_daily_quiz_date, streak, last_visit_date, seen_ids, favorite_ids,
                liked_ids, vocab_notebook, category_weights, category_accuracy, badges, updated_at
         FROM profiles
         WHERE device_id = $1
         FOR UPDATE`,
        [cleanGuestId]
      );
      const pRow = profRes.rows[0];
      if (pRow) {
        guestProfile = {
          deviceId: pRow.device_id,
          userId: pRow.user_id || null,
          username: typeof pRow.username === 'string' ? pRow.username : '',
          handle: typeof pRow.handle === 'string' ? pRow.handle : '',
          xp: sanitizeNonNegInt(pRow.xp, 0),
          weeklyXp: sanitizeNonNegInt(pRow.weekly_xp, 0),
          dailyBestScore: sanitizeNonNegInt(pRow.daily_best_score, 0),
          lastDailyQuizDate: sanitizeDateStr(pRow.last_daily_quiz_date),
          streak: sanitizeNonNegInt(pRow.streak, 0, 36500),
          lastVisitDate: sanitizeDateStr(pRow.last_visit_date),
          seenIds: sanitizeStringArray(pRow.seen_ids, 2500),
          favoriteIds: sanitizeStringArray(pRow.favorite_ids, 500),
          likedIds: sanitizeStringArray(pRow.liked_ids, 500),
          vocabNotebook: sanitizeVocabNotebook(pRow.vocab_notebook, 250),
          categoryWeights: sanitizeCategoryWeights(pRow.category_weights),
          categoryAccuracy: sanitizeCategoryAccuracy(pRow.category_accuracy),
          badges: normalizeBadgeList(pRow.badges),
          updatedAt:
            pRow.updated_at instanceof Date
              ? pRow.updated_at.toISOString()
              : String(pRow.updated_at || new Date().toISOString()),
        };
      }
    }

    const deviceOwnedByOtherUser = Boolean(
      cleanGuestId &&
        ((guestProfile?.userId && guestProfile.userId !== user.id) ||
          (await isDeviceLinkedToAnotherUser(cleanGuestId, user.id, client)))
    );

    if (deviceOwnedByOtherUser) {
      await client.query('COMMIT');
      return user;
    }

    const canAttachGuest = Boolean(
      cleanGuestId && (!guestProfile?.userId || guestProfile.userId === user.id)
    );

    if (mode === 'keep_existing') {
      let canOverwriteAndLink = canAttachGuest && Boolean(cleanGuestId);
      if (cleanGuestId && !guestProfile?.userId) {
        canOverwriteAndLink = await claimUnownedGuestDevice(
          cleanGuestId,
          user.id,
          user.nickname,
          client
        );
      }
      if (params.__beforeSaveHook) {
        await params.__beforeSaveHook();
      }
      const linkedDeviceIds = sanitizeStringArray(
        [...user.linkedDeviceIds, ...(canOverwriteAndLink && cleanGuestId ? [cleanGuestId] : [])],
        50
      );
      const updatedUser: AuthUserDto = {
        ...user,
        linkedDeviceIds,
        updatedAt: new Date().toISOString(),
      };
      const saved = await saveMergedUserToDb(
        updatedUser,
        canOverwriteAndLink ? cleanGuestId : null,
        { overwriteGuestProfile: true, queryClient: client }
      );
      if (canOverwriteAndLink && cleanGuestId) {
        await client.query(
          `INSERT INTO guest_merges (user_id, guest_device_id, mode)
           VALUES ($1, $2, 'keep_existing')
           ON CONFLICT (user_id, guest_device_id) DO NOTHING`,
          [user.id, cleanGuestId]
        );
      }
      await client.query('COMMIT');
      return saved;
    }

    // Idempotency and single-owner guard: only merge when device is genuinely unowned and atomically claimed now.
    if (!cleanGuestId || user.linkedDeviceIds.includes(cleanGuestId) || guestProfile?.userId) {
      await client.query('COMMIT');
      return user;
    }

    const claimed = await claimUnownedGuestDevice(cleanGuestId, user.id, user.nickname, client);
    if (!claimed) {
      await client.query('COMMIT');
      return user;
    }

    if (params.__beforeSaveHook) {
      await params.__beforeSaveHook();
    }

    const guestExtra = await fetchGuestDbExtras(cleanGuestId, client);
    const merged = mergeUserProgress(
      user,
      guestProfile,
      guestExtra,
      cleanGuestId,
      params.localSnapshot,
      { addUnlinkedDeviceXp: true }
    );
    merged.guestMergedAt = new Date().toISOString();

    const saved = await saveMergedUserToDb(merged, cleanGuestId, { queryClient: client });
    await client.query(
      `INSERT INTO guest_merges (user_id, guest_device_id, mode)
       VALUES ($1, $2, 'merge')
       ON CONFLICT (user_id, guest_device_id) DO NOTHING`,
      [user.id, cleanGuestId]
    );
    await client.query('COMMIT');
    return saved;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const SESSION_LAST_SEEN_THROTTLE_MS = 15 * 60 * 1000;

export interface GetSessionOptions {
  touchLastSeen?: boolean;
}

export async function getSessionUserFromToken(
  rawToken: string | null | undefined,
  options?: GetSessionOptions
): Promise<AuthUserDto | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const tokenHash = hashSessionToken(rawToken.trim());
  const nowMs = Date.now();
  const touchLastSeen = options?.touchLastSeen !== false;

  if (!hasDatabaseUrl()) {
    const sessions = getMemorySessionsByHash();
    const session = sessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAtMs <= nowMs) {
      sessions.delete(tokenHash);
      return null;
    }
    if (session.pendingMergeGuestId) return null;
    if (!timingSafeHexMatch(session.tokenHash, tokenHash)) return null;
    if (
      touchLastSeen &&
      (!session.lastSeenAtMs || nowMs - session.lastSeenAtMs >= SESSION_LAST_SEEN_THROTTLE_MS)
    ) {
      session.lastSeenAtMs = nowMs;
    }
    return getMemoryUsersById().get(session.userId) ?? null;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<
    DbUserRow & { session_id: string; token_hash: string; last_seen_at: Date | string | null }
  >(
    `SELECT ${USER_SELECT_COLUMNS_U}, s.id AS session_id, s.token_hash, s.last_seen_at
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > NOW()
       AND s.pending_merge_guest_id IS NULL
     LIMIT 1`,
    [tokenHash]
  );

  const row = res.rows[0];
  if (!row || !timingSafeHexMatch(row.token_hash, tokenHash)) return null;

  if (touchLastSeen) {
    const lastSeenMs =
      row.last_seen_at instanceof Date
        ? row.last_seen_at.getTime()
        : row.last_seen_at
          ? Date.parse(String(row.last_seen_at))
          : NaN;
    const shouldTouchLastSeen =
      !Number.isFinite(lastSeenMs) || nowMs - lastSeenMs >= SESSION_LAST_SEEN_THROTTLE_MS;
    if (shouldTouchLastSeen) {
      await pool
        .query(
          `UPDATE user_sessions
           SET last_seen_at = NOW()
           WHERE id = $1
             AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '15 minutes')`,
          [row.session_id]
        )
        .catch(() => {});
    }
  }

  return mapDbUserRowToDto(row);
}

export async function getSessionUserFromRequest(
  request: Request,
  options?: GetSessionOptions
): Promise<AuthUserDto | null> {
  const token = readSessionCookieFromRequest(request);
  return getSessionUserFromToken(token, options);
}

export interface PendingMergeSession {
  sessionId: string;
  user: AuthUserDto;
  guestId: string;
  existingAccountSummary: AccountProgressSummary;
  guestSummary: AccountProgressSummary;
}

function parsePendingMergeMeta(raw: unknown): PendingMergeMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PendingMergeMeta>;
  const existing = obj.existingAccountSummary;
  const guest = obj.guestSummary;
  if (!existing || !guest || typeof existing !== 'object' || typeof guest !== 'object') {
    return null;
  }
  return {
    existingAccountSummary: {
      nickname: typeof existing.nickname === 'string' ? existing.nickname : 'Curiosity Explorer',
      xp: sanitizeNonNegInt(existing.xp, 0),
      streak: sanitizeNonNegInt(existing.streak, 0, 36500),
      savedCount: sanitizeNonNegInt(existing.savedCount, 0),
    },
    guestSummary: {
      nickname: typeof guest.nickname === 'string' ? guest.nickname : 'Guest Explorer',
      xp: sanitizeNonNegInt(guest.xp, 0),
      streak: sanitizeNonNegInt(guest.streak, 0, 36500),
      savedCount: sanitizeNonNegInt(guest.savedCount, 0),
    },
  };
}

export async function getPendingMergeSessionFromToken(
  rawToken: string | null | undefined
): Promise<PendingMergeSession | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const tokenHash = hashSessionToken(rawToken.trim());
  const nowMs = Date.now();

  if (!hasDatabaseUrl()) {
    const sessions = getMemorySessionsByHash();
    const session = sessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAtMs <= nowMs) {
      sessions.delete(tokenHash);
      return null;
    }
    if (!session.pendingMergeGuestId || !session.pendingMergeMeta) return null;
    if (!timingSafeHexMatch(session.tokenHash, tokenHash)) return null;
    const user = getMemoryUsersById().get(session.userId);
    if (!user) return null;
    session.lastSeenAtMs = nowMs;
    const existingSavedSet = new Set<string>([...user.favoriteIds, ...user.likedIds]);
    return {
      sessionId: session.id,
      user,
      guestId: session.pendingMergeGuestId,
      existingAccountSummary: {
        nickname: user.nickname || session.pendingMergeMeta.existingAccountSummary.nickname,
        xp: user.xp,
        streak: user.streak,
        savedCount: existingSavedSet.size + user.vocabNotebook.length,
      },
      guestSummary: session.pendingMergeMeta.guestSummary,
    };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<
    DbUserRow & {
      session_id: string;
      token_hash: string;
      pending_merge_guest_id: string | null;
      pending_merge_meta: unknown;
      expires_at: Date | string;
    }
  >(
    `SELECT ${USER_SELECT_COLUMNS_U},
            s.id AS session_id,
            s.token_hash,
            s.pending_merge_guest_id,
            s.pending_merge_meta,
            s.expires_at
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.pending_merge_guest_id IS NOT NULL
     LIMIT 1`,
    [tokenHash]
  );

  const row = res.rows[0];
  if (!row || !timingSafeHexMatch(row.token_hash, tokenHash)) return null;

  const expiresMs = new Date(row.expires_at).getTime();
  if (expiresMs <= nowMs) {
    await pool.query(`DELETE FROM user_sessions WHERE id = $1`, [row.session_id]).catch(() => {});
    return null;
  }

  const meta = parsePendingMergeMeta(row.pending_merge_meta);
  if (!row.pending_merge_guest_id || !meta) return null;

  const user = mapDbUserRowToDto(row);
  const existingSavedSet = new Set<string>([...user.favoriteIds, ...user.likedIds]);
  return {
    sessionId: row.session_id,
    user,
    guestId: row.pending_merge_guest_id,
    existingAccountSummary: {
      nickname: user.nickname || meta.existingAccountSummary.nickname,
      xp: user.xp,
      streak: user.streak,
      savedCount: existingSavedSet.size + user.vocabNotebook.length,
    },
    guestSummary: meta.guestSummary,
  };
}

export async function getPendingMergeSessionFromRequest(
  request: Request
): Promise<PendingMergeSession | null> {
  const token = readPendingMergeCookieFromRequest(request);
  return getPendingMergeSessionFromToken(token);
}

export async function promotePendingMergeSession(
  rawPendingToken: string,
  userId: string
): Promise<string> {
  const pendingHash = hashSessionToken(rawPendingToken.trim());
  const sessionToken = randomBytes(32).toString('base64url');
  const nextTokenHash = hashSessionToken(sessionToken);
  const nextSessionId = randomUUID();
  const nowMs = Date.now();

  if (!hasDatabaseUrl()) {
    const sessions = getMemorySessionsByHash();
    sessions.delete(pendingHash);
    sessions.set(nextTokenHash, {
      id: nextSessionId,
      userId,
      tokenHash: nextTokenHash,
      expiresAtMs: nowMs + SESSION_MAX_AGE_SECONDS * 1000,
      lastSeenAtMs: nowMs,
      createdAtMs: nowMs,
      pendingMergeGuestId: null,
      pendingMergeMeta: null,
    });
    return sessionToken;
  }

  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM user_sessions WHERE token_hash = $1`, [pendingHash]);
    await client.query(
      `INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')`,
      [nextSessionId, userId, nextTokenHash]
    );
    await client.query('COMMIT');
    return sessionToken;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function revokeSessionFromRequest(request: Request): Promise<void> {
  const tokens = [
    readSessionCookieFromRequest(request),
    readPendingMergeCookieFromRequest(request),
  ].filter((t): t is string => Boolean(t && t.trim().length >= 16));
  if (tokens.length === 0) return;

  const hashes = tokens.map((t) => hashSessionToken(t.trim()));

  if (!hasDatabaseUrl()) {
    const sessions = getMemorySessionsByHash();
    for (const h of hashes) {
      sessions.delete(h);
    }
    return;
  }

  await ensureSchema();
  const pool = getPool();
  await pool.query(`DELETE FROM user_sessions WHERE token_hash = ANY($1::text[])`, [hashes]);
}

export async function syncAuthenticatedUserFromProfile(params: {
  userId: string;
  deviceId?: string;
  snapshot: LocalMemorySnapshot;
  trustedDailyBestScore?: boolean;
  existingUser?: AuthUserDto | null;
  skipCurrentDeviceProfileUpdate?: boolean;
}): Promise<AuthUserDto | null> {
  const user =
    params.existingUser && params.existingUser.id === params.userId
      ? params.existingUser
      : await getUserById(params.userId);
  if (!user) return null;

  const cleanDeviceId = isValidDeviceId(params.deviceId)
    ? params.deviceId.trim().slice(0, 128)
    : undefined;
  const isCurrentDeviceAlreadyLinked = Boolean(
    !cleanDeviceId || user.linkedDeviceIds.includes(cleanDeviceId)
  );
  const merged = mergeUserProgress(
    user,
    null,
    { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' },
    cleanDeviceId,
    params.snapshot,
    { trustedDailyBestScore: Boolean(params.trustedDailyBestScore) }
  );

  // Allow explicit custom nickname updates from an already-authenticated session
  const incomingNick =
    typeof params.snapshot.nickname === 'string'
      ? sanitizeDisplayText(params.snapshot.nickname, 28)
      : '';
  if (incomingNick && !isGenericNickname(incomingNick)) {
    merged.nickname = incomingNick;
  }

  return saveMergedUserToDb(merged, cleanDeviceId, {
    skipCurrentDeviceProfileUpdate: Boolean(params.skipCurrentDeviceProfileUpdate),
    skipFactEventsBackfill: isCurrentDeviceAlreadyLinked,
  });
}

export async function syncAuthenticatedUserFromEvents(params: {
  userId: string;
  deviceId?: string;
  xpDelta: number;
  streak?: number;
  username?: string;
  addedLikes?: string[];
  removedLikes?: string[];
  addedFavorites?: string[];
  removedFavorites?: string[];
  addedSeenIds?: string[];
  existingUser?: AuthUserDto | null;
  skipProfileLinkUpdate?: boolean;
}): Promise<void> {
  const user =
    params.existingUser && params.existingUser.id === params.userId
      ? params.existingUser
      : await getUserById(params.userId);
  if (!user) return;

  const cleanDeviceId = isValidDeviceId(params.deviceId)
    ? params.deviceId.trim().slice(0, 128)
    : undefined;
  const xpDelta = Math.max(0, Math.floor(params.xpDelta));

  const removedSet = new Set(params.removedLikes ?? []);
  const likedSet = new Set(user.likedIds.filter((id) => !removedSet.has(id)));
  for (const slug of params.addedLikes ?? []) {
    if (slug && !removedSet.has(slug)) {
      likedSet.add(slug);
    }
  }

  const removedFavSet = new Set(params.removedFavorites ?? []);
  const favSet = new Set(user.favoriteIds.filter((id) => !removedFavSet.has(id)));
  for (const slug of params.addedFavorites ?? []) {
    if (slug && !removedFavSet.has(slug)) {
      favSet.add(slug);
    }
  }

  const seenSet = new Set(user.seenIds);
  for (const slug of params.addedSeenIds ?? []) {
    if (slug) seenSet.add(slug);
  }

  const nextNickname = pickPreferredNickname(user.nickname, params.username);
  const nextLikedIds = Array.from(likedSet).slice(0, 500);
  const nextFavoriteIds = Array.from(favSet).slice(0, 500);
  const nextSeenIds = Array.from(seenSet).slice(-2500);
  const nextDeviceIds = sanitizeStringArray(
    [...user.linkedDeviceIds, ...(cleanDeviceId ? [cleanDeviceId] : [])],
    50
  );

  if (!hasDatabaseUrl()) {
    const activeMap = getMemoryUserActiveDateMap();
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    let nextStreak = user.streak;
    if (xpDelta > 0) {
      const lastActive = activeMap.get(user.id) || user.lastVisitDate;
      if (lastActive === today) {
        nextStreak = Math.max(user.streak, 1);
      } else if (lastActive === yesterday) {
        nextStreak = user.streak + 1;
      } else {
        nextStreak = 1;
      }
      activeMap.set(user.id, today);
    }

    const nextUser: AuthUserDto = {
      ...user,
      nickname: nextNickname,
      xp: user.xp + xpDelta,
      weeklyXp: user.weeklyXp + xpDelta,
      streak: nextStreak,
      lastVisitDate: xpDelta > 0 ? today : user.lastVisitDate,
      seenIds: nextSeenIds,
      favoriteIds: nextFavoriteIds,
      likedIds: nextLikedIds,
      linkedDeviceIds: nextDeviceIds,
      updatedAt: new Date().toISOString(),
    };
    await saveMergedUserToDb(nextUser, cleanDeviceId);
    return;
  }

  await ensureSchema();
  const pool = getPool();
  await pool.query(
    `UPDATE users
     SET nickname = $2,
         xp = COALESCE(xp, 0) + $3,
         weekly_xp = COALESCE(weekly_xp, 0) + $3,
         streak = CASE
           WHEN $3 > 0 THEN
             CASE
               WHEN last_active_date = CURRENT_DATE THEN GREATEST(COALESCE(streak, 0), 1)
               WHEN last_active_date = (CURRENT_DATE - INTERVAL '1 day')::date THEN COALESCE(streak, 0) + 1
               ELSE 1
             END
           ELSE COALESCE(streak, 0)
         END,
         last_active_date = CASE WHEN $3 > 0 THEN CURRENT_DATE ELSE last_active_date END,
         last_visit_date = CASE WHEN $3 > 0 THEN TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD') ELSE last_visit_date END,
         liked_ids = $4::jsonb,
         linked_device_ids = $5::jsonb,
         favorite_ids = $6::jsonb,
         seen_ids = $7::jsonb,
         updated_at = NOW()
     WHERE id = $1`,
    [
      user.id,
      nextNickname,
      xpDelta,
      JSON.stringify(nextLikedIds),
      JSON.stringify(nextDeviceIds),
      JSON.stringify(nextFavoriteIds),
      JSON.stringify(nextSeenIds),
    ]
  );

  if (!params.skipProfileLinkUpdate && cleanDeviceId && isValidDeviceId(cleanDeviceId)) {
    await pool.query(
      `UPDATE profiles SET user_id = $2 WHERE device_id = $1 AND (user_id IS NULL OR user_id = $2)`,
      [cleanDeviceId, user.id]
    );
  }
}
