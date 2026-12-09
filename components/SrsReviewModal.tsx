'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Eye, RotateCcw, Volume2, X } from 'lucide-react';
import { highlightTargetWordInSentence, speakTextBcp47 } from '@/components/ClilWordDrawer';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { Language } from '@/i18n/translations';
import { getLanguageMeta, normalizeEnabledLanguage } from '@/lib/languages';
import { motionTiming } from '@/lib/motion';
import {
  computeSm2NextState,
  type SrsCardState,
  type SrsReviewGrade,
} from '@/lib/srs';
import type { FactCard } from '@/types/fact';
import type { SavedVocabularyEntry, VocabularyCard } from '@/types/vocabulary';
import { vibrateTap } from '@/utils/haptics';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import {
  getDueLocalSrsItems,
  recordSrsReviewAndSync,
  syncDueSrsItemsFromApi,
} from '@/utils/srsQueue';
import { useEscapeClose } from '@/utils/useEscapeClose';
import { loadSavedVocabNotebook } from '@/utils/vocabNotebook';

export interface SrsReviewModalProps {
  open: boolean;
  lang: Language;
  allFacts: FactCard[];
  vocabularyCards?: VocabularyCard[];
  onClose: () => void;
  onButtonPop?: () => void;
}

interface ResolvedVocabData {
  kind: 'vocab';
  word: string;
  phonetic: string;
  meaningTr: string;
  definitionEn: string;
  exampleEn: string;
  exampleTr: string;
  targetLang?: string;
}

interface ResolvedFactData {
  kind: 'fact';
  title: string;
  prompt?: string;
  factText: string;
  sourceHint?: string;
  category: string;
}

interface ResolvedFallbackData {
  kind: 'fallback';
  title: string;
  itemType: 'fact' | 'vocab';
}

type ResolvedCardContent = ResolvedVocabData | ResolvedFactData | ResolvedFallbackData;

interface SessionCardItem {
  state: SrsCardState;
  requeued?: boolean;
}

interface SessionGradeStats {
  again: number;
  hard: number;
  good: number;
  easy: number;
}

const GRADE_ORDER: SrsReviewGrade[] = ['again', 'hard', 'good', 'easy'];

const INTERVAL_UNIT_SUFFIX: Record<Language, string> = {
  tr: 'g',
  en: 'd',
};

interface SrsReviewCopy {
  title: string;
  closeAria: string;
  formatCounter: (current: number, total: number) => string;
  reviewTime: string;
  requeued: string;
  vocabTag: string;
  factTag: string;
  playAudio: string;
  revealPrompt: string;
  revealBtn: string;
  recallQuestion: string;
  grades: Record<SrsReviewGrade, string>;
  completeTitle: string;
  formatCompleteSubtitle: (count: number) => string;
  emptyTitle: string;
  emptySubtitle: string;
  doneBtn: string;
  backBtn: string;
  selectVocabMeaning: (content: ResolvedVocabData) => string;
  formatFallbackMeta: (repetitions: number, intervalDays: number) => string;
}

