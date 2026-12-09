import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  buildStaticServerEntries,
  loadSeedFactsFromDisk,
  type ServerFactsFetchResult,
  type ServerVocabularyFetchResult,
} from '@/lib/db/seedFacts';
import type {
  ContentRepository,
  DatabaseStatusReport,
  FactGuessBucket,
  GifQuotaReport,
  IncrementGuessBucketInput,
  VocabularyFilterOptions,
} from '@/lib/repositories/types';
import type { VocabularyCard } from '@/types/vocabulary';

interface MemoryBucketMap {
  counts: Map<number, number>;
  mins?: Map<number, number>;
  maxs?: Map<number, number>;
  min?: number;
  max?: number;
  bucketCount?: number;
}

const MAX_MEMORY_HISTOGRAM_SLUGS = 1000;

declare global {
  var __scrollyMemoryGuessHistogram: Map<string, MemoryBucketMap> | undefined;
}

const GIF_HOURLY_LIMIT_DISPLAY = 90;
const GIF_API_HARD_LIMIT_DISPLAY = 100;
const CARD_GENERATION_INTERVAL_HOURS = 12;

function readLocalMemoryGifQuota(): GifQuotaReport {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const g = globalThis as typeof globalThis & { __scrollyGifQuotaTimestamps?: number[] };
  const raw = Array.isArray(g.__scrollyGifQuotaTimestamps) ? g.__scrollyGifQuotaTimestamps : [];
  const active = raw.filter((ts) => now - ts < windowMs).sort((a, b) => a - b);
  const used = active.length;
  const resetAt = active.length > 0 ? new Date(active[0] + windowMs).toISOString() : null;
  return {
    usedLastHour: used,
    hourlyLimit: GIF_HOURLY_LIMIT_DISPLAY,
    apiHardLimit: GIF_API_HARD_LIMIT_DISPLAY,
    remaining: Math.max(0, GIF_HOURLY_LIMIT_DISPLAY - used),
    resetAt,
    source: 'memory',
  };
}

