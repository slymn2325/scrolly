'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion, Reorder, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  GripVertical,
  Sparkles,
  XCircle,
} from 'lucide-react';
import CategoryMotionArt from '@/components/CategoryMotionArt';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { motionSpring, pressTransition } from '@/lib/motion';
import { trackEvent } from '@/lib/telemetry';
import type { FeedFactCard } from '@/lib/factProjection';
import type { FactCard, TimelineEventItem } from '@/types/fact';

type ClientFactCard = FeedFactCard | FactCard;
import { getFactPrimarySlug } from '@/utils/factsData';
import { vibrateSuccess, vibrateTap } from '@/utils/haptics';
import { hashSeedString, mulberry32 } from '@/utils/seededRandom';

export interface TimelineCompleteResult {
  factId: string;
  correctCount: number;
  total: number;
  isPerfect: boolean;
  xpAwarded: number;
}

interface TimelineSlideProps {
  fact: ClientFactCard;
  lang?: Language | string;
  isActive?: boolean;
  cookieBannerVisible?: boolean;
  onComplete?: (result: TimelineCompleteResult) => void;
  onEarnXp?: (xp: number, source?: string) => void;
  onNextSlide?: () => void;
  onButtonPop?: () => void;
  onSuccessSound?: () => void;
  onWrongSound?: () => void;
}

interface IndexedTimelineEvent extends TimelineEventItem {
  _key: string;
  sortYear: number;
}

interface TimelineCopy {
  badge: string;
  instruction: string;
  earliest: string;
  latest: string;
  lockBtn: string;
  perfectLabel: string;
  partialLabel: (correct: number, total: number) => string;
  nextCard: string;
  moveUp: string;
  moveDown: string;
}