const SRS_REVIEW_COPY: Record<Language, SrsReviewCopy> = {
  tr: {
    title: 'Aralıklı Tekrar',
    closeAria: 'Tekrarı kapat',
    formatCounter: (current, total) => `${current} / ${total}`,
    reviewTime: 'Tekrar Zamanı',
    requeued: 'Tekrar Sırada',
    vocabTag: 'Kelime',
    factTag: 'Bilgi Kartı',
    playAudio: 'Telaffuzu dinle',
    revealPrompt: 'Cevabı açmadan önce hatırlamaya çalış.',
    revealBtn: 'Cevabı Göster',
    recallQuestion: 'Bunu ne kadar iyi hatırladın?',
    grades: {
      again: 'Tekrar',
      hard: 'Zor',
      good: 'İyi',
      easy: 'Kolay',
    },
    completeTitle: 'Oturum Tamamlandı!',
    formatCompleteSubtitle: (count) => `Bugün ${count} kartı başarıyla tekrar ettin.`,
    emptyTitle: 'Tüm Tekrarlar Tamam!',
    emptySubtitle:
      'Şu an vadesi gelen tekrar kartı yok. Bilgi kartı veya kelime kaydettikçe kuyruğun dolacak.',
    doneBtn: 'Tamam',
    backBtn: 'Profile Dön',
    selectVocabMeaning: (content) => content.meaningTr || content.definitionEn,
    formatFallbackMeta: (repetitions, intervalDays) =>
      `Tekrar sayısı: ${repetitions} • Aralık: ${intervalDays}g`,
  },
  en: {
    title: 'Spaced Repetition Review',
    closeAria: 'Close review',
    formatCounter: (current, total) => `${current} of ${total}`,
    reviewTime: 'Review Time',
    requeued: 'Retry',
    vocabTag: 'Vocabulary',
    factTag: 'Fact',
    playAudio: 'Play pronunciation',
    revealPrompt: 'Try to recall the answer before revealing.',
    revealBtn: 'Reveal Answer',
    recallQuestion: 'How well did you recall this?',
    grades: {
      again: 'Again',
      hard: 'Hard',
      good: 'Good',
      easy: 'Easy',
    },
    completeTitle: 'Session Complete!',
    formatCompleteSubtitle: (count) =>
      `You reviewed ${count} card${count === 1 ? '' : 's'} today.`,
    emptyTitle: 'All Caught Up!',
    emptySubtitle:
      'No due cards right now. Save facts or vocabulary words to build your review queue.',
    doneBtn: 'Done',
    backBtn: 'Back to Profile',
    selectVocabMeaning: (content) => content.definitionEn || content.meaningTr,
    formatFallbackMeta: (repetitions, intervalDays) =>
      `Repetitions: ${repetitions} • Interval: ${intervalDays}d`,
  },
};

function formatIntervalLabel(days: number, lang: Language): string {
  const safeDays = Math.max(1, Math.round(days));
  return `${safeDays}${INTERVAL_UNIT_SUFFIX[lang]}`;
}

function buildFactLookup(allFacts: FactCard[]): Map<string, FactCard> {
  const map = new Map<string, FactCard>();
  for (const fact of allFacts) {
    if (fact.id) map.set(fact.id, fact);
    if (fact.slug) map.set(fact.slug, fact);
    if (fact.en?.slug) map.set(fact.en.slug, fact);
    if (fact.tr?.slug) map.set(fact.tr.slug, fact);
  }
  return map;
}

function buildVocabLookup(
  vocabularyCards: VocabularyCard[],
  savedVocab: SavedVocabularyEntry[]
): Map<string, ResolvedVocabData> {
  const map = new Map<string, ResolvedVocabData>();
  const register = (
    keys: Array<string | undefined>,
    entry: ResolvedVocabData
  ) => {
    for (const key of keys) {
      const clean = key?.trim();
      if (!clean) continue;
      if (!map.has(clean)) map.set(clean, entry);
      const lower = clean.toLowerCase();
      if (!map.has(lower)) map.set(lower, entry);
    }
  };

  for (const card of vocabularyCards) {
    register([card.id, card.word], {
      kind: 'vocab',
      word: card.word,
      phonetic: card.phonetic || '',
      meaningTr: card.meaningTr || '',
      definitionEn: card.definitionEn || '',
      exampleEn: card.exampleEn || '',
      exampleTr: card.exampleTr || '',
      targetLang: card.targetLang,
    });
  }

  for (const saved of savedVocab) {
    register([saved.id, saved.word], {
      kind: 'vocab',
      word: saved.word,
      phonetic: saved.phonetic || '',
      meaningTr: saved.meaningTr || '',
      definitionEn: saved.definitionEn || '',
      exampleEn: saved.exampleEn || '',
      exampleTr: saved.exampleTr || '',
      targetLang: saved.targetLang,
    });
  }

  return map;
}

