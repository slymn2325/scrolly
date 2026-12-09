import { cache } from 'react';
import { getPool, resolveSslConfig } from '@/lib/db/pool';
import { ensureSchema, initDb, seedInitialFactsIfEmpty } from '@/lib/db/schema';
import {
  loadSeedFactsFromDisk,
  mapDbRowToFactCard,
  mapDbVocabularyRow,
  type DbFactRow,
  type DbVocabularyRow,
  type ServerFactEntry,
  type ServerFactsFetchResult,
  type ServerVocabularyFetchResult,
} from '@/lib/db/seedFacts';
import { getContentRepository, getGamesRepository } from '@/lib/repositories/factory';
import type {
  DatabaseStatusReport,
  FactGuessBucket,
  GifQuotaReport,
  IncrementGuessBucketInput,
  SchedulerReport,
  SrsQueueItem,
  UpsertSrsReviewInput,
  VocabularyFilterOptions,
} from '@/lib/repositories/types';
import type { CategoryId, FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { getFactPrimarySlug } from '@/utils/factsData';
import { LEGACY_SLUG_TO_FACT_ID } from '@/utils/factsServerData';

export {
  ensureSchema,
  getPool,
  initDb,
  loadSeedFactsFromDisk,
  mapDbRowToFactCard,
  mapDbVocabularyRow,
  resolveSslConfig,
  seedInitialFactsIfEmpty,
};

export type {
  DatabaseStatusReport,
  DbFactRow,
  DbVocabularyRow,
  FactGuessBucket,
  GifQuotaReport,
  IncrementGuessBucketInput,
  SchedulerReport,
  ServerFactEntry,
  ServerFactsFetchResult,
  ServerVocabularyFetchResult,
  SrsQueueItem,
  UpsertSrsReviewInput,
  VocabularyFilterOptions,
};

export const fetchFactsWithSourceServer = cache(
  async (): Promise<ServerFactsFetchResult> => getContentRepository().fetchFacts()
);

export const getAllFactsWithTimestampsServer = cache(
  async (): Promise<ServerFactEntry[]> => {
    const { entries } = await fetchFactsWithSourceServer();
    return entries;
  }
);

export const getAllFactsServer = cache(async (): Promise<FactCard[]> => {
  const { entries } = await fetchFactsWithSourceServer();
  return entries.map((entry) => entry.fact);
});

export const getFactsByCategoryServer = cache(
  async (category: CategoryId): Promise<FactCard[]> => {
    const facts = await getAllFactsServer();
    return facts.filter((fact) => fact.category === category);
  }
);

export const getFactBySlugServer = cache(
  async (slug: string): Promise<FactCard | undefined> => {
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return undefined;
    const facts = await getAllFactsServer();
    const mappedLegacyId = LEGACY_SLUG_TO_FACT_ID[normalized];
    return facts.find((fact) => {
      if (fact.id.toLowerCase() === normalized) return true;
      if (mappedLegacyId && fact.id === mappedLegacyId) return true;
      if (getFactPrimarySlug(fact).toLowerCase() === normalized) return true;
      if (fact.tr?.slug?.toLowerCase() === normalized) return true;
      if (fact.en?.slug?.toLowerCase() === normalized) return true;
      if (fact.slug?.toLowerCase() === normalized) return true;
      return false;
    });
  }
);

export async function fetchVocabularyWithSourceServer(): Promise<ServerVocabularyFetchResult> {
  return getContentRepository().fetchVocabulary();
}

export async function getDatabaseStatusReport(): Promise<DatabaseStatusReport> {
  return getContentRepository().getDatabaseStatusReport();
}

export async function getUiTranslationsServer(
  lang: string
): Promise<Record<string, string> | null> {
  return getContentRepository().getUiTranslations(lang);
}

export async function upsertUiTranslationsServer(
  lang: string,
  strings: Record<string, string>
): Promise<boolean> {
  return getContentRepository().upsertUiTranslations(lang, strings);
}

export async function getFactTranslationsServer(
  slug: string
): Promise<Record<string, Record<string, unknown>> | null> {
  return getContentRepository().getFactTranslations(slug);
}

export async function upsertFactTranslationsServer(
  slug: string,
  lang: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  return getContentRepository().upsertFactTranslations(slug, lang, payload);
}

export async function getVocabularyCardsFilteredServer(
  options: VocabularyFilterOptions = {}
): Promise<{ source: 'postgres' | 'local'; vocabulary: VocabularyCard[] }> {
  const res = await getContentRepository().getVocabularyFiltered(options);
  return {
    source: res.source === 'postgres' ? 'postgres' : 'local',
    vocabulary: res.cards,
  };
}

export async function getDueSrsItemsServer(
  deviceId: string,
  options?: { itemType?: string; includeFuture?: boolean; limit?: number }
): Promise<SrsQueueItem[]> {
  const res = await getGamesRepository().getDueSrsItems(deviceId, options);
  return res.items;
}

export async function upsertSrsReviewServer(
  input: UpsertSrsReviewInput
): Promise<SrsQueueItem | null> {
  const res = await getGamesRepository().upsertSrsReview(input);
  return res.item;
}

export async function getFactGuessHistogramServer(slug: string): Promise<FactGuessBucket[]> {
  const res = await getContentRepository().getFactGuessHistogram(slug);
  return res.buckets;
}

export async function incrementFactGuessBucketServer(
  input: IncrementGuessBucketInput
): Promise<FactGuessBucket[]> {
  const res = await getContentRepository().incrementFactGuessBucket(input);
  return res.buckets;
}
