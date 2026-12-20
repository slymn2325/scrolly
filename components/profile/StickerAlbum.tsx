'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import EmptyState from '@/components/cikartma/EmptyState';
import { profileCopy } from '@/components/profile/copy';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import type { FeedFactCard } from '@/lib/factProjection';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { motionSpring, motionTiming } from '@/lib/motion';
import type { FactCard } from '@/utils/factsData';

interface StickerAlbumProps {
  lang: Language;
  seenIds: string[];
  allFacts: (FeedFactCard | FactCard)[];
  onBackToFeed: () => void;
}

export default function StickerAlbum({ lang, seenIds, allFacts, onBackToFeed }: StickerAlbumProps) {
  const copy = profileCopy(lang);
  const reduced = useReducedMotion() === true;
  const knownRef = useRef<Set<string> | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const facts = useMemo(
    () => allFacts.filter((fact) => seenIds.includes(fact.id)),
    [allFacts, seenIds],
  );
  const seenKey = facts.map((fact) => fact.id).join('|');

  useEffect(() => {
    const ids = seenKey ? seenKey.split('|') : [];
    const known = knownRef.current;
    if (known) {
      const fresh = new Set(ids.filter((id) => !known.has(id)));
      if (fresh.size > 0) setFreshIds(fresh);
    }
    knownRef.current = new Set(ids);
  }, [seenKey]);

  if (facts.length === 0) {
    return (
      <EmptyState
        imageSrc="/assets/fluent/empty-nest.png"
        imageAlt=""
        title={copy.albumEmptyTitle}
        body={copy.albumEmptyBody}
        actionLabel={copy.backToFeed}
        onAction={onBackToFeed}
      />
    );
  }

  return (
    <div data-testid="profile-album" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {facts.map((fact) => {
        const meta = getCategoryMeta(fact.category);
        const localized = resolveClientFactContent(fact, lang);
        const fresh = freshIds.has(fact.id);
        return (
          <motion.article
            key={fact.id}
            initial={fresh && !reduced ? { scale: 1.06, opacity: 0.7 } : false}
            animate={{ scale: 1, opacity: 1 }}
            transition={reduced ? motionTiming.reducedFade : motionSpring.stickerSlap}
            className="rounded-2xl border border-cik-line bg-cik-surface p-4 text-cik-text shadow-sm transition-colors hover:border-indigo-300 dark:hover:border-indigo-500/40"
          >
            <img src={meta.iconPath} alt="" width={36} height={36} className="h-9 w-9 object-contain" />
            <p className="cik-footnote mt-2.5 line-clamp-2 font-semibold text-cik-text">{localized.title}</p>
          </motion.article>
        );
      })}
    </div>
  );
}