function resolveCardContent(
  state: SrsCardState,
  lang: Language,
  factLookup: Map<string, FactCard>,
  vocabLookup: Map<string, ResolvedVocabData>
): ResolvedCardContent {
  if (state.itemType === 'vocab') {
    const matched =
      vocabLookup.get(state.itemId) ?? vocabLookup.get(state.itemId.toLowerCase());
    if (matched) return matched;
  } else {
    const fact = factLookup.get(state.itemId);
    if (fact) {
      const fallbackLang: Language = lang === 'tr' ? 'en' : 'tr';
      const localized = fact[lang];
      const fallbackLocalized = fact[fallbackLang];
      const title = localized?.title || fallbackLocalized?.title || state.itemId;
      const prompt =
        localized?.guessChallenge?.prompt ||
        localized?.teaserTitle ||
        fallbackLocalized?.guessChallenge?.prompt ||
        undefined;
      const factText =
        localized?.factText ||
        fallbackLocalized?.factText ||
        localized?.deepDiveDetail ||
        '';
      const sourceHint =
        localized?.sourceName ||
        localized?.sourceHint ||
        fact.sourceName ||
        undefined;
      return {
        kind: 'fact',
        title,
        prompt: prompt && prompt !== title ? prompt : undefined,
        factText,
        sourceHint,
        category: fact.category,
      };
    }
  }

  return {
    kind: 'fallback',
    title: state.itemId.replace(/[-_]+/g, ' '),
    itemType: state.itemType,
  };
}