const TIMELINE_COPY: Record<EnabledLanguageCode, TimelineCopy> = {
  tr: {
    badge: 'KRONOLOJİ MEYDAN OKUMASI',
    instruction: 'Sürükle veya iki olaya dokunup yer değiştir (en eskiden en yeniye).',
    earliest: 'En Eski',
    latest: 'En Yeni',
    lockBtn: 'Sıralamayı Kilitle',
    perfectLabel: 'Tam Kronoloji! Hepsi Doğru',
    partialLabel: (c, t) => `${c}/${t} Olay Doğru Sırada`,
    nextCard: 'Sonraki Kart',
    moveUp: 'Yukarı taşı',
    moveDown: 'Aşağı taşı',
  },
  en: {
    badge: 'TIMELINE CHALLENGE',
    instruction: 'Drag or tap two events to swap them from earliest to latest.',
    earliest: 'Earliest',
    latest: 'Latest',
    lockBtn: 'Lock Order',
    perfectLabel: 'Perfect Chronology!',
    partialLabel: (c, t) => `${c}/${t} Events in Place`,
    nextCard: 'Next Card',
    moveUp: 'Move up',
    moveDown: 'Move down',
  },
  es: {
    badge: 'RETO CRONOLÓGICO',
    instruction: 'Arrastra o toca dos eventos para ordenarlos del más antiguo al más reciente.',
    earliest: 'Más antiguo',
    latest: 'Más reciente',
    lockBtn: 'Confirmar Orden',
    perfectLabel: '¡Cronología Perfecta!',
    partialLabel: (c, t) => `${c}/${t} en su lugar`,
    nextCard: 'Siguiente',
    moveUp: 'Subir',
    moveDown: 'Bajar',
  },
  de: {
    badge: 'ZEITSTRAHL-CHALLENGE',
    instruction: 'Ziehe oder tippe zwei Ereignisse zum Tauschen (ältestes zuerst).',
    earliest: 'Älteste',
    latest: 'Neueste',
    lockBtn: 'Reihenfolge bestätigen',
    perfectLabel: 'Perfekte Chronologie!',
    partialLabel: (c, t) => `${c}/${t} richtig platziert`,
    nextCard: 'Nächste Karte',
    moveUp: 'Nach oben',
    moveDown: 'Nach unten',
  },
  fr: {
    badge: 'DÉFI CHRONOLOGIQUE',
    instruction: 'Glissez ou touchez deux événements pour les ordonner du plus ancien au plus récent.',
    earliest: 'Plus ancien',
    latest: 'Plus récent',
    lockBtn: 'Valider l’ordre',
    perfectLabel: 'Chronologie Parfaite !',
    partialLabel: (c, t) => `${c}/${t} bien placés`,
    nextCard: 'Carte suivante',
    moveUp: 'Monter',
    moveDown: 'Descendre',
  },
  it: {
    badge: 'SFIDA CRONOLOGICA',
    instruction: 'Trascina o tocca due eventi per ordinarli dal più antico al più recente.',
    earliest: 'Più antico',
    latest: 'Più recente',
    lockBtn: 'Blocca Ordine',
    perfectLabel: 'Cronologia Perfetta!',
    partialLabel: (c, t) => `${c}/${t} corretti`,
    nextCard: 'Prossima scheda',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
  },
  pt: {
    badge: 'DESAFIO CRONOLÓGICO',
    instruction: 'Arraste ou toque em dois eventos para ordenar do mais antigo ao mais recente.',
    earliest: 'Mais antigo',
    latest: 'Mais recente',
    lockBtn: 'Confirmar Ordem',
    perfectLabel: 'Cronologia Perfeita!',
    partialLabel: (c, t) => `${c}/${t} corretos`,
    nextCard: 'Próximo card',
    moveUp: 'Subir',
    moveDown: 'Descer',
  },
  ja: {
    badge: '年表チャレンジ',
    instruction: 'ドラッグまたは2つをタップして古い順に並べ替えてください。',
    earliest: '最古',
    latest: '最新',
    lockBtn: '順番を確定',
    perfectLabel: 'パーフェクト！',
    partialLabel: (c, t) => `${c}/${t} 正解`,
    nextCard: '次のカード',
    moveUp: '上へ',
    moveDown: '下へ',
  },
  ko: {
    badge: '타임라인 챌린지',
    instruction: '드래그하거나 두 항목을 탭해 오래된 순으로 정렬하세요.',
    earliest: '가장 오래됨',
    latest: '가장 최근',
    lockBtn: '순서 확정',
    perfectLabel: '완벽한 연대기!',
    partialLabel: (c, t) => `${c}/${t} 일치`,
    nextCard: '다음 카드',
    moveUp: '위로',
    moveDown: '아래로',
  },
  ar: {
    badge: 'تحدي التسلسل الزمني',
    instruction: 'اسحب أو انقر على حدثين للتبديل من الأقدم إلى الأحدث.',
    earliest: 'الأقدم',
    latest: 'الأحدث',
    lockBtn: 'تأكيد الترتيب',
    perfectLabel: 'تسلسل زمني مثالي!',
    partialLabel: (c, t) => `${c}/${t} في مكانها`,
    nextCard: 'التالي',
    moveUp: 'أعلى',
    moveDown: 'أسفل',
  },
  ru: {
    badge: 'ХРОНОЛОГИЯ',
    instruction: 'Перетащите или нажмите на два события, чтобы выстроить от раннего к позднему.',
    earliest: 'Раньше',
    latest: 'Позже',
    lockBtn: 'Подтвердить порядок',
    perfectLabel: 'Идеальная хронология!',
    partialLabel: (c, t) => `${c}/${t} верно`,
    nextCard: 'Следующая карточка',
    moveUp: 'Вверх',
    moveDown: 'Вниз',
  },
  zh: {
    badge: '时间线挑战',
    instruction: '拖动或点击两项交换顺序（从最早到最新）。',
    earliest: '最早',
    latest: '最新',
    lockBtn: '锁定顺序',
    perfectLabel: '完美排序！',
    partialLabel: (c, t) => `${c}/${t} 顺序正确`,
    nextCard: '下一张卡片',
    moveUp: '上移',
    moveDown: '下移',
  },
};

function parseChronologicalYear(rawYear: string): number {
  const clean = String(rawYear || '').trim();
  const isBce = /\b(bce|bc|mö|m\.ö\.|av\.\s*j\.-c\.)\b/i.test(clean) || clean.startsWith('-');
  const numMatch = /-?\d+(?:[.,]\d+)?/.exec(clean.replace(/\s+/g, ''));
  if (!numMatch) return 0;
  const num = Number(numMatch[0].replace(',', '.'));
  if (!Number.isFinite(num)) return 0;
  return isBce ? -Math.abs(num) : num;
}

