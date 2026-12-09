'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Award, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { resolveBaseFallbackLocale } from '@/lib/locale';
import { resolveRelatedFactPresentation } from '@/lib/slideLocale';
import type { FactCard } from '@/types/fact';
import {
  getFactPrimarySlug,
  getRelatedFactsFromPool,
} from '@/utils/factsData';
import { buildSeenLookup, isFactSeen } from '@/utils/seenFacts';

interface RelatedFactChainProps {
  fact: FactCard;
  allFacts: FactCard[];
  lang?: Language | string;
  seenIds?: string[];
  onSelectFact?: (fact: FactCard) => void;
  onSeriesCompleted?: (seriesKey: string, xpAwarded: number) => void;
  className?: string;
}

interface ChainCopy {
  relatedStrip: (count: number) => string;
  seriesProgress: (done: number, total: number) => string;
  seriesBadge: string;
}

const CHAIN_COPY: Record<EnabledLanguageCode, ChainCopy> = {
  tr: {
    relatedStrip: (n) => `Bununla bağlantılı ${n} kart →`,
    seriesProgress: (done, total) => `Seri ${done}/${total}`,
    seriesBadge: 'Seri Tamamlandı ✓',
  },
  en: {
    relatedStrip: (n) => `${n} related cards →`,
    seriesProgress: (done, total) => `Series ${done}/${total}`,
    seriesBadge: 'Series Complete ✓',
  },
  es: {
    relatedStrip: (n) => `${n} tarjetas relacionadas →`,
    seriesProgress: (done, total) => `Serie ${done}/${total}`,
    seriesBadge: 'Serie completada ✓',
  },
  de: {
    relatedStrip: (n) => `${n} verwandte Karten →`,
    seriesProgress: (done, total) => `Serie ${done}/${total}`,
    seriesBadge: 'Serie abgeschlossen ✓',
  },
  fr: {
    relatedStrip: (n) => `${n} fiches liées →`,
    seriesProgress: (done, total) => `Série ${done}/${total}`,
    seriesBadge: 'Série terminée ✓',
  },
  it: {
    relatedStrip: (n) => `${n} schede correlate →`,
    seriesProgress: (done, total) => `Serie ${done}/${total}`,
    seriesBadge: 'Serie completata ✓',
  },
  pt: {
    relatedStrip: (n) => `${n} cards relacionados →`,
    seriesProgress: (done, total) => `Série ${done}/${total}`,
    seriesBadge: 'Série concluída ✓',
  },
  ja: {
    relatedStrip: (n) => `関連カード ${n} 件 →`,
    seriesProgress: (done, total) => `シリーズ ${done}/${total}`,
    seriesBadge: 'シリーズ完了 ✓',
  },
  ko: {
    relatedStrip: (n) => `관련 카드 ${n}개 →`,
    seriesProgress: (done, total) => `시리즈 ${done}/${total}`,
    seriesBadge: '시리즈 완료 ✓',
  },
  ar: {
    relatedStrip: (n) => `${n} بطاقات مرتبطة →`,
    seriesProgress: (done, total) => `السلسلة ${done}/${total}`,
    seriesBadge: 'اكتملت السلسلة ✓',
  },
  ru: {
    relatedStrip: (n) => `Связанные карточки (${n}) →`,
    seriesProgress: (done, total) => `Серия ${done}/${total}`,
    seriesBadge: 'Серия пройдена ✓',
  },
  zh: {
    relatedStrip: (n) => `相关卡片 ${n} 张 →`,
    seriesProgress: (done, total) => `系列 ${done}/${total}`,
    seriesBadge: '系列已完成 ✓',
  },
};