export default function SrsReviewModal({
  open,
  lang,
  allFacts,
  vocabularyCards,
  onClose,
  onButtonPop,
}: SrsReviewModalProps) {
  const reduced = useReducedMotion() === true;
  const [queue, setQueue] = useState<SessionCardItem[]>([]);
  const [initialTotal, setInitialTotal] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [stats, setStats] = useState<SessionGradeStats>({
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  });
  const [savedVocab, setSavedVocab] = useState<SavedVocabularyEntry[]>([]);
  const gradingLockRef = useRef(false);

  useEscapeClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    setSavedVocab(loadSavedVocabNotebook());
    const localDue = getDueLocalSrsItems();
    setQueue(localDue.map((state) => ({ state })));
    setInitialTotal(localDue.length);
    setCompletedCount(0);
    setRevealed(false);
    setSpeaking(false);
    setStats({ again: 0, hard: 0, good: 0, easy: 0 });
    gradingLockRef.current = false;

    if (localDue.length === 0) {
      void syncDueSrsItemsFromApi().then((synced) => {
        if (cancelled || synced.length === 0) return;
        setQueue(synced.map((state) => ({ state })));
        setInitialTotal(synced.length);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [open]);

  const effectiveVocabCards = useMemo(
    () => (vocabularyCards && vocabularyCards.length > 0 ? vocabularyCards : getVocabularyFacts()),
    [vocabularyCards]
  );

  const factLookup = useMemo(() => buildFactLookup(allFacts), [allFacts]);
  const vocabLookup = useMemo(
    () => buildVocabLookup(effectiveVocabCards, savedVocab),
    [effectiveVocabCards, savedVocab]
  );

  const currentItem = queue[0] ?? null;

  const currentContent = useMemo(
    () =>
      currentItem
        ? resolveCardContent(currentItem.state, lang, factLookup, vocabLookup)
        : null,
    [currentItem, lang, factLookup, vocabLookup]
  );

  const intervalPreviews = useMemo(() => {
    if (!currentItem) {
      return { again: 1, hard: 1, good: 1, easy: 1 };
    }
    const now = new Date();
    return {
      again: computeSm2NextState(currentItem.state, 'again', now).intervalDays,
      hard: computeSm2NextState(currentItem.state, 'hard', now).intervalDays,
      good: computeSm2NextState(currentItem.state, 'good', now).intervalDays,
      easy: computeSm2NextState(currentItem.state, 'easy', now).intervalDays,
    };
  }, [currentItem]);

  const handlePlayAudio = useCallback(() => {
    if (!currentContent || currentContent.kind !== 'vocab') return;
    vibrateTap(10);
    onButtonPop?.();
    const targetCode = normalizeEnabledLanguage(currentContent.targetLang || 'en');
    const bcp47 = getLanguageMeta(targetCode)?.bcp47 || 'en-US';
    const ok = speakTextBcp47(currentContent.word, bcp47, 0.95, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
    if (!ok) setSpeaking(false);
  }, [currentContent, onButtonPop]);

  const handleReveal = useCallback(() => {
    vibrateTap(12);
    onButtonPop?.();
    setRevealed(true);
  }, [onButtonPop]);

  const handleGrade = useCallback(
    (grade: SrsReviewGrade) => {
      if (!currentItem || gradingLockRef.current) return;
      gradingLockRef.current = true;
      vibrateTap(grade === 'again' ? 16 : 22);
      onButtonPop?.();

      const { state } = currentItem;
      const nextPersistedState = computeSm2NextState(state, grade);
      void recordSrsReviewAndSync(state.itemType, state.itemId, grade);

      setStats((prev) => ({
        ...prev,
        [grade]: prev[grade] + 1,
      }));

      setQueue((prev) => {
        const [, ...rest] = prev;
        if (grade === 'again') {
          return [...rest, { state: nextPersistedState, requeued: true }];
        }
        return rest;
      });

      if (grade !== 'again') {
        setCompletedCount((prev) => prev + 1);
      }

      setRevealed(false);
      setSpeaking(false);
      queueMicrotask(() => {
        gradingLockRef.current = false;
      });
    },
    [currentItem, onButtonPop]
  );

  const isComplete = initialTotal > 0 && queue.length === 0;
  const isEmpty = initialTotal === 0 && queue.length === 0;
  const displayIndex = initialTotal > 0 ? Math.min(completedCount + 1, initialTotal) : 0;
  const progressPct =
    initialTotal > 0
      ? isComplete
        ? 100
        : Math.max(8, Math.round((completedCount / initialTotal) * 100))
      : 0;

  const copy = SRS_REVIEW_COPY[lang];

  const gradeStyles: Record<SrsReviewGrade, string> = {
    again:
      'bg-cik-rose text-cik-rose-text border border-rose-300/60 dark:border-rose-500/30 hover:brightness-95',
    hard:
      'bg-cik-butter text-cik-butter-text border border-amber-300/60 dark:border-amber-500/30 hover:brightness-95',
    good:
      'bg-cik-surface-2 text-cik-text border border-cik-line hover:border-indigo-300 dark:hover:border-indigo-500/40',
    easy:
      'bg-cik-pink text-cik-cta border border-indigo-300/60 dark:border-indigo-500/30 hover:brightness-95',
  };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-modal flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          data-testid="srs-review-modal"
          onClick={onClose}
        >
          {/* Dimmed backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduced ? motionTiming.reducedFade : motionTiming.cardFade}
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] dark:bg-slate-950/65"
            aria-hidden="true"
          />

          {/* Rounded Mobile Bottom-Sheet Container */}
          <motion.section
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
            transition={reduced ? motionTiming.reducedFade : motionTiming.cardFade}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 flex max-h-[92dvh] min-h-[min(680px,86dvh)] w-full max-w-[420px] flex-col justify-between overflow-y-auto rounded-t-[24px] border-x border-t border-cik-line bg-cik-surface px-6 pb-7 pt-2 text-cik-text shadow-e3 sm:rounded-2xl sm:border"
          >
            {/* 1. Sheet Header */}
            <header className="flex flex-col gap-4">
              {/* Centered Drag Handle */}
              <div className="flex w-full justify-center py-1" aria-hidden="true">
                <div className="h-1 w-9 rounded-full bg-cik-line" />
              </div>

              {/* Title Row & Close Button */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <h2 className="font-display text-lg font-bold tracking-tight text-cik-text">
                    {copy.title}
                  </h2>
                  {!isEmpty ? (
                    <p
                      data-testid="srs-progress-counter"
                      className="tabular-nums text-[13px] font-semibold text-cik-text-2"
                    >
                      {isComplete
                        ? copy.formatCounter(initialTotal, initialTotal)
                        : copy.formatCounter(displayIndex, initialTotal)}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  aria-label={copy.closeAria}
                  data-testid="srs-close-btn"
                  onClick={() => {
                    onButtonPop?.();
                    onClose();
                  }}
                  className="-mr-2 -mt-1 flex h-10 w-10 items-center justify-center rounded-full text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text active:scale-95"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>

              {/* Thin Indigo Progress Bar */}
              {!isEmpty ? (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-cik-surface-2"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-cik-cta transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              ) : null}
            </header>

            {/* 2. Center Body: Active Card, Session Summary, or Empty State */}
            {isEmpty ? (
              <div
                data-testid="srs-empty-state"
                className="my-auto flex flex-col items-center gap-4 py-10 text-center"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-cik-pink text-cik-cta">
                  <CheckCircle2 size={32} aria-hidden="true" />
                </span>
                <div className="space-y-1.5">
                  <h3 className="font-display text-xl font-bold text-cik-text">
                    {copy.emptyTitle}
                  </h3>
                  <p className="mx-auto max-w-[280px] text-sm leading-relaxed text-cik-text-2">
                    {copy.emptySubtitle}
                  </p>
                </div>
              </div>
            ) : isComplete ? (
              <div
                data-testid="srs-review-summary"
                className="my-auto flex flex-col items-center gap-5 py-8 text-center"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-cik-mint text-cik-mint-text">
                  <CheckCircle2 size={34} aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h3 className="font-display text-2xl font-bold text-cik-text">
                    {copy.completeTitle}
                  </h3>
                  <p className="text-sm text-cik-text-2">
                    {copy.formatCompleteSubtitle(completedCount)}
                  </p>
                </div>
                <div className="grid w-full grid-cols-4 gap-2 pt-2">
                  {GRADE_ORDER.map((grade) => (
                    <div
                      key={grade}
                      className={`flex flex-col items-center justify-center rounded-xl px-2 py-3 ${gradeStyles[grade]}`}
                    >
                      <span className="tabular-nums text-lg font-bold">{stats[grade]}</span>
                      <span className="text-[11px] font-semibold opacity-90">
                        {copy.grades[grade]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : currentItem && currentContent ? (
              <div className="my-auto py-5">
                <div
                  data-testid="srs-study-card"
                  className="flex flex-col gap-5 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-e1"
                >
                  {/* Card Top Row: Review Time Pill & Type Tag */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-cik-butter px-3 py-1 text-[11px] font-semibold text-cik-butter-text">
                      {currentItem.requeued ? (
                        <>
                          <RotateCcw size={11} aria-hidden="true" />
                          <span>{copy.requeued}</span>
                        </>
                      ) : (
                        copy.reviewTime
                      )}
                    </span>
                    <span
                      data-testid="srs-card-type-badge"
                      className="inline-flex items-center rounded-full border border-cik-line bg-cik-surface-2 px-3 py-1 text-[11px] font-semibold text-cik-text-2"
                    >
                      {currentItem.state.itemType === 'vocab' ? copy.vocabTag : copy.factTag}
                    </span>
                  </div>

                  {/* Prompt Section */}
                  {currentContent.kind === 'vocab' ? (
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <div className="flex min-w-0 flex-col gap-1">
                        <h3 className="font-display text-[26px] font-bold leading-[32px] tracking-tight text-cik-text break-words">
                          {currentContent.word}
                        </h3>
                        {currentContent.phonetic ? (
                          <p className="text-[15px] text-cik-text-2">
                            {formatPhoneticForDisplay(currentContent.phonetic)}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={copy.playAudio}
                        onClick={handlePlayAudio}
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-cik-pink text-cik-cta transition-all hover:opacity-90 active:scale-95 ${
                          speaking ? 'ring-2 ring-cik-cta' : ''
                        }`}
                      >
                        <Volume2 size={20} aria-hidden="true" />
                      </button>
                    </div>
                  ) : currentContent.kind === 'fact' ? (
                    <div className="flex flex-col gap-2 pt-0.5">
                      <h3 className="font-display text-[21px] font-bold leading-[28px] tracking-tight text-cik-text">
                        {currentContent.title}
                      </h3>
                      {currentContent.prompt ? (
                        <p className="text-sm leading-relaxed text-cik-text-2">
                          {currentContent.prompt}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1 pt-0.5">
                      <h3 className="font-display text-xl font-bold capitalize text-cik-text">
                        {currentContent.title}
                      </h3>
                    </div>
                  )}

                  {/* Hairline Divider */}
                  <hr className="border-t border-cik-line" />

                  {/* Revealed Content or Hidden Hint */}
                  {!revealed ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-3 text-center">
                      <p className="text-sm text-cik-text-2">{copy.revealPrompt}</p>
                    </div>
                  ) : currentContent.kind === 'vocab' ? (
                    <div
                      data-testid="srs-revealed-answer"
                      className="flex flex-col gap-2.5 pb-1"
                    >
                      <p className="text-base font-semibold leading-snug text-cik-text">
                        {copy.selectVocabMeaning(currentContent)}
                      </p>
                      {currentContent.exampleEn ? (
                        <p className="text-[15px] leading-[22px] text-cik-text-2">
                          &ldquo;
                          {highlightTargetWordInSentence(
                            currentContent.exampleEn,
                            currentContent.word,
                            'rounded bg-cik-pink px-1.5 py-0.5 font-semibold text-cik-cta'
                          )}
                          &rdquo;
                        </p>
                      ) : null}
                      {lang === 'tr' &&
                      currentContent.exampleTr &&
                      currentContent.exampleTr !== currentContent.exampleEn ? (
                        <p className="text-[13px] leading-relaxed text-cik-text-3">
                          {currentContent.exampleTr}
                        </p>
                      ) : null}
                    </div>
                  ) : currentContent.kind === 'fact' ? (
                    <div
                      data-testid="srs-revealed-answer"
                      className="flex flex-col gap-2 pb-1"
                    >
                      <p className="text-[15px] leading-[23px] text-cik-text">
                        {currentContent.factText}
                      </p>
                      {currentContent.sourceHint ? (
                        <p className="text-xs text-cik-text-2">
                          {currentContent.sourceHint}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div data-testid="srs-revealed-answer" className="pb-1">
                      <p className="text-sm text-cik-text-2">
                        {copy.formatFallbackMeta(
                          currentItem.state.repetitions,
                          currentItem.state.intervalDays
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* 3. Bottom Action Area */}
            <footer className="flex flex-col gap-3 pt-2">
              {isEmpty || isComplete ? (
                <button
                  type="button"
                  data-testid="srs-done-btn"
                  onClick={() => {
                    onButtonPop?.();
                    onClose();
                  }}
                  className="inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-cik-cta px-5 text-[15px] font-semibold text-cik-on-cta shadow-sm transition-all hover:opacity-95 active:scale-[0.98]"
                >
                  {isComplete ? copy.doneBtn : copy.backBtn}
                </button>
              ) : !revealed ? (
                <button
                  type="button"
                  data-testid="srs-reveal-btn"
                  onClick={handleReveal}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-cik-cta px-5 text-[15px] font-semibold text-cik-on-cta shadow-sm transition-all hover:opacity-95 active:scale-[0.98]"
                >
                  <Eye size={18} aria-hidden="true" />
                  <span>{copy.revealBtn}</span>
                </button>
              ) : (
                <>
                  <p className="text-center text-[13px] font-semibold text-cik-text-2">
                    {copy.recallQuestion}
                  </p>
                  <div className="grid grid-cols-4 gap-2.5">
                    {GRADE_ORDER.map((grade) => (
                      <button
                        key={grade}
                        type="button"
                        data-testid={`srs-grade-${grade}`}
                        onClick={() => handleGrade(grade)}
                        className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-2.5 transition-all duration-150 active:scale-95 ${gradeStyles[grade]}`}
                      >
                        <span className="text-[13px] font-semibold leading-tight">
                          {copy.grades[grade]}
                        </span>
                        <span className="tabular-nums text-[12px] opacity-85">
                          {formatIntervalLabel(intervalPreviews[grade], lang)}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </footer>
          </motion.section>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
