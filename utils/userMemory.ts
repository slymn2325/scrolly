import type { CategoryId, Language } from '@/i18n/translations';
import { isAppearanceMode, resolveDocumentDark, type AppearanceMode } from '@/lib/theme';
import { cryptoRandomUuid } from '@/utils/cryptoRandom';
import { LEAGUE_SHIELD_MAP, type LeagueTierId } from '@/utils/icons8Assets';

export type { AppearanceMode };

const LOCAL_STORAGE_KEY = 'merak_user_state_v1';
const COOKIE_NAME = 'merak_user_summary';
export const TOTAL_CARDS_VIEWED_STORAGE_KEY = 'scrolly_total_cards_viewed';
let lastSyncedThemeDark: boolean | null = null;

export function getTotalCardsViewed(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(TOTAL_CARDS_VIEWED_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function incrementTotalCardsViewed(): number {
  if (typeof window === 'undefined') return 0;
  const next = getTotalCardsViewed() + 1;
  try {
    window.localStorage.setItem(TOTAL_CARDS_VIEWED_STORAGE_KEY, String(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export type { LeagueTierId };

export interface CategoryAccuracyStat {
  attempts: number;
  totalPct: number;
}

export type WeightCategoryId = CategoryId | 'vocabulary';
export type CategoryWeightsMap = Record<CategoryId, number> & { vocabulary?: number };

export interface UserMemoryState {
  playerId: string;
  nickname: string;
  lang: Language;
  darkMode: boolean;
  themeCustomized?: boolean;
  /** light, dark, or system. Absent keeps the legacy darkMode boolean. */
  appearance?: AppearanceMode;
  xp: number;
  weeklyXp: number;
  dailyBestScore: number;
  lastDailyQuizDate: string;
  highestLeagueId: LeagueTierId;
  notificationsEnabled: boolean;
  seenIds: string[];
  recentFiveIds: string[];
  cardsSinceLastQuiz: number;
  totalSwipes: number;
  favoriteIds: string[];
  categoryWeights: CategoryWeightsMap;
  categoryAccuracy?: Record<CategoryId, CategoryAccuracyStat>;
  streakDays: number;
  lastVisitDate: string;
  /** Local calendar day (YYYY-MM-DD) of the last real XP / discovery action. Empty for clean guests. */
  lastActiveDate?: string;
  badges: string[];
  soundEnabled: boolean;
  cookieAccepted: boolean;
  isReturningUser: boolean;
  rewindsRemaining: number;
  unlimitedRewindsUnlocked: boolean;
}

export interface LeagueInfo {
  id: LeagueTierId;
  label: string;
  emoji: string;
  shieldIcon: string;
  colorClass: string;
  minXp: number;
  nextMinXp: number | null;
}

const LEAGUE_ORDER: Record<LeagueTierId, number> = {
  bronze: 0,
  silver: 1,
  gold: 2,
  platinum: 3,
  diamond: 4,
};

export function getLeagueInfo(xp: number, lang: Language): LeagueInfo {
  if (xp >= 2800) {
    return {
      id: 'diamond',
      label: lang === 'tr' ? 'Elmas Üstat' : 'Diamond Grandmaster',
      emoji: '💎',
      shieldIcon: LEAGUE_SHIELD_MAP.diamond,
      colorClass: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-700',
      minXp: 2800,
      nextMinXp: null,
    };
  }
  if (xp >= 1800) {
    return {
      id: 'platinum',
      label: lang === 'tr' ? 'Platin Deha' : 'Platinum Genius',
      emoji: '💠',
      shieldIcon: LEAGUE_SHIELD_MAP.platinum,
      colorClass: 'bg-cyan-100 text-cyan-900 border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-200 dark:border-cyan-700',
      minXp: 1800,
      nextMinXp: 2800,
    };
  }
  if (xp >= 1000) {
    return {
      id: 'gold',
      label: lang === 'tr' ? 'Altın Bilgin' : 'Gold Scholar',
      emoji: '🥇',
      shieldIcon: LEAGUE_SHIELD_MAP.gold,
      colorClass: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700',
      minXp: 1000,
      nextMinXp: 1800,
    };
  }
  if (xp >= 400) {
    return {
      id: 'silver',
      label: lang === 'tr' ? 'Gümüş Meraklı' : 'Silver Curious',
      emoji: '🥈',
      shieldIcon: LEAGUE_SHIELD_MAP.silver,
      colorClass: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
      minXp: 400,
      nextMinXp: 1000,
    };
  }
  return {
    id: 'bronze',
    label: lang === 'tr' ? 'Bronz Kaşif' : 'Bronze Explorer',
    emoji: '🥉',
    shieldIcon: LEAGUE_SHIELD_MAP.bronze,
    colorClass: 'bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-700',
    minXp: 0,
    nextMinXp: 400,
  };
}

export function createEmptyWeights(): CategoryWeightsMap {
  return {
    space: 0,
    nature: 0,
    human_body: 0,
    history: 0,
    science: 0,
    records: 0,
    statistics: 0,
    psychology: 0,
    tech_ai: 0,
    economics: 0,
    art_design: 0,
    philosophy: 0,
    food_science: 0,
    geography: 0,
    mythology: 0,
    etymology: 0,
    everyday_physics: 0,
    vocabulary: 0,
  };
}

export function createEmptyCategoryAccuracy(): Record<CategoryId, CategoryAccuracyStat> {
  return {
    space: { attempts: 0, totalPct: 0 },
    nature: { attempts: 0, totalPct: 0 },
    human_body: { attempts: 0, totalPct: 0 },
    history: { attempts: 0, totalPct: 0 },
    science: { attempts: 0, totalPct: 0 },
    records: { attempts: 0, totalPct: 0 },
    statistics: { attempts: 0, totalPct: 0 },
    psychology: { attempts: 0, totalPct: 0 },
    tech_ai: { attempts: 0, totalPct: 0 },
    economics: { attempts: 0, totalPct: 0 },
    art_design: { attempts: 0, totalPct: 0 },
    philosophy: { attempts: 0, totalPct: 0 },
    food_science: { attempts: 0, totalPct: 0 },
    geography: { attempts: 0, totalPct: 0 },
    mythology: { attempts: 0, totalPct: 0 },
    etymology: { attempts: 0, totalPct: 0 },
    everyday_physics: { attempts: 0, totalPct: 0 },
  };
}

function normalizeCategoryKey(rawCategory?: string): CategoryId | null {
  const clean = (rawCategory || '').trim().toLowerCase();
  const normalized =
    clean === 'weird_records' || clean === 'weird-records'
      ? 'records'
      : clean === 'istatistik'
        ? 'statistics'
        : clean === 'human-body'
          ? 'human_body'
          : clean === 'tech-ai'
            ? 'tech_ai'
            : clean === 'art-design'
              ? 'art_design'
              : clean === 'food-science'
                ? 'food_science'
                : clean === 'everyday-physics'
                  ? 'everyday_physics'
                  : clean;
  if (
    normalized === 'space' ||
    normalized === 'nature' ||
    normalized === 'human_body' ||
    normalized === 'history' ||
    normalized === 'science' ||
    normalized === 'records' ||
    normalized === 'statistics' ||
    normalized === 'psychology' ||
    normalized === 'tech_ai' ||
    normalized === 'economics' ||
    normalized === 'art_design' ||
    normalized === 'philosophy' ||
    normalized === 'food_science' ||
    normalized === 'geography' ||
    normalized === 'mythology' ||
    normalized === 'etymology' ||
    normalized === 'everyday_physics'
  ) {
    return normalized;
  }
  return null;
}

function appendAccuracySample(
  map: Record<CategoryId, CategoryAccuracyStat>,
  rawCategory: string | undefined,
  accuracyPct: number
): void {
  const key = normalizeCategoryKey(rawCategory);
  if (!key) return;
  const clamped = Math.max(0, Math.min(100, Math.round(accuracyPct)));
  const prevStat = map[key] ?? { attempts: 0, totalPct: 0 };
  map[key] = {
    attempts: prevStat.attempts + 1,
    totalPct: prevStat.totalPct + clamped,
  };
}

export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'tr';
  const lang = (navigator.language || 'tr').toLowerCase();
  return lang.startsWith('tr') ? 'tr' : 'en';
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createClientPlayerId(): string {
  return cryptoRandomUuid();
}

/**
 * Deterministically maps a player/device ID to a 3-digit tag (100-999)
 * so default explorer identities never collide on `#42`.
 */
export function deriveExplorerTagFromId(playerId: string): number {
  const clean = (playerId || '').trim();
  if (!clean) return 101;
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100 + ((hash >>> 0) % 900);
}

export const SYSTEM_NICKNAME_PAIRS: ReadonlyArray<{ tr: string; en: string }> = [
  { tr: 'Merak Kaşifi', en: 'Curiosity Explorer' },
  { tr: 'Merak Kâşifi', en: 'Curiosity Explorer' },
  { tr: 'Meraklı Kaşif', en: 'Curiosity Explorer' },
  { tr: 'Meraklı Kâşif', en: 'Curiosity Explorer' },
  { tr: 'Kozmik Tilki', en: 'Cosmic Fox' },
  { tr: 'Veri Kâşifi', en: 'Data Explorer' },
  { tr: 'Veri Kaşifi', en: 'Data Explorer' },
  { tr: 'Kuantum Baykuş', en: 'Quantum Owl' },
  { tr: 'Merak Avcısı', en: 'Wonder Hunter' },
  { tr: 'Yıldız Gezgini', en: 'Star Voyager' },
  { tr: 'Süpernova Zihin', en: 'Nova Mind' },
  { tr: 'Bilgi Kartalı', en: 'Fact Falcon' },
  { tr: 'Zaman Yolcusu', en: 'Time Traveler' },
  { tr: 'Kaşif', en: 'Explorer' },
  { tr: 'Kâşif', en: 'Explorer' },
];

export function localizeDisplayNickname(
  name: string | undefined | null,
  lang: Language
): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(.+?)(\s*#\d+)?$/);
  if (!match) return trimmed;
  const base = match[1].trim();
  const suffix = match[2] ? ` #${match[2].replace(/\D/g, '')}` : '';
  const pair = SYSTEM_NICKNAME_PAIRS.find(
    (p) =>
      p.tr.toLocaleLowerCase('tr-TR') === base.toLocaleLowerCase('tr-TR') ||
      p.en.toLowerCase() === base.toLowerCase()
  );
  if (!pair) return trimmed;
  return `${lang === 'en' ? pair.en : pair.tr}${suffix}`;
}

export function getDefaultNickname(lang: Language, tagNumber: number): string {
  return lang === 'tr'
    ? `Merak Kaşifi #${tagNumber}`
    : `Curiosity Explorer #${tagNumber}`;
}

export function isLegacyUntaggedOrTag42Nickname(name: string | undefined | null): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  return /^(Merak Kaşifi|Merak Kâşifi|Meraklı Kaşif|Meraklı Kâşif|Curiosity Explorer|Kaşif|Kâşif|Explorer)(\s*#42)?$/i.test(
    trimmed
  );
}

function getYesterdayDateString(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - 1);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

function writeCookie(name: string, value: string, days = 365): void {
  if (typeof document === 'undefined') return;
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(
    value
  )}; expires=${expires}; path=/; SameSite=Lax`;
}

/**
 * Deterministic initial state safe for SSR + React hydration (never reads navigator.language).
 */
export function getDefaultUserState(lang: Language = 'tr'): UserMemoryState {
  const safeLang: Language = lang === 'en' ? 'en' : 'tr';
  const ssrPlayerId = 'local-default-player';
  return {
    playerId: ssrPlayerId,
    nickname: getDefaultNickname(safeLang, deriveExplorerTagFromId(ssrPlayerId)),
    lang: safeLang,
    darkMode: false,
    themeCustomized: false,
    xp: 0,
    weeklyXp: 0,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    highestLeagueId: 'bronze',
    notificationsEnabled: false,
    seenIds: [],
    recentFiveIds: [],
    cardsSinceLastQuiz: 0,
    totalSwipes: 0,
    favoriteIds: [],
    categoryWeights: createEmptyWeights(),
    categoryAccuracy: createEmptyCategoryAccuracy(),
    streakDays: 0,
    lastVisitDate: '',
    lastActiveDate: '',
    badges: [],
    soundEnabled: false,
    cookieAccepted: false,
    isReturningUser: false,
    rewindsRemaining: 2,
    unlimitedRewindsUnlocked: false,
  };
}

function normalizeWeights(rawWeights?: Record<string, number>): CategoryWeightsMap {
  const base = createEmptyWeights();
  if (!rawWeights) return base;
  (Object.keys(base) as WeightCategoryId[]).forEach((k) => {
    const val = rawWeights[k];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      base[k] = val;
    }
  });
  if (typeof rawWeights.weird_records === 'number' && Number.isFinite(rawWeights.weird_records)) {
    base.records += rawWeights.weird_records;
  }
  return base;
}

export function normalizeCategoryAccuracy(
  rawAccuracy?: Partial<Record<string, Partial<CategoryAccuracyStat>>>
): Record<CategoryId, CategoryAccuracyStat> {
  const base = createEmptyCategoryAccuracy();
  if (!rawAccuracy || typeof rawAccuracy !== 'object') return base;

  Object.entries(rawAccuracy).forEach(([rawKey, val]) => {
    const key = normalizeCategoryKey(rawKey);
    if (!key || !val || typeof val !== 'object') return;
    const attempts =
      typeof val.attempts === 'number' && Number.isFinite(val.attempts) && val.attempts > 0
        ? Math.floor(val.attempts)
        : 0;
    const totalPct =
      typeof val.totalPct === 'number' && Number.isFinite(val.totalPct) && val.totalPct >= 0
        ? Math.round(val.totalPct)
        : 0;
    base[key] = {
      attempts: base[key].attempts + attempts,
      totalPct: base[key].totalPct + totalPct,
    };
  });

  return base;
}

function normalizeBadges(rawBadges?: string[]): string[] {
  if (!Array.isArray(rawBadges)) return [];
  const mapped = rawBadges.map((b) => (b === 'weird_records' ? 'records' : b));
  return Array.from(new Set(mapped));
}

export function loadUserMemory(): UserMemoryState {
  const fallback = getDefaultUserState();
  if (typeof window === 'undefined') return fallback;

  let parsed: Partial<UserMemoryState> | null = null;
  let hadPriorStorage = false;

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      parsed = JSON.parse(raw) as Partial<UserMemoryState>;
      hadPriorStorage = true;
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    try {
      const cookieRaw = readCookie(COOKIE_NAME);
      if (cookieRaw) {
        parsed = JSON.parse(cookieRaw) as Partial<UserMemoryState>;
        hadPriorStorage = true;
      }
    } catch {
      parsed = null;
    }
  }

  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();

  const resolvedXpForStreak = typeof parsed?.xp === 'number' && parsed.xp > 0 ? parsed.xp : 0;
  const parsedSeenCount = Array.isArray(parsed?.seenIds) ? parsed.seenIds.length : 0;
  const hasRealActivity = resolvedXpForStreak > 0 || parsedSeenCount > 0;
  // Legacy states never stored lastActiveDate: fall back to lastVisitDate only when real progress exists.
  const lastActiveDate =
    typeof parsed?.lastActiveDate === 'string'
      ? parsed.lastActiveDate
      : hasRealActivity && typeof parsed?.lastVisitDate === 'string'
        ? parsed.lastVisitDate
        : '';
  const storedStreak =
    typeof parsed?.streakDays === 'number' && Number.isFinite(parsed.streakDays)
      ? Math.max(0, Math.floor(parsed.streakDays))
      : 0;
  // Strict zero-start: streak only survives when the last real activity was today or yesterday.
  const streakDays =
    hasRealActivity && (lastActiveDate === today || lastActiveDate === yesterday)
      ? storedStreak
      : 0;

  const resolvedLang: Language =
    parsed?.lang === 'tr' || parsed?.lang === 'en' ? parsed.lang : detectBrowserLanguage();
  const resolvedXp = typeof parsed?.xp === 'number' ? parsed.xp : 0;
  const computedLeague = getLeagueInfo(resolvedXp, resolvedLang).id;
  const savedHighest = parsed?.highestLeagueId;
  const highestLeagueId: LeagueTierId =
    savedHighest && LEAGUE_ORDER[savedHighest] > LEAGUE_ORDER[computedLeague]
      ? savedHighest
      : computedLeague;

  let sharedDeviceId = '';
  try {
    sharedDeviceId = (window.localStorage.getItem('scrolly_device_id') || '').trim();
  } catch {
    // Ignore storage read errors
  }
  const parsedPlayerId =
    typeof parsed?.playerId === 'string' &&
    parsed.playerId.trim() &&
    parsed.playerId !== 'local-default-player'
      ? parsed.playerId.trim()
      : '';
  const resolvedPlayerId = sharedDeviceId || parsedPlayerId || createClientPlayerId();
  if (resolvedPlayerId && sharedDeviceId !== resolvedPlayerId) {
    try {
      window.localStorage.setItem('scrolly_device_id', resolvedPlayerId);
    } catch {
      // Ignore storage write errors
    }
  }
  const parsedNickname =
    typeof parsed?.nickname === 'string' ? parsed.nickname.trim().slice(0, 24) : '';
  const resolvedNickname =
    parsedNickname && !isLegacyUntaggedOrTag42Nickname(parsedNickname)
      ? localizeDisplayNickname(parsedNickname, resolvedLang)
      : getDefaultNickname(resolvedLang, deriveExplorerTagFromId(resolvedPlayerId));

  const appearance = isAppearanceMode(parsed?.appearance) ? parsed.appearance : undefined;
  const storedCustom = parsed?.themeCustomized === true;
  const storedDark = typeof parsed?.darkMode === 'boolean' ? parsed.darkMode : false;
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolvedDarkMode = resolveDocumentDark(
    { darkMode: storedDark, themeCustomized: storedCustom, appearance },
    prefersDark,
  );
  const hasCustomTheme = storedCustom || appearance !== undefined;

  const state: UserMemoryState = {
    playerId: resolvedPlayerId,
    nickname: resolvedNickname,
    lang: resolvedLang,
    darkMode: resolvedDarkMode,
    themeCustomized: hasCustomTheme,
    ...(appearance ? { appearance } : {}),
    xp: resolvedXp,
    weeklyXp: typeof parsed?.weeklyXp === 'number' ? parsed.weeklyXp : resolvedXp,
    dailyBestScore: typeof parsed?.dailyBestScore === 'number' ? parsed.dailyBestScore : 0,
    lastDailyQuizDate: typeof parsed?.lastDailyQuizDate === 'string' ? parsed.lastDailyQuizDate : '',
    highestLeagueId,
    notificationsEnabled: Boolean(parsed?.notificationsEnabled),
    seenIds: Array.isArray(parsed?.seenIds) ? parsed.seenIds : [],
    recentFiveIds: Array.isArray(parsed?.recentFiveIds) ? parsed.recentFiveIds.slice(-5) : [],
    cardsSinceLastQuiz: typeof parsed?.cardsSinceLastQuiz === 'number' ? parsed.cardsSinceLastQuiz : 0,
    totalSwipes: typeof parsed?.totalSwipes === 'number' ? parsed.totalSwipes : 0,
    favoriteIds: Array.isArray(parsed?.favoriteIds) ? parsed.favoriteIds : [],
    categoryWeights: normalizeWeights(parsed?.categoryWeights as Record<string, number> | undefined),
    categoryAccuracy: normalizeCategoryAccuracy(
      parsed?.categoryAccuracy as Partial<Record<string, Partial<CategoryAccuracyStat>>> | undefined
    ),
    streakDays,
    lastVisitDate: today,
    lastActiveDate,
    badges: normalizeBadges(parsed?.badges),
    soundEnabled: typeof parsed?.soundEnabled === 'boolean' ? parsed.soundEnabled : false,
    cookieAccepted: Boolean(parsed?.cookieAccepted),
    isReturningUser:
      hadPriorStorage && ((parsed?.seenIds?.length ?? 0) > 0 || Boolean(parsed?.isReturningUser)),
    rewindsRemaining:
      typeof parsed?.rewindsRemaining === 'number' ? parsed.rewindsRemaining : 2,
    unlimitedRewindsUnlocked: Boolean(parsed?.unlimitedRewindsUnlocked),
  };

  lastSyncedThemeDark = resolvedDarkMode;
  saveUserMemory(state);
  return state;
}

export function saveUserMemory(state: UserMemoryState): void {
  if (typeof window === 'undefined') return;
  const hasChangedDarkMode =
    lastSyncedThemeDark !== null && state.darkMode !== lastSyncedThemeDark;
  const persistedState: UserMemoryState =
    state.themeCustomized === true || hasChangedDarkMode
      ? { ...state, themeCustomized: true }
      : state;
  lastSyncedThemeDark = persistedState.darkMode;

  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(persistedState));
  } catch {
    // Ignore storage quota errors
  }

  const cookieSummary = {
    lang: persistedState.lang,
    darkMode: persistedState.darkMode,
    themeCustomized: persistedState.themeCustomized === true,
    ...(persistedState.appearance ? { appearance: persistedState.appearance } : {}),
    xp: persistedState.xp,
    seenIds: persistedState.seenIds.slice(-40),
    categoryWeights: persistedState.categoryWeights,
    streakDays: persistedState.streakDays,
    lastVisitDate: persistedState.lastVisitDate,
    badges: persistedState.badges,
    cookieAccepted: persistedState.cookieAccepted,
    isReturningUser: persistedState.seenIds.length > 0 || persistedState.isReturningUser,
  };

  try {
    writeCookie(COOKIE_NAME, JSON.stringify(cookieSummary), 365);
  } catch {
    // Ignore cookie errors
  }

  try {
    window.dispatchEvent(
      new CustomEvent<UserMemoryUpdatedDetail>(USER_MEMORY_UPDATED_EVENT, {
        detail: {
          xp: persistedState.xp,
          weeklyXp: persistedState.weeklyXp,
          streakDays: persistedState.streakDays,
          nickname: persistedState.nickname,
        },
      })
    );
  } catch {
    // Ignore CustomEvent failures in legacy webviews
  }
}

export const USER_MEMORY_UPDATED_EVENT = 'scrolly-memory-updated';
export const XP_GAINED_EVENT = 'scrolly-xp-gained';

export interface UserMemoryUpdatedDetail {
  xp: number;
  weeklyXp: number;
  streakDays: number;
  nickname: string;
}

export interface XpGainedDetail {
  amount: number;
  totalXp: number;
  streakDays: number;
  source: string;
}

/** Broadcasts a real XP gain so HUD counters / toasts can react instantly without a refresh. */
function emitXpGained(state: UserMemoryState, amount: number, source: string): void {
  if (typeof window === 'undefined' || amount <= 0) return;
  try {
    window.dispatchEvent(
      new CustomEvent<XpGainedDetail>(XP_GAINED_EVENT, {
        detail: { amount, totalXp: state.xp, streakDays: state.streakDays, source },
      })
    );
  } catch {
    // Ignore CustomEvent failures in legacy webviews
  }
}

/**
 * Marks today as a real active day. A clean guest moves from `0` to `1` on the very first
 * XP / discovery action; consecutive days increment, broken streaks restart at `1`.
 */
export function applyActivityStreak(state: UserMemoryState): UserMemoryState {
  const today = getTodayDateString();
  if (state.lastActiveDate === today && state.streakDays >= 1) {
    return state;
  }
  const yesterday = getYesterdayDateString();
  const nextStreak =
    state.lastActiveDate === today
      ? Math.max(1, state.streakDays)
      : state.lastActiveDate === yesterday && state.streakDays >= 1
        ? state.streakDays + 1
        : 1;
  return { ...state, streakDays: nextStreak, lastActiveDate: today };
}

export function addUserXp(
  state: UserMemoryState,
  amount: number,
  source = 'generic'
): UserMemoryState {
  const base = amount > 0 ? applyActivityStreak(state) : state;
  const nextXp = Math.max(0, base.xp + amount);
  const currentTier = getLeagueInfo(nextXp, base.lang).id;
  const nextState: UserMemoryState = {
    ...base,
    xp: nextXp,
    weeklyXp: Math.max(0, base.weeklyXp + amount),
    highestLeagueId:
      LEAGUE_ORDER[currentTier] > LEAGUE_ORDER[base.highestLeagueId]
        ? currentTier
        : base.highestLeagueId,
  };
  saveUserMemory(nextState);
  emitXpGained(nextState, amount, source);
  return nextState;
}

export function recordCategoryGuessAccuracy(
  state: UserMemoryState,
  category: CategoryId,
  accuracyPct: number,
  xpAmount: number
): UserMemoryState {
  const nextAccuracy = normalizeCategoryAccuracy(state.categoryAccuracy);
  appendAccuracySample(nextAccuracy, category, accuracyPct);

  // Any locked guess is a real engagement action, even when it earns 0 XP.
  const base = applyActivityStreak(state);
  const nextState: UserMemoryState = {
    ...base,
    xp: Math.max(0, base.xp + xpAmount),
    weeklyXp: Math.max(0, base.weeklyXp + xpAmount),
    categoryAccuracy: nextAccuracy,
  };
  saveUserMemory(nextState);
  emitXpGained(nextState, xpAmount, 'guess');
  return nextState;
}

export function recordCardRead(
  state: UserMemoryState,
  factId: string,
  category: WeightCategoryId
): UserMemoryState {
  const isNew = !state.seenIds.includes(factId);
  const seenIds = isNew ? [...state.seenIds, factId] : state.seenIds;
  const recentFiveIds = [...state.recentFiveIds.filter((id) => id !== factId), factId].slice(-5);

  const nextWeights = {
    ...state.categoryWeights,
    [category]: (state.categoryWeights[category] ?? 0) + 1,
  };

  const xpGain = isNew ? 15 : 5;
  const base = applyActivityStreak(state);
  const nextXp = base.xp + xpGain;
  const currentTier = getLeagueInfo(nextXp, base.lang).id;
  const highestLeagueId =
    LEAGUE_ORDER[currentTier] > LEAGUE_ORDER[base.highestLeagueId]
      ? currentTier
      : base.highestLeagueId;

  const nextState: UserMemoryState = {
    ...base,
    xp: nextXp,
    weeklyXp: base.weeklyXp + xpGain,
    highestLeagueId,
    seenIds,
    recentFiveIds,
    cardsSinceLastQuiz: base.cardsSinceLastQuiz + 1,
    totalSwipes: base.totalSwipes + 1,
    categoryWeights: nextWeights,
    isReturningUser: seenIds.length > 0,
  };

  saveUserMemory(nextState);
  incrementTotalCardsViewed();
  emitXpGained(nextState, xpGain, 'card_read');
  return nextState;
}

export function markFactIdSeen(
  state: UserMemoryState,
  factId: string
): UserMemoryState {
  if (state.seenIds.includes(factId)) {
    return state;
  }
  const seenIds = [...state.seenIds, factId];
  const recentFiveIds = [...state.recentFiveIds.filter((id) => id !== factId), factId].slice(-5);
  const nextState: UserMemoryState = {
    ...applyActivityStreak(state),
    seenIds,
    recentFiveIds,
    isReturningUser: true,
  };
  saveUserMemory(nextState);
  return nextState;
}

export function boostCategoryWeight(
  state: UserMemoryState,
  category: WeightCategoryId,
  amount = 1
): UserMemoryState {
  const nextState: UserMemoryState = {
    ...state,
    categoryWeights: {
      ...state.categoryWeights,
      [category]: (state.categoryWeights[category] ?? 0) + amount,
    },
  };
  saveUserMemory(nextState);
  return nextState;
}

export function toggleFavoriteFact(
  state: UserMemoryState,
  factId: string,
  category: CategoryId,
  forceAdd = false
): UserMemoryState {
  const exists = state.favoriteIds.includes(factId);
  if (forceAdd && exists) {
    return state;
  }

  const favoriteIds = exists
    ? state.favoriteIds.filter((id) => id !== factId)
    : [...state.favoriteIds, factId];

  const weightDelta = exists ? 0 : 2;
  const xpDelta = exists ? 0 : 10;
  const base = exists ? state : applyActivityStreak(state);
  const nextState: UserMemoryState = {
    ...base,
    xp: base.xp + xpDelta,
    weeklyXp: base.weeklyXp + xpDelta,
    favoriteIds,
    categoryWeights: {
      ...base.categoryWeights,
      [category]: (base.categoryWeights[category] ?? 0) + weightDelta,
    },
  };

  saveUserMemory(nextState);
  emitXpGained(nextState, xpDelta, 'save');
  return nextState;
}

export function consumeRewind(state: UserMemoryState): UserMemoryState {
  if (state.unlimitedRewindsUnlocked) return state;
  const nextState: UserMemoryState = {
    ...state,
    rewindsRemaining: Math.max(0, state.rewindsRemaining - 1),
  };
  saveUserMemory(nextState);
  return nextState;
}

export function unlockUnlimitedRewinds(state: UserMemoryState): UserMemoryState {
  const nextState: UserMemoryState = {
    ...state,
    unlimitedRewindsUnlocked: true,
    rewindsRemaining: 99,
  };
  saveUserMemory(nextState);
  return nextState;
}

export function getTopCategory(weights: Record<CategoryId, number>): CategoryId | null {
  let topCat: CategoryId | null = null;
  let maxScore = 0;

  (Object.keys(weights) as Array<keyof typeof weights>).forEach((cat) => {
    if (cat === 'vocabulary' as string) return;
    if ((weights[cat] ?? 0) > maxScore) {
      maxScore = weights[cat];
      topCat = cat;
    }
  });

  return maxScore > 0 ? topCat : null;
}

export function updateUserNickname(state: UserMemoryState, nickname: string): UserMemoryState {
  const clean =
    nickname.trim().slice(0, 24) ||
    getDefaultNickname(state.lang, deriveExplorerTagFromId(state.playerId));
  const nextState: UserMemoryState = {
    ...state,
    nickname: clean,
  };
  saveUserMemory(nextState);
  return nextState;
}

export function toggleUserNotifications(state: UserMemoryState): UserMemoryState {
  const nextState: UserMemoryState = {
    ...state,
    notificationsEnabled: !state.notificationsEnabled,
  };
  saveUserMemory(nextState);
  return nextState;
}

export function completeMemoryQuiz(
  state: UserMemoryState,
  earnedBadgeId: string,
  earnedXp = 0,
  quizMode: 'memory' | 'daily' | 'weekly' | 'duel' = 'memory',
  results?: boolean[],
  sourceCategories?: string[],
  scoreForDailyBest?: number
): UserMemoryState {
  const normalizedBadge = earnedBadgeId === 'weird_records' ? 'records' : earnedBadgeId;
  const badges = state.badges.includes(normalizedBadge)
    ? state.badges
    : [...state.badges, normalizedBadge];

  const nextAccuracy = normalizeCategoryAccuracy(state.categoryAccuracy);
  if (Array.isArray(results) && Array.isArray(sourceCategories)) {
    results.forEach((isCorrect, idx) => {
      appendAccuracySample(nextAccuracy, sourceCategories[idx], isCorrect ? 100 : 0);
    });
  }

  const base = applyActivityStreak(state);
  const nextXp = base.xp + earnedXp;
  const nextWeeklyXp = base.weeklyXp + earnedXp;
  const currentTier = getLeagueInfo(nextXp, base.lang).id;
  const highestLeagueId =
    LEAGUE_ORDER[currentTier] > LEAGUE_ORDER[base.highestLeagueId]
      ? currentTier
      : base.highestLeagueId;

  const today = getTodayDateString();
  const recordedDailyBest =
    typeof scoreForDailyBest === 'number' ? Math.max(earnedXp, scoreForDailyBest) : earnedXp;
  const nextState: UserMemoryState = {
    ...base,
    xp: nextXp,
    weeklyXp: nextWeeklyXp,
    highestLeagueId,
    dailyBestScore:
      quizMode === 'daily'
        ? base.lastDailyQuizDate === today
          ? Math.max(base.dailyBestScore, recordedDailyBest)
          : recordedDailyBest
        : base.dailyBestScore,
    lastDailyQuizDate: quizMode === 'daily' ? today : base.lastDailyQuizDate,
    cardsSinceLastQuiz: 0,
    badges,
    categoryAccuracy: nextAccuracy,
  };
  saveUserMemory(nextState);
  emitXpGained(nextState, earnedXp, `quiz_${quizMode}`);
  return nextState;
}

export function resetUserMemory(): UserMemoryState {
  const detectedLang = detectBrowserLanguage();
  const fresh = getDefaultUserState(detectedLang);
  fresh.playerId = createClientPlayerId();
  fresh.nickname = getDefaultNickname(detectedLang, deriveExplorerTagFromId(fresh.playerId));
  fresh.lastVisitDate = getTodayDateString();
  fresh.cookieAccepted = true;
  fresh.isReturningUser = false;
  fresh.seenIds = [];
  fresh.favoriteIds = [];
  fresh.xp = 0;
  fresh.weeklyXp = 0;
  fresh.dailyBestScore = 0;
  fresh.lastDailyQuizDate = '';
  fresh.streakDays = 0;
  fresh.lastActiveDate = '';
  fresh.badges = [];
  lastSyncedThemeDark = fresh.darkMode;
  saveUserMemory(fresh);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(TOTAL_CARDS_VIEWED_STORAGE_KEY);
      // Drop the compact summary cookie so XP/streak chips cannot revive stale progress.
      document.cookie = `${COOKIE_NAME}=; Max-Age=0; path=/; SameSite=Lax`;
    } catch {
      // Ignore storage removal errors in restricted environments
    }
  }
  return fresh;
}

export interface RemoteProfileMergeInput {
  username?: string;
  xp?: number;
  weeklyXp?: number;
  dailyBestScore?: number;
  lastDailyQuizDate?: string;
  streak?: number;
  lastVisitDate?: string;
  lastActiveDate?: string;
  seenIds?: string[];
  favoriteIds?: string[];
  categoryWeights?: Record<string, number>;
  categoryAccuracy?: Record<string, { attempts: number; totalPct: number }>;
  badges?: string[];
}

export function isGenericDefaultNickname(name: string | undefined | null): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  if (/^(Merak Kaşifi|Merak Kâşifi|Meraklı Kaşif|Meraklı Kâşif|Curiosity Explorer)(\s*#\d+)?$/i.test(trimmed)) {
    return true;
  }
  if (/^(Kaşif|Kâşif|Explorer)(\s*#\d+)?$/i.test(trimmed)) {
    return true;
  }
  const match = trimmed.match(/^(.+?)(\s*#\d+)?$/);
  if (!match) return false;
  const base = match[1].trim();
  return SYSTEM_NICKNAME_PAIRS.some(
    (p) =>
      p.tr.toLocaleLowerCase('tr-TR') === base.toLocaleLowerCase('tr-TR') ||
      p.en.toLowerCase() === base.toLowerCase()
  );
}

export function mergeRemoteProfileIntoMemory(
  local: UserMemoryState,
  remote: RemoteProfileMergeInput | null
): UserMemoryState {
  if (!remote) return local;

  const mergedXp = Math.max(local.xp, typeof remote.xp === 'number' ? remote.xp : 0);
  const mergedWeeklyXp = Math.max(
    local.weeklyXp,
    typeof remote.weeklyXp === 'number' ? remote.weeklyXp : 0
  );
  const mergedDailyBest = Math.max(
    local.dailyBestScore,
    typeof remote.dailyBestScore === 'number' ? remote.dailyBestScore : 0
  );
  const remoteStreak =
    typeof remote.streak === 'number' && Number.isFinite(remote.streak)
      ? Math.max(0, Math.floor(remote.streak))
      : 0;
  const mergedStreak = Math.max(local.streakDays, remoteStreak);

  const remoteWeights = normalizeWeights(remote.categoryWeights);
  const mergedWeights = createEmptyWeights();
  (Object.keys(mergedWeights) as WeightCategoryId[]).forEach((k) => {
    mergedWeights[k] = Math.max(local.categoryWeights[k] ?? 0, remoteWeights[k] ?? 0);
  });

  const localAccuracy = normalizeCategoryAccuracy(local.categoryAccuracy);
  const remoteAccuracy = normalizeCategoryAccuracy(remote.categoryAccuracy);
  const mergedAccuracy = createEmptyCategoryAccuracy();
  (Object.keys(mergedAccuracy) as CategoryId[]).forEach((k) => {
    mergedAccuracy[k] =
      remoteAccuracy[k].attempts > localAccuracy[k].attempts
        ? remoteAccuracy[k]
        : localAccuracy[k];
  });

  const remoteNick = typeof remote.username === 'string' ? remote.username.trim().slice(0, 24) : '';
  const localNormalized = isLegacyUntaggedOrTag42Nickname(local.nickname)
    ? getDefaultNickname(local.lang, deriveExplorerTagFromId(local.playerId))
    : local.nickname;
  const nickname =
    remoteNick &&
    !isLegacyUntaggedOrTag42Nickname(remoteNick) &&
    (!isGenericDefaultNickname(remoteNick) || isGenericDefaultNickname(localNormalized))
      ? remoteNick
      : localNormalized;

  const currentTier = getLeagueInfo(mergedXp, local.lang).id;
  const highestLeagueId =
    LEAGUE_ORDER[currentTier] > LEAGUE_ORDER[local.highestLeagueId]
      ? currentTier
      : local.highestLeagueId;

  const seenIds = Array.from(
    new Set([...(Array.isArray(remote.seenIds) ? remote.seenIds : []), ...local.seenIds])
  );
  const favoriteIds = Array.from(
    new Set([...(Array.isArray(remote.favoriteIds) ? remote.favoriteIds : []), ...local.favoriteIds])
  );
  const badges = normalizeBadges([
    ...(Array.isArray(remote.badges) ? remote.badges : []),
    ...local.badges,
  ]);

  const nextState: UserMemoryState = {
    ...local,
    nickname,
    xp: mergedXp,
    weeklyXp: mergedWeeklyXp,
    dailyBestScore: mergedDailyBest,
    lastDailyQuizDate: remote.lastDailyQuizDate || local.lastDailyQuizDate,
    highestLeagueId,
    seenIds,
    favoriteIds,
    categoryWeights: mergedWeights,
    categoryAccuracy: mergedAccuracy,
    streakDays: mergedStreak,
    lastVisitDate: local.lastVisitDate || remote.lastVisitDate || getTodayDateString(),
    lastActiveDate:
      mergedStreak > 0
        ? local.lastActiveDate || remote.lastActiveDate || remote.lastVisitDate || getTodayDateString()
        : '',
    badges,
    isReturningUser: local.isReturningUser || seenIds.length > 0,
  };

  saveUserMemory(nextState);
  return nextState;
}