export function resolveLocalizedTimelineEvent(
  ev: TimelineEventItem,
  uiLang: Language
): { title: string; detail?: string } {
  const preferredTitle = uiLang === 'tr' ? ev.title_tr : ev.title_en;
  const fallbackTitle = uiLang === 'tr' ? ev.title_en : ev.title_tr;
  const title =
    (typeof preferredTitle === 'string' && preferredTitle.trim()) ||
    (typeof ev.title === 'string' && ev.title.trim()) ||
    (typeof fallbackTitle === 'string' && fallbackTitle.trim()) ||
    '';

  const preferredDetail = uiLang === 'tr' ? ev.detail_tr : ev.detail_en;
  const fallbackDetail = uiLang === 'tr' ? ev.detail_en : ev.detail_tr;
  const detail =
    (typeof preferredDetail === 'string' && preferredDetail.trim()) ||
    (typeof ev.detail === 'string' && ev.detail.trim()) ||
    (typeof fallbackDetail === 'string' && fallbackDetail.trim()) ||
    undefined;

  return { title, ...(detail ? { detail } : {}) };
}

export function buildInitialShuffledEvents(
  fact: ClientFactCard,
  lang: EnabledLanguageCode | Language = 'tr'
): { sorted: IndexedTimelineEvent[]; initial: IndexedTimelineEvent[] } {
  const langCode = normalizeEnabledLanguage(lang) ?? 'tr';
  const uiLang: Language = langCode === 'tr' ? 'tr' : 'en';
  const localized = resolveClientFactContent(fact, langCode);
  const titleText = typeof localized.title === 'string' ? localized.title : '';
  const factTextSnippet =
    typeof localized.factText === 'string' ? localized.factText.slice(0, 64) : '';
  const deepDiveSnippet =
    typeof localized.deepDiveDetail === 'string' ? localized.deepDiveDetail.slice(0, 64) : '';

  const rawList = Array.isArray(fact.timelineEvents) ? fact.timelineEvents.slice(0, 3) : [];
  const sourceEvents: TimelineEventItem[] =
    rawList.length >= 3
      ? rawList
      : [
          ...rawList,
          ...(rawList.length === 0
            ? [
                { year: '1903', title: titleText },
                { year: '1969', title: factTextSnippet },
                { year: '2024', title: deepDiveSnippet || titleText },
              ]
            : []),
        ].slice(0, 3);

  const indexed: IndexedTimelineEvent[] = sourceEvents.map((ev, idx) => {
    const localized = resolveLocalizedTimelineEvent(ev, uiLang);
    const sortYear =
      typeof ev.sortYear === 'number' && Number.isFinite(ev.sortYear)
        ? ev.sortYear
        : parseChronologicalYear(ev.year);
    return {
      ...ev,
      title: localized.title || ev.title,
      detail: localized.detail,
      _key: `${fact.id}-ev-${idx}`,
      sortYear,
    };
  });

  const sorted = [...indexed].sort((a, b) => a.sortYear - b.sortYear);
  const initial = [...sorted];
  const rng = mulberry32(hashSeedString(`timeline:${fact.id}`));

  if (initial.length >= 2) {
    // Deterministic Fisher-Yates shuffle, rotating if shuffle happened to stay sorted
    for (let i = initial.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = initial[i];
      initial[i] = initial[j];
      initial[j] = tmp;
    }
    const stillSorted = initial.every((ev, idx) => ev._key === sorted[idx]._key);
    if (stillSorted) {
      const first = initial.shift();
      if (first) initial.push(first);
    }
  }

  return { sorted, initial };
}

