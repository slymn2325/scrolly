import { cache } from 'react';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  getAllFactsWithTimestampsServer,
  getVocabularyCardsFilteredServer,
} from '@/lib/db';
import { indexableFactSlug } from '@/lib/indexableFacts';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import {
  factHasLocale,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import {
  buildFourOptionWordQuiz,
  getTurkishFactSlug,
  getTurkishWordSlug,
  slugifyTurkishAscii,
} from '@/utils/turkishSeo';

export interface IndexableTurkishFactEntry {
  fact: FactCard;
  kartSlug: string;
  primarySlug: string;
  updatedAt: Date;
}

export interface IndexableTurkishWordEntry {
  slug: string;
  card: VocabularyCard;
}

export async function getIndexableTurkishFacts(): Promise<IndexableTurkishFactEntry[]> {
  const entries = await getAllFactsWithTimestampsServer();
  const seenKartSlugs = new Set<string>();
  const out: IndexableTurkishFactEntry[] = [];

  for (const { fact, updatedAt } of entries) {
    if (isRetiredDuplicateFact(fact) || !factHasLocale(fact, 'tr')) {
      continue;
    }
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug) continue;

    const baseKartSlug = getTurkishFactSlug(fact);
    let kartSlug = baseKartSlug;
    let suffix = 2;
    while (seenKartSlugs.has(kartSlug)) {
      kartSlug = `${baseKartSlug}-${suffix}`;
      suffix += 1;
    }
    seenKartSlugs.add(kartSlug);

    out.push({
      fact,
      kartSlug,
      primarySlug,
      updatedAt,
    });
  }

  return out;
}

interface IndexableTurkishFactsIndex {
  allEntries: IndexableTurkishFactEntry[];
  byKartSlug: Map<string, IndexableTurkishFactEntry>;
  byLegacyKey: Map<string, IndexableTurkishFactEntry>;
}

const getIndexableTurkishFactsIndex = cache(
  async (): Promise<IndexableTurkishFactsIndex> => {
    const allEntries = await getIndexableTurkishFacts();
    const byKartSlug = new Map<string, IndexableTurkishFactEntry>();
    const byLegacyKey = new Map<string, IndexableTurkishFactEntry>();

    for (const entry of allEntries) {
      if (entry.kartSlug && !byKartSlug.has(entry.kartSlug)) {
        byKartSlug.set(entry.kartSlug, entry);
      }

      const { fact, primarySlug } = entry;
      const legacyKeys = [
        primarySlug,
        fact.slug,
        fact.tr.slug,
        fact.en.slug,
        fact.id,
      ];
      for (const key of legacyKeys) {
        if (typeof key === 'string' && key.length > 0 && !byLegacyKey.has(key)) {
          byLegacyKey.set(key, entry);
        }
      }
    }

    return { allEntries, byKartSlug, byLegacyKey };
  }
);

export async function resolveFactByKartSlug(rawSlug: string): Promise<{
  entry: IndexableTurkishFactEntry;
  isCanonical: boolean;
  allEntries: IndexableTurkishFactEntry[];
} | null> {
  let decoded = String(rawSlug || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw slug if percent-decoding fails
  }
  const clean = decoded.trim().toLowerCase();
  if (!clean) return null;
  const ascii = slugifyTurkishAscii(clean);

  const { allEntries, byKartSlug, byLegacyKey } = await getIndexableTurkishFactsIndex();

  const exact = byKartSlug.get(clean);
  if (exact) {
    return { entry: exact, isCanonical: true, allEntries };
  }

  const normalizedMatch = ascii ? byKartSlug.get(ascii) : undefined;
  if (normalizedMatch) {
    return { entry: normalizedMatch, isCanonical: false, allEntries };
  }

  const legacyMatch = byLegacyKey.get(clean);
  if (legacyMatch) {
    return { entry: legacyMatch, isCanonical: false, allEntries };
  }

  return null;
}

export async function getAllTurkishWordEntries(): Promise<IndexableTurkishWordEntry[]> {
  const seen = new Set<string>();
  const out: IndexableTurkishWordEntry[] = [];

  const pushCard = (card: VocabularyCard) => {
    if (!card || !card.word || !card.meaningTr) return;
    const slug = getTurkishWordSlug(card);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    out.push({
      slug,
      card: {
        ...card,
        cefrLevel: (card.cefrLevel || 'B2').trim().toUpperCase(),
        targetLang: card.targetLang || 'en',
        nativeLang: card.nativeLang || 'tr',
      },
    });
  };

  for (const staticCard of getVocabularyFacts()) {
    pushCard(staticCard);
  }

  const dbResult = await getVocabularyCardsFilteredServer({ limit: 500 }).catch(() => ({
    source: 'local' as const,
    vocabulary: [] as VocabularyCard[],
  }));
  for (const dbCard of dbResult.vocabulary) {
    pushCard(dbCard);
  }

  return out;
}

export async function resolveTurkishWordBySlug(rawSlug: string): Promise<{
  entry: IndexableTurkishWordEntry;
  isCanonical: boolean;
  quiz: { options: string[]; correctIndex: number };
  related: IndexableTurkishWordEntry[];
  allEntries: IndexableTurkishWordEntry[];
} | null> {
  let decoded = String(rawSlug || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw string
  }
  const clean = decoded.trim().toLowerCase();
  if (!clean) return null;
  const ascii = slugifyTurkishAscii(clean);

  const allEntries = await getAllTurkishWordEntries();
  const exact = allEntries.find((item) => item.slug === clean);
  const aliasMatch =
    exact ??
    allEntries.find(
      (item) =>
        (ascii && item.slug === ascii) ||
        item.card.word.trim().toLowerCase() === clean ||
        item.card.id.trim().toLowerCase() === clean
    );

  if (!aliasMatch) return null;

  const isCanonical = aliasMatch.slug === clean;
  const targetCefrBand = (aliasMatch.card.cefrLevel || 'B2').slice(0, 2).toUpperCase();
  const others = allEntries.filter((item) => item.slug !== aliasMatch.slug);
  const sameBand = others.filter((item) =>
    (item.card.cefrLevel || 'B2').toUpperCase().includes(targetCefrBand)
  );
  const fallback = others.filter(
    (item) => !(item.card.cefrLevel || 'B2').toUpperCase().includes(targetCefrBand)
  );
  const related = [...sameBand, ...fallback].slice(0, 5);
  const quiz = buildFourOptionWordQuiz(
    aliasMatch.card,
    allEntries.map((item) => item.card)
  );

  return {
    entry: aliasMatch,
    isCanonical,
    quiz,
    related,
    allEntries,
  };
}
