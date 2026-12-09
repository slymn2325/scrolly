import { isDummyActorId } from '@/lib/duelStore';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import type { CategoryId } from '@/types/fact';
import type { SavedVocabularyEntry, VocabPartOfSpeech } from '@/types/vocabulary';
import type { DbLeaderboardRow } from '@/lib/progress/types';

const VALID_CATEGORY_IDS = new Set<CategoryId>([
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
]);

const VALID_SAVED_POS = new Set<VocabPartOfSpeech>(['isim', 'sıfat', 'fiil', 'zarf', 'edat']);

declare global {
  var __scrollyRecentSubmissions: Map<string, number> | undefined;
}

export function isValidDeviceId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 4 || trimmed.length > 128) return false;
  return !isDummyActorId(trimmed);
}

export function isDuplicateRecentSubmission(dedupeKey: string, windowMs = 8_000): boolean {
  if (!globalThis.__scrollyRecentSubmissions) {
    globalThis.__scrollyRecentSubmissions = new Map<string, number>();
  }
  const map = globalThis.__scrollyRecentSubmissions;
  const now = Date.now();
  const prev = map.get(dedupeKey);
  if (typeof prev === 'number' && now - prev < windowMs) {
    return true;
  }
  if (map.size > 1000) {
    for (const [k, ts] of map.entries()) {
      if (now - ts >= windowMs) {
        map.delete(k);
      }
    }
  }
  map.set(dedupeKey, now);
  return false;
}

export function sanitizeStringArray(arr: unknown, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, 140);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= maxLen) break;
      }
    }
  }
  return out;
}

export function sanitizeVocabNotebook(raw: unknown, maxLen = 250): SavedVocabularyEntry[] {
  if (!Array.isArray(raw)) return [];
  const byWord = new Map<string, SavedVocabularyEntry>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SavedVocabularyEntry>;
    const word = typeof obj.word === 'string' ? obj.word.trim().slice(0, 80) : '';
    if (!word) continue;
    const wordKey = word.toLowerCase();
    const pos =
      typeof obj.partOfSpeech === 'string' && VALID_SAVED_POS.has(obj.partOfSpeech as VocabPartOfSpeech)
        ? (obj.partOfSpeech as VocabPartOfSpeech)
        : 'isim';
    const savedAtRaw = typeof obj.savedAt === 'string' ? obj.savedAt.trim() : '';
    const savedAt =
      savedAtRaw && !Number.isNaN(Date.parse(savedAtRaw))
        ? new Date(savedAtRaw).toISOString()
        : new Date().toISOString();

    const candidate: SavedVocabularyEntry = {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 120) : `vocab-${wordKey}`,
      word,
      phonetic: typeof obj.phonetic === 'string' ? obj.phonetic.trim().slice(0, 80) : '',
      partOfSpeech: pos,
      meaningTr: typeof obj.meaningTr === 'string' ? obj.meaningTr.trim().slice(0, 240) : '',
      exampleEn: typeof obj.exampleEn === 'string' ? obj.exampleEn.trim().slice(0, 400) : '',
      exampleTr: typeof obj.exampleTr === 'string' ? obj.exampleTr.trim().slice(0, 400) : '',
      savedAt,
    };

    const existing = byWord.get(wordKey);
    if (!existing) {
      byWord.set(wordKey, candidate);
    } else {
      const existingTs = Date.parse(existing.savedAt) || 0;
      const incomingTs = Date.parse(candidate.savedAt) || 0;
      if (incomingTs >= existingTs) {
        byWord.set(wordKey, {
          ...existing,
          ...candidate,
          meaningTr: candidate.meaningTr || existing.meaningTr,
          exampleEn: candidate.exampleEn || existing.exampleEn,
          exampleTr: candidate.exampleTr || existing.exampleTr,
          phonetic: candidate.phonetic || existing.phonetic,
        });
      }
    }
    if (byWord.size >= maxLen) break;
  }

  return Array.from(byWord.values()).sort(
    (a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0)
  );
}

export function sanitizeNonNegInt(value: unknown, fallback = 0, max = 5_000_000): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, Math.floor(num));
}

export function sanitizeUsername(raw: unknown): string {
  return sanitizeDisplayText(raw, 28, 'Merak Kâşifi');
}

export function sanitizeHandle(raw: unknown): string {
  const clean = String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 28);
  return clean ? `@${clean.toLowerCase()}` : '';
}

export function sanitizeOptionalLang(raw: unknown): EnabledLanguageCode | null {
  return normalizeEnabledLanguage(typeof raw === 'string' ? raw : null);
}