const TimelineSlide = React.memo(function TimelineSlide({
  fact,
  lang = 'tr',
  isActive = true,
  cookieBannerVisible = false,
  onComplete,
  onEarnXp,
  onNextSlide,
  onButtonPop,
  onSuccessSound,
  onWrongSound,
}: TimelineSlideProps) {
  const langCode = normalizeEnabledLanguage(lang) ?? 'tr';
  const uiLang: Language = langCode === 'tr' ? 'tr' : 'en';
  const copy = TIMELINE_COPY[langCode] ?? TIMELINE_COPY.en;
  const dir = getLanguageMeta(langCode)?.dir ?? 'ltr';
  const catMeta = getCategoryMeta(fact.category);
  const reduced = useReducedMotion() === true;
  const localizedFact = useMemo(
    () => resolveClientFactContent(fact, langCode),
    [fact, langCode]
  );

  const { sorted, initial } = useMemo(
    () => buildInitialShuffledEvents(fact, langCode),
    [fact, langCode]
  );

  const [ordered, setOrdered] = useState<IndexedTimelineEvent[]>(initial);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    setOrdered(initial);
    setSelectedKey(null);
    setLocked(false);
  }, [fact.id, initial]);

  const swapIndices = (idxA: number, idxB: number) => {
    if (locked || idxA === idxB || idxA < 0 || idxB < 0) return;
    if (idxA >= ordered.length || idxB >= ordered.length) return;
    vibrateTap(8);
    onButtonPop?.();
    setOrdered((prev) => {
      const next = [...prev];
      const tmp = next[idxA];
      next[idxA] = next[idxB];
      next[idxB] = tmp;
      return next;
    });
    setSelectedKey(null);
  };

  const handleCardTap = (key: string) => {
    if (locked) return;
    if (!selectedKey) {
      vibrateTap(6);
      setSelectedKey(key);
      return;
    }
    if (selectedKey === key) {
      setSelectedKey(null);
      return;
    }
    const idxA = ordered.findIndex((item) => item._key === selectedKey);
    const idxB = ordered.findIndex((item) => item._key === key);
    swapIndices(idxA, idxB);
  };

  const handleLock = () => {
    if (locked) return;
    onButtonPop?.();
    setSelectedKey(null);
    setLocked(true);

    const correctCount = ordered.filter(
      (item, idx) => item._key === sorted[idx]?._key
    ).length;
    const isPerfect = correctCount === sorted.length;
    const xpAwarded = isPerfect ? 25 : correctCount >= 1 ? 15 : 10;

    if (isPerfect) {
      vibrateSuccess();
      onSuccessSound?.();
    } else {
      vibrateTap(15);
      onWrongSound?.();
    }

    onEarnXp?.(xpAwarded, 'timeline');
    onComplete?.({
      factId: fact.id,
      correctCount,
      total: sorted.length,
      isPerfect,
      xpAwarded,
    });

    void trackEvent(getFactPrimarySlug(fact), fact.category, 'quiz_answer', {
      cardType: 'timeline',
      correctCount,
      total: sorted.length,
      correct: isPerfect,
      award_xp: isPerfect,
    });
  };

  const correctCount = locked
    ? ordered.filter((item, idx) => item._key === sorted[idx]?._key).length
    : 0;
  const isPerfect = locked && correctCount === sorted.length;
  const xpEarned = isPerfect ? 25 : correctCount >= 1 ? 15 : 10;

  return (
    <div
      dir={dir}
      data-testid="timeline-slide"
      data-fact-id={fact.id}
      className="relative flex h-full min-h-full w-full shrink-0 flex-col justify-center overflow-hidden bg-cik-bg text-cik-text select-none"
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden bg-cik-pink">
        <CategoryMotionArt
          variant="hero"
          factId={fact.id}
          sketchType={fact.sketchType}
          category={fact.category}
          accentColor={fact.accentColor}
          iconName={fact.iconName}
          emoji={fact.emoji ?? catMeta.emoji}
          lang={langCode}
          isActive={isActive}
          topicText={localizedFact.title}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-cik-bg/75 via-cik-bg/65 to-cik-bg/95" />
      </div>

      <div
        className={`relative z-content mx-auto flex w-full max-w-lg flex-col gap-3 px-4 pt-14 lg:pt-5 ${
          cookieBannerVisible
            ? 'pb-[calc(6rem+env(safe-area-inset-bottom)+64px)] md:pb-6'
            : 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6'
        }`}
      >
        <div className="rounded-sticker border border-cik-line bg-cik-bg-elevated/95 p-5 shadow-e3 backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-3 py-1 text-cik-cta">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{copy.badge}</span>
            </span>
            <span className="cik-caption-2 rounded-pill border border-cik-line bg-cik-surface-2 px-2.5 py-1 text-cik-text-2">
              {catMeta.emoji} {catMeta.label[langCode] ?? catMeta.label[uiLang]}
            </span>
          </div>

          <h2 className="cik-title-3 mt-3 text-cik-text">{localizedFact.title}</h2>
          <p className="cik-caption-1 mt-1 text-cik-text-2">{copy.instruction}</p>

          <div className="mt-3 flex items-center justify-between text-cik-text-3">
            <span className="cik-caption-2 uppercase tracking-wider">{copy.earliest}</span>
            <span className="cik-caption-2 uppercase tracking-wider">{copy.latest}</span>
          </div>

          <Reorder.Group
            axis="y"
            values={ordered}
            onReorder={(nextOrder) => {
              if (locked) return;
              setOrdered(nextOrder);
            }}
            className="mt-2 flex flex-col gap-2.5"
          >
            {ordered.map((item, idx) => {
              const isSelected = selectedKey === item._key;
              const trueRank = sorted.findIndex((s) => s._key === item._key) + 1;
              const isRightPlace = locked && trueRank === idx + 1;

              return (
                <Reorder.Item
                  key={item._key}
                  value={item}
                  dragListener={!locked}
                  onPointerDown={(e: React.PointerEvent<HTMLLIElement>) => e.stopPropagation()}
                  onClick={() => handleCardTap(item._key)}
                  data-testid={`timeline-item-${idx}`}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-cik-md border p-3 transition ${
                    locked
                      ? isRightPlace
                        ? 'border-cik-mint-text/30 bg-cik-mint text-cik-mint-text'
                        : 'border-cik-rose-text/30 bg-cik-rose text-cik-rose-text'
                      : isSelected
                        ? 'border-cik-cta bg-cik-pink text-cik-text ring-2 ring-cik-cta/50'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text hover:border-cik-cta/50'
                  }`}
                >
                  {!locked ? (
                    <span
                      className="touch-none text-cik-text-3"
                      aria-hidden="true"
                    >
                      <GripVertical className="h-4 w-4 shrink-0" />
                    </span>
                  ) : isRightPlace ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="cik-caption-2 cik-tabular rounded-pill bg-cik-surface px-2 py-0.5 text-cik-text">
                        {locked ? item.year : `#${idx + 1}`}
                      </span>
                      {locked && !isRightPlace && (
                        <span className="cik-caption-2 opacity-80">(#{trueRank})</span>
                      )}
                    </div>
                    <p className="cik-footnote mt-1 leading-snug">{item.title}</p>
                    {locked && item.detail && (
                      <p className="cik-caption-2 mt-1 opacity-85">{item.detail}</p>
                    )}
                  </div>

                  {!locked && (
                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="button"
                        aria-label={copy.moveUp}
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          swapIndices(idx, idx - 1);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-cik-sm border border-cik-line bg-cik-surface text-cik-text disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={copy.moveDown}
                        disabled={idx === ordered.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          swapIndices(idx, idx + 1);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-cik-sm border border-cik-line bg-cik-surface text-cik-text disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </Reorder.Item>
              );
            })}
          </Reorder.Group>

          {!locked ? (
            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              transition={pressTransition(reduced)}
              data-testid="timeline-lock-btn"
              onClick={(e) => {
                e.stopPropagation();
                handleLock();
              }}
              className="cik-headline mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-cik-cta px-6 text-cik-on-cta shadow-sticker"
            >
              {copy.lockBtn}
            </motion.button>
          ) : (
            <motion.div
              data-testid="timeline-result-banner"
              role="status"
              aria-live="polite"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reduced ? { duration: 0.15 } : motionSpring.reveal}
              className="mt-4 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-cik-md border border-cik-line bg-cik-surface-2 px-3.5 py-2.5">
                <span className="cik-footnote font-bold text-cik-text">
                  {isPerfect
                    ? copy.perfectLabel
                    : copy.partialLabel(correctCount, sorted.length)}
                </span>
                <span className="cik-caption-1 cik-tabular inline-flex items-center gap-1 rounded-pill bg-cik-butter px-2.5 py-1 text-cik-butter-text">
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />+{xpEarned} XP
                </span>
              </div>

              {onNextSlide && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNextSlide();
                  }}
                  className="cik-headline inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-cik-on-cta shadow-sticker"
                >
                  <span>{copy.nextCard}</span>
                  <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
});

export default TimelineSlide;