export default function RelatedFactChain({
  fact,
  allFacts,
  lang = 'tr',
  seenIds = [],
  onSelectFact,
  onSeriesCompleted,
  className = '',
}: RelatedFactChainProps) {
  const langCode = normalizeEnabledLanguage(lang) ?? 'en';
  const baseLang = resolveBaseFallbackLocale(langCode);
  const copy = CHAIN_COPY[langCode] ?? CHAIN_COPY.en;
  const dir = getLanguageMeta(langCode)?.dir ?? 'ltr';
  const reduced = useReducedMotion() === true;

  const [expanded, setExpanded] = useState(false);
  const completedNotifiedRef = useRef<string | null>(null);

  // Resolve up to 3 related cards using explicit relatedSlugs first, then category peers
  const relatedCards = useMemo(() => {
    const currentSlug = getFactPrimarySlug(fact);
    const byKey = new Map<string, FactCard>();
    for (const item of allFacts) {
      byKey.set(item.id, item);
      byKey.set(getFactPrimarySlug(item), item);
      if (item.en?.slug) byKey.set(item.en.slug, item);
      if (item.tr?.slug) byKey.set(item.tr.slug, item);
    }

    const chosen: FactCard[] = [];
    const usedIds = new Set<string>([fact.id, currentSlug]);

    if (Array.isArray(fact.relatedSlugs)) {
      for (const rel of fact.relatedSlugs) {
        const match = byKey.get(rel.trim());
        if (!match || usedIds.has(match.id)) continue;
        usedIds.add(match.id);
        chosen.push(match);
        if (chosen.length >= 3) break;
      }
    }

    if (chosen.length < 3) {
      const peers = getRelatedFactsFromPool(fact, allFacts, 6, false);
      for (const peer of peers) {
        if (usedIds.has(peer.id)) continue;
        usedIds.add(peer.id);
        chosen.push(peer);
        if (chosen.length >= 3) break;
      }
    }

    return chosen.slice(0, 3);
  }, [allFacts, fact]);

  // Build 5–7 card thematic series (explicit seriesSlug first, else deterministic category cluster)
  const { seriesKey, seriesCards } = useMemo(() => {
    if (fact.seriesSlug?.trim()) {
      const matching = allFacts.filter((item) => item.seriesSlug === fact.seriesSlug);
      if (matching.length >= 5) {
        return {
          seriesKey: fact.seriesSlug.trim(),
          seriesCards: matching.slice(0, 7),
        };
      }
    }

    const sameCategory = allFacts.filter((item) => item.category === fact.category);
    const ordered: FactCard[] = [fact];
    const seen = new Set<string>([fact.id]);
    for (const item of sameCategory) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      ordered.push(item);
      if (ordered.length >= 6) break;
    }
    if (ordered.length < 5) {
      for (const item of allFacts) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        ordered.push(item);
        if (ordered.length >= 5) break;
      }
    }
    return {
      seriesKey: fact.seriesSlug?.trim() || `series:${fact.category}`,
      seriesCards: ordered.slice(0, Math.min(7, Math.max(5, ordered.length))),
    };
  }, [allFacts, fact]);

  const { seenCount, isSeriesComplete } = useMemo(() => {
    const { tokenSet } = buildSeenLookup(seenIds);
    const activeId = fact.id;
    const activeSlug = getFactPrimarySlug(fact);
    // Current viewed card counts as seen in the active series without mutating the shared tokenSet
    const isActiveFactCard = (card: FactCard): boolean =>
      card.id === activeId ||
      card.slug === activeId ||
      card.en?.slug === activeId ||
      card.tr?.slug === activeId ||
      (Boolean(activeSlug) &&
        (card.id === activeSlug ||
          card.slug === activeSlug ||
          card.en?.slug === activeSlug ||
          card.tr?.slug === activeSlug));
    const count = seriesCards.filter(
      (card) => isActiveFactCard(card) || isFactSeen(card, tokenSet)
    ).length;
    return {
      seenCount: count,
      isSeriesComplete: seriesCards.length >= 5 && count >= seriesCards.length,
    };
  }, [fact, seenIds, seriesCards]);

  useEffect(() => {
    if (isSeriesComplete && completedNotifiedRef.current !== seriesKey) {
      completedNotifiedRef.current = seriesKey;
      onSeriesCompleted?.(seriesKey, 30);
    }
  }, [isSeriesComplete, onSeriesCompleted, seriesKey]);

  if (relatedCards.length === 0) return null;

  return (
    <div
      dir={dir}
      data-testid="related-fact-chain"
      className={`rounded-cik-md border border-cik-line bg-cik-surface-2 p-2 text-cik-text shadow-e1 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          aria-expanded={expanded}
          data-testid="related-chain-toggle"
          className="cik-caption-1 inline-flex min-h-7 items-center gap-1.5 rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta transition hover:brightness-95"
        >
          <span>{copy.relatedStrip(relatedCards.length)}</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>

        {/* Thematic 5–7 card series progress & completion badge */}
        <div className="flex items-center gap-2">
          {isSeriesComplete ? (
            <span
              data-testid="series-completion-badge"
              className="cik-caption-2 inline-flex items-center gap-1 rounded-pill bg-cik-mint px-2.5 py-1 text-cik-mint-text"
            >
              <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{copy.seriesBadge}</span>
            </span>
          ) : (
            <div
              data-testid="series-progress-indicator"
              className="flex items-center gap-1.5"
            >
              <Layers className="h-3 w-3 shrink-0 text-cik-text-2" aria-hidden="true" />
              <span className="cik-caption-2 cik-tabular text-cik-text-2">
                {copy.seriesProgress(seenCount, seriesCards.length)}
              </span>
              <div className="flex items-center gap-0.5" aria-hidden="true">
                {seriesCards.map((card, idx) => (
                  <span
                    key={card.id}
                    className={`h-1.5 w-2.5 rounded-full ${
                      idx < seenCount ? 'bg-cik-cta' : 'bg-cik-line'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            data-testid="related-chain-list"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: reduced ? 0.12 : 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {relatedCards.map((rel) => {
                const relCat = getCategoryMeta(rel.category);
                const relSlug = getFactPrimarySlug(rel);
                const { title: relTitle, href: relHref } = resolveRelatedFactPresentation(
                  rel,
                  langCode,
                  relSlug
                );

                if (onSelectFact) {
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectFact(rel);
                      }}
                      className="flex items-center justify-between gap-2 rounded-cik-sm border border-cik-line bg-cik-bg-elevated px-2.5 py-2 text-left transition hover:border-cik-cta"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="cik-caption-2 block text-cik-text-2">
                          {relCat.emoji} {relCat.label[langCode] ?? relCat.label[baseLang]}
                        </span>
                        <span className="cik-caption-1 line-clamp-2 text-cik-text">
                          {relTitle}
                        </span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
                    </button>
                  );
                }

                return (
                  <Link
                    key={rel.id}
                    href={relHref}
                    className="flex items-center justify-between gap-2 rounded-cik-sm border border-cik-line bg-cik-bg-elevated px-2.5 py-2 text-left transition hover:border-cik-cta"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="cik-caption-2 block text-cik-text-2">
                        {relCat.emoji} {relCat.label[langCode] ?? relCat.label[baseLang]}
                      </span>
                      <span className="cik-caption-1 line-clamp-2 text-cik-text">
                        {relTitle}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
                  </Link>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