export function sanitizeLearningLangs(
  raw: unknown,
  activeTargetLang?: EnabledLanguageCode | null
): EnabledLanguageCode[] {
  const out: EnabledLanguageCode[] = [];
  const seen = new Set<EnabledLanguageCode>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const clean = sanitizeOptionalLang(item);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  if (activeTargetLang && !seen.has(activeTargetLang)) {
    out.unshift(activeTargetLang);
  }
  return out.length > 0 ? out.slice(0, 12) : ['en'];
}

function sanitizeCategoryKey(rawKey: string): CategoryId | 'vocabulary' | null {
  const clean = rawKey.trim().toLowerCase();
  if (clean === 'weird_records' || clean === 'weird-records') return 'records';
  if (clean === 'human-body') return 'human_body';
  if (clean === 'tech-ai') return 'tech_ai';
  if (clean === 'art-design') return 'art_design';
  if (clean === 'food-science') return 'food_science';
  if (clean === 'everyday-physics') return 'everyday_physics';
  if (clean === 'istatistik') return 'statistics';
  if (clean === 'vocabulary') return 'vocabulary';
  return VALID_CATEGORY_IDS.has(clean as CategoryId) ? (clean as CategoryId) : null;
}

export function sanitizeCategoryWeights(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cat = sanitizeCategoryKey(k);
    const num = Number(v);
    if (cat && Number.isFinite(num) && num >= 0) {
      if (num > 0) {
        out[cat] = Math.min(1000, Math.max(0.1, Number(num.toFixed(2))));
      }
    }
  }
  return out;
}

export function sanitizeCategoryAccuracy(
  raw: unknown
): Record<string, { attempts: number; totalPct: number }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, { attempts: number; totalPct: number }> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cat = sanitizeCategoryKey(k);
    if (!cat || cat === 'vocabulary' || !v || typeof v !== 'object') continue;
    const obj = v as { attempts?: unknown; totalPct?: unknown };
    out[cat] = {
      attempts: sanitizeNonNegInt(obj.attempts, 0, 50_000),
      totalPct: sanitizeNonNegInt(obj.totalPct, 0, 5_000_000),
    };
  }
  return out;
}

export function sanitizeDateStr(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

export function isDateNearUtc(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(Date.now() - parsed) <= 42 * 60 * 60 * 1000;
}

export function getDailyLookupDates(clientDate?: string): string[] {
  const now = new Date();
  const utcToday = now.toISOString().slice(0, 10);
  const dates = new Set<string>([utcToday]);
  if (now.getUTCHours() >= 14) {
    dates.add(new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  const cleanClient = sanitizeDateStr(clientDate);
  if (cleanClient && isDateNearUtc(cleanClient)) {
    dates.add(cleanClient);
  }
  return Array.from(dates);
}

export function deduplicateLeaderboardRows(rows: DbLeaderboardRow[]): DbLeaderboardRow[] {
  const byActor = new Map<string, DbLeaderboardRow>();

  for (const row of rows) {
    const cleanUserId = typeof row.userId === 'string' && row.userId.trim() ? row.userId.trim() : '';
    const cleanDeviceId = typeof row.deviceId === 'string' && row.deviceId.trim() ? row.deviceId.trim() : '';
    const key = cleanUserId ? `u:${cleanUserId}` : cleanDeviceId ? `d:${cleanDeviceId}` : '';
    if (!key) continue;

    const existing = byActor.get(key);
    if (!existing) {
      byActor.set(key, { ...row });
      continue;
    }

    const bestScore = Math.max(existing.score, row.score);
    const bestXp = Math.max(existing.xp, row.xp);
    const bestWeeklyXp = Math.max(existing.weeklyXp, row.weeklyXp);
    const bestStreak = Math.max(existing.streak, row.streak);
    const existingTs = Date.parse(existing.updatedAt) || 0;
    const incomingTs = Date.parse(row.updatedAt) || 0;
    const preferIncoming =
      row.score > existing.score ||
      (row.score === existing.score && row.xp > existing.xp) ||
      (row.score === existing.score && row.xp === existing.xp && incomingTs > existingTs);

    byActor.set(key, {
      deviceId: preferIncoming ? row.deviceId : existing.deviceId,
      userId: cleanUserId || existing.userId || null,
      username:
        preferIncoming && row.username
          ? row.username
          : existing.username || row.username || 'Merak Kâşifi',
      handle: (preferIncoming ? row.handle : existing.handle) || existing.handle || row.handle || '',
      score: bestScore,
      xp: bestXp,
      weeklyXp: bestWeeklyXp,
      streak: bestStreak,
      updatedAt: incomingTs > existingTs ? row.updatedAt : existing.updatedAt,
    });
  }

  return Array.from(byActor.values());
}