export function createContentMemoryRepository(options?: {
  isolated?: boolean;
}): ContentRepository {
  const getHistogramStore = (): Map<string, MemoryBucketMap> => {
    if (options?.isolated) {
      return isolatedHistogram;
    }
    if (!globalThis.__scrollyMemoryGuessHistogram) {
      globalThis.__scrollyMemoryGuessHistogram = new Map<string, MemoryBucketMap>();
    }
    return globalThis.__scrollyMemoryGuessHistogram;
  };

  const isolatedHistogram = new Map<string, MemoryBucketMap>();
  const uiTranslations = new Map<string, Record<string, string>>();
  const factTranslations = new Map<string, Record<string, Record<string, unknown>>>();
  const factGifUrls = new Map<string, string>();
  const vocabGifUrls = new Map<string, string>();

  const repo: ContentRepository = {
    mode: 'memory',

    isPersistent(): boolean {
      return false;
    },

    async fetchFacts(): Promise<ServerFactsFetchResult> {
      const seedFacts = loadSeedFactsFromDisk();
      return {
        source: 'local',
        entries: buildStaticServerEntries(seedFacts),
      };
    },

    async fetchVocabulary(): Promise<ServerVocabularyFetchResult> {
      return {
        source: 'local',
        vocabulary: getVocabularyFacts(),
      };
    },

    async getVocabularyFiltered(
      filterOptions: VocabularyFilterOptions = {}
    ): Promise<{ source: 'postgres' | 'static'; cards: VocabularyCard[] }> {
      const targetLang = filterOptions.targetLang?.trim().toLowerCase() || '';
      const nativeLang = filterOptions.nativeLang?.trim().toLowerCase() || '';
      const cefrLevel = filterOptions.cefrLevel?.trim().toUpperCase() || '';
      const examTag = filterOptions.examTag?.trim().toUpperCase() || '';
      const limit = Math.min(500, Math.max(1, Math.floor(filterOptions.limit ?? 200)));

      const fallback = getVocabularyFacts().filter((card) => {
        const cardTarget = (card.targetLang || 'en').toLowerCase();
        const cardNative = (card.nativeLang || 'tr').toLowerCase();
        if (targetLang && cardTarget !== targetLang) return false;
        if (nativeLang && cardNative !== nativeLang) return false;
        if (cefrLevel && (card.cefrLevel || '').toUpperCase() !== cefrLevel) return false;
        if (examTag && !(card.examTags || []).some((t) => t.toUpperCase() === examTag)) return false;
        return true;
      });

      return { source: 'static', cards: fallback.slice(0, limit) };
    },

    async getUiTranslations(lang: string): Promise<Record<string, string> | null> {
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanLang) return null;
      return uiTranslations.get(cleanLang) ?? null;
    },

    async upsertUiTranslations(lang: string, strings: Record<string, string>): Promise<boolean> {
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanLang) return false;
      uiTranslations.set(cleanLang, { ...strings });
      return true;
    },

    async getFactTranslations(
      slug: string
    ): Promise<Record<string, Record<string, unknown>> | null> {
      const cleanSlug = slug.trim().slice(0, 200);
      if (!cleanSlug) return null;
      return factTranslations.get(cleanSlug) ?? null;
    },

    async upsertFactTranslations(
      slug: string,
      lang: string,
      payload: Record<string, unknown>
    ): Promise<boolean> {
      const cleanSlug = slug.trim().slice(0, 200);
      const cleanLang = lang.trim().toLowerCase().slice(0, 16);
      if (!cleanSlug || !cleanLang) return false;
      const existing = factTranslations.get(cleanSlug) ?? {};
      existing[cleanLang] = { ...payload };
      factTranslations.set(cleanSlug, existing);
      return true;
    },

    async getFactGuessHistogram(
      slug: string
    ): Promise<{ buckets: FactGuessBucket[]; source: 'memory' }> {
      const cleanSlug = slug.trim().slice(0, 200);
      if (!cleanSlug) return { buckets: [], source: 'memory' };
      const store = getHistogramStore();
      const entry = store.get(cleanSlug);
      if (!entry) return { buckets: [], source: 'memory' };
      const buckets: FactGuessBucket[] = [];
      for (const [idx, count] of entry.counts.entries()) {
        buckets.push({
          factSlug: cleanSlug,
          bucketIndex: idx,
          bucketMin: entry.mins?.get(idx) ?? entry.min ?? 0,
          bucketMax: entry.maxs?.get(idx) ?? entry.max ?? 0,
          count,
        });
      }
      buckets.sort((a, b) => a.bucketIndex - b.bucketIndex);
      return { buckets, source: 'memory' };
    },

    async incrementFactGuessBucket(
      input: IncrementGuessBucketInput
    ): Promise<{ buckets: FactGuessBucket[]; source: 'memory' }> {
      const cleanSlug = input.factSlug.trim().slice(0, 200);
      if (!cleanSlug) return { buckets: [], source: 'memory' };
      const store = getHistogramStore();
      let entry = store.get(cleanSlug);
      if (entry) {
        // Refresh LRU recency
        store.delete(cleanSlug);
        store.set(cleanSlug, entry);
      } else {
        if (store.size >= MAX_MEMORY_HISTOGRAM_SLUGS) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) {
            store.delete(oldestKey);
          }
        }
        entry = { counts: new Map(), mins: new Map(), maxs: new Map() };
        store.set(cleanSlug, entry);
      }
      if (!entry.mins) entry.mins = new Map();
      if (!entry.maxs) entry.maxs = new Map();
      const idx = Math.max(0, Math.min(200, Math.floor(input.bucketIndex)));
      entry.counts.set(idx, (entry.counts.get(idx) ?? 0) + 1);
      entry.mins.set(idx, input.bucketMin);
      entry.maxs.set(idx, input.bucketMax);
      const res = await repo.getFactGuessHistogram(cleanSlug);
      return { buckets: res.buckets, source: 'memory' };
    },

    async readFactsHistogramColumn(): Promise<Map<number, number>> {
      return new Map();
    },

    async syncFactsHistogramColumn(): Promise<void> {
      // No-op in memory mode
    },

    async getFactGifUrl(slugOrId: string): Promise<string | null> {
      return factGifUrls.get(slugOrId) ?? null;
    },

    async updateFactGifUrl(slugOrId: string, gifUrl: string): Promise<void> {
      if (slugOrId && gifUrl) factGifUrls.set(slugOrId, gifUrl);
    },

    async updateFactGifQueryOnly(): Promise<void> {
      // No-op in memory mode
    },

    async getVocabularyGifUrl(idOrWord: string, fallbackWord?: string): Promise<string | null> {
      return vocabGifUrls.get(idOrWord) ?? (fallbackWord ? vocabGifUrls.get(fallbackWord) ?? null : null);
    },

    async updateVocabularyGifUrl(
      idOrWord: string,
      gifUrl: string,
      _gifQuery?: string,
      fallbackWord?: string
    ): Promise<void> {
      if (idOrWord && gifUrl) vocabGifUrls.set(idOrWord, gifUrl);
      if (fallbackWord && gifUrl) vocabGifUrls.set(fallbackWord, gifUrl);
    },

    async updateVocabularyGifQueryOnly(): Promise<void> {
      // No-op in memory mode
    },

    async getRecentWordsForPair(): Promise<string[]> {
      return [];
    },

    async getGenerationDedupContext(): Promise<{
      existingSlugs: string[];
      existingTitles: string[];
      existingSummaries: string[];
      existingWords: string[];
    }> {
      return { existingSlugs: [], existingTitles: [], existingSummaries: [], existingWords: [] };
    },

    async selectTopMissedFacts(): Promise<Array<{ slug: string; avgAccuracy: number | null }>> {
      return [];
    },

    async getDatabaseStatusReport(): Promise<DatabaseStatusReport> {
      return {
        ok: true,
        databaseConfigured: false,
        connected: false,
        source: 'memory',
        tables: {
          facts: 0,
          vocabularyCards: 0,
          profiles: 0,
          factEvents: 0,
          quizSubmissions: 0,
          gifCache: 0,
          stories: 0,
          challenges: 0,
          friendLeagues: 0,
          duelRooms: 0,
        },
        pendingGifCount: 0,
        gifQuota: readLocalMemoryGifQuota(),
        scheduler: {
          lastCardGenerationAt: null,
          nextCardGenerationDueAt: null,
          intervalHours: CARD_GENERATION_INTERVAL_HOURS,
        },
      };
    },

    async queryRaw<T = Record<string, unknown>>(): Promise<{ rows: T[]; rowCount: number | null }> {
      return { rows: [], rowCount: 0 };
    },
  };

  return repo;
}
