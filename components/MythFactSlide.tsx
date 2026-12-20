'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import {
  ArrowDown,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Share,
  Sparkles,
  XCircle,
} from 'lucide-react';
import CardMediaStage from '@/components/CardMediaStage';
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
import type { FactCard, MythFactPayload } from '@/types/fact';

type ClientFactCard = FeedFactCard | FactCard;
import { getFactPrimarySlug } from '@/utils/factsData';
import { vibrateSuccess, vibrateTap } from '@/utils/haptics';
import { safeExternalHref } from '@/utils/phoneticDisplay';

export interface MythFactAnswerResult {
  factId: string;
  choice: 'myth' | 'fact';
  verdict: 'myth' | 'fact' | 'nuanced';
  correct: boolean;
  xpAwarded: number;
}

interface MythFactSlideProps {
  fact: ClientFactCard;
  lang?: Language | string;
  isActive?: boolean;
  isFavorite?: boolean;
  cookieBannerVisible?: boolean;
  onAnswer?: (result: MythFactAnswerResult) => void;
  onEarnXp?: (xp: number, source?: string) => void;
  onNextSlide?: () => void;
  onToggleFavorite?: (fact: ClientFactCard) => void;
  onOpenShare?: (fact: ClientFactCard) => void;
  onButtonPop?: () => void;
  onSuccessSound?: () => void;
  onWrongSound?: () => void;
}

interface MythCopy {
  badge: string;
  mythLabel: string;
  factLabel: string;
  swipeHint: string;
  correctTitle: string;
  wrongTitle: string;
  verdictMyth: string;
  verdictFact: string;
  verdictNuanced: string;
  nextCard: string;
  openSource: string;
}

const MYTH_COPY: Record<EnabledLanguageCode, MythCopy> = {
  tr: {
    badge: 'EFSANE Mİ, GERÇEK Mİ?',
    mythLabel: 'Efsane',
    factLabel: 'Gerçek',
    swipeHint: 'Sola kaydır: Efsane · Sağa kaydır: Gerçek',
    correctTitle: 'Doğru bildin!',
    wrongTitle: 'Tam tersi!',
    verdictMyth: 'Bu yaygın bir efsane',
    verdictFact: 'Bu bilimsel bir gerçek',
    verdictNuanced: 'Nüanslı gerçek',
    nextCard: 'Sonraki Karta Geç',
    openSource: 'Kaynağı aç',
  },
  en: {
    badge: 'MYTH OR FACT?',
    mythLabel: 'Myth',
    factLabel: 'Fact',
    swipeHint: 'Swipe left: Myth · Swipe right: Fact',
    correctTitle: 'Spot on!',
    wrongTitle: 'Not quite!',
    verdictMyth: 'This is a common myth',
    verdictFact: 'This is a verified fact',
    verdictNuanced: 'Nuanced truth',
    nextCard: 'Next Card',
    openSource: 'Open source',
  },
  es: {
    badge: '¿MITO O REALIDAD?',
    mythLabel: 'Mito',
    factLabel: 'Realidad',
    swipeHint: 'Izquierda: Mito · Derecha: Realidad',
    correctTitle: '¡Acertaste!',
    wrongTitle: '¡Casi!',
    verdictMyth: 'Es un mito común',
    verdictFact: 'Es un hecho verificado',
    verdictNuanced: 'Verdad matizada',
    nextCard: 'Siguiente',
    openSource: 'Ver fuente',
  },
  de: {
    badge: 'MYTHOS ODER FAKT?',
    mythLabel: 'Mythos',
    factLabel: 'Fakt',
    swipeHint: 'Links: Mythos · Rechts: Fakt',
    correctTitle: 'Richtig erkannt!',
    wrongTitle: 'Knapp daneben!',
    verdictMyth: 'Das ist ein Mythos',
    verdictFact: 'Das ist ein Fakt',
    verdictNuanced: 'Differenzierte Wahrheit',
    nextCard: 'Nächste Karte',
    openSource: 'Quelle öffnen',
  },
  fr: {
    badge: 'MYTHE OU RÉALITÉ ?',
    mythLabel: 'Mythe',
    factLabel: 'Réalité',
    swipeHint: 'Gauche : Mythe · Droite : Réalité',
    correctTitle: 'Bien vu !',
    wrongTitle: 'Pas tout à fait !',
    verdictMyth: 'C’est un mythe courant',
    verdictFact: 'C’est un fait vérifié',
    verdictNuanced: 'Vérité nuancée',
    nextCard: 'Carte suivante',
    openSource: 'Voir la source',
  },
  it: {
    badge: 'MITO O REALTÀ?',
    mythLabel: 'Mito',
    factLabel: 'Realtà',
    swipeHint: 'Sinistra: Mito · Destra: Realtà',
    correctTitle: 'Esatto!',
    wrongTitle: 'Quasi!',
    verdictMyth: 'È un mito comune',
    verdictFact: 'È un fatto verificato',
    verdictNuanced: 'Verità sfumata',
    nextCard: 'Prossima scheda',
    openSource: 'Apri fonte',
  },
  pt: {
    badge: 'MITO OU FATO?',
    mythLabel: 'Mito',
    factLabel: 'Fato',
    swipeHint: 'Esquerda: Mito · Direita: Fato',
    correctTitle: 'Acertou!',
    wrongTitle: 'Quase lá!',
    verdictMyth: 'Isso é um mito comum',
    verdictFact: 'Isso é um fato verificado',
    verdictNuanced: 'Verdade com nuances',
    nextCard: 'Próximo card',
    openSource: 'Abrir fonte',
  },
  ja: {
    badge: '都市伝説？それとも事実？',
    mythLabel: 'ウソ (神話)',
    factLabel: 'ホント (事実)',
    swipeHint: '左スワイプ: ウソ · 右スワイプ: ホント',
    correctTitle: '正解！',
    wrongTitle: 'おしい！',
    verdictMyth: 'よくある誤解です',
    verdictFact: '検証済みの事実です',
    verdictNuanced: '条件付きの事実',
    nextCard: '次のカードへ',
    openSource: '出典を開く',
  },
  ko: {
    badge: '속설일까, 사실일까?',
    mythLabel: '속설',
    factLabel: '사실',
    swipeHint: '왼쪽: 속설 · 오른쪽: 사실',
    correctTitle: '정답입니다!',
    wrongTitle: '아쉬워요!',
    verdictMyth: '흔한 속설입니다',
    verdictFact: '검증된 사실입니다',
    verdictNuanced: '맥락이 필요한 사실',
    nextCard: '다음 카드',
    openSource: '출처 열기',
  },
  ar: {
    badge: 'خرافة أم حقيقة؟',
    mythLabel: 'خرافة',
    factLabel: 'حقيقة',
    swipeHint: 'اسحب يساراً: خرافة · يميناً: حقيقة',
    correctTitle: 'إجابة صحيحة!',
    wrongTitle: 'ليس تماماً!',
    verdictMyth: 'هذه خرافة شائعة',
    verdictFact: 'هذه حقيقة علمية',
    verdictNuanced: 'حقيقة نسبية',
    nextCard: 'البطاقة التالية',
    openSource: 'افتح المصدر',
  },
  ru: {
    badge: 'МИФ ИЛИ ФАКТ?',
    mythLabel: 'Миф',
    factLabel: 'Факт',
    swipeHint: 'Влево: Миф · Вправо: Факт',
    correctTitle: 'Верно!',
    wrongTitle: 'Почти!',
    verdictMyth: 'Это распространённый миф',
    verdictFact: 'Это проверенный факт',
    verdictNuanced: 'Уточнённый факт',
    nextCard: 'Следующая карточка',
    openSource: 'Источник',
  },
  zh: {
    badge: '迷思还是事实？',
    mythLabel: '迷思',
    factLabel: '事实',
    swipeHint: '左滑：迷思 · 右滑：事实',
    correctTitle: '答对了！',
    wrongTitle: '差一点！',
    verdictMyth: '这是一个常见误区',
    verdictFact: '这是经过验证的事实',
    verdictNuanced: '有条件的事实',
    nextCard: '下一张卡片',
    openSource: '查看来源',
  },
};

export function resolveMythPayload(fact: ClientFactCard, code: EnabledLanguageCode): {
  claim: string;
  verdict: 'myth' | 'fact' | 'nuanced';
  explanation: string;
} {
  const localized = resolveClientFactContent(fact, code);
  const translated = fact.translations?.[code];
  const raw = (fact.mythFact ?? {}) as Partial<MythFactPayload>;

  const rawVerdict = typeof raw.verdict === 'string' ? raw.verdict.trim().toLowerCase() : 'myth';
  const verdict: 'myth' | 'fact' | 'nuanced' =
    rawVerdict === 'fact' || rawVerdict === 'true'
      ? 'fact'
      : rawVerdict === 'nuanced'
        ? 'nuanced'
        : 'myth';

  const localizedClaim = code === 'tr' ? raw.claim_tr : raw.claim_en;
  const fallbackClaim = code === 'tr' ? raw.claim_en : raw.claim_tr;
  const claim =
    (typeof localizedClaim === 'string' && localizedClaim.trim()) ||
    (typeof raw.claim === 'string' && raw.claim.trim()) ||
    (typeof fallbackClaim === 'string' && fallbackClaim.trim()) ||
    translated?.title ||
    localized.title ||
    '';

  const localizedExplanation = code === 'tr' ? raw.explanation_tr : raw.explanation_en;
  const fallbackExplanation = code === 'tr' ? raw.explanation_en : raw.explanation_tr;
  const explanation =
    (typeof localizedExplanation === 'string' && localizedExplanation.trim()) ||
    (typeof raw.explanation === 'string' && raw.explanation.trim()) ||
    (typeof fallbackExplanation === 'string' && fallbackExplanation.trim()) ||
    translated?.deepDiveDetail ||
    localized.deepDiveDetail ||
    localized.factText ||
    '';

  return { claim, verdict, explanation };
}

const MythFactSlide = React.memo(function MythFactSlide({
  fact,
  lang = 'tr',
  isActive = true,
  isFavorite = false,
  cookieBannerVisible = false,
  onAnswer,
  onEarnXp,
  onNextSlide,
  onToggleFavorite,
  onOpenShare,
  onButtonPop,
  onSuccessSound,
  onWrongSound,
}: MythFactSlideProps) {
  const langCode = normalizeEnabledLanguage(lang) ?? 'tr';
  const uiLang: Language = langCode === 'tr' ? 'tr' : 'en';
  const copy = MYTH_COPY[langCode] ?? MYTH_COPY.en;
  const dir = getLanguageMeta(langCode)?.dir ?? 'ltr';
  const catMeta = getCategoryMeta(fact.category);
  const reduced = useReducedMotion() === true;
  const localizedFact = useMemo(
    () => resolveClientFactContent(fact, langCode),
    [fact, langCode]
  );

  const payload = useMemo(() => resolveMythPayload(fact, langCode), [fact, langCode]);
  const [choice, setChoice] = useState<'myth' | 'fact' | null>(null);
  const [exitDirection, setExitDirection] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    setChoice(null);
    setExitDirection(null);
  }, [fact.id]);

  const dragX = useMotionValue(0);
  const cardRotate = useTransform(dragX, [-180, 0, 180], [-10, 0, 10]);
  const mythStampOpacity = useTransform(dragX, [-110, -25, 0], [1, 0.3, 0]);
  const factStampOpacity = useTransform(dragX, [0, 25, 110], [0, 0.3, 1]);

  const submitChoice = (picked: 'myth' | 'fact') => {
    if (choice !== null) return;
    onButtonPop?.();
    const isCorrect =
      payload.verdict === 'nuanced' ? true : picked === payload.verdict;
    const xpAwarded = isCorrect ? 20 : 10;

    setExitDirection(picked === 'myth' ? 'left' : 'right');
    setChoice(picked);

    if (isCorrect) {
      vibrateSuccess();
      onSuccessSound?.();
    } else {
      vibrateTap(18);
      onWrongSound?.();
    }

    onEarnXp?.(xpAwarded, 'myth_fact');
    onAnswer?.({
      factId: fact.id,
      choice: picked,
      verdict: payload.verdict,
      correct: isCorrect,
      xpAwarded,
    });

    void trackEvent(getFactPrimarySlug(fact), fact.category, 'quiz_answer', {
      cardType: 'myth_fact',
      choice: picked,
      verdict: payload.verdict,
      correct: isCorrect,
      award_xp: isCorrect,
    });
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (choice !== null) return;
    if (info.offset.x <= -75 || info.velocity.x <= -380) {
      submitChoice('myth');
    } else if (info.offset.x >= 75 || info.velocity.x >= 380) {
      submitChoice('fact');
    }
  };

  const isCorrect =
    choice !== null && (payload.verdict === 'nuanced' || choice === payload.verdict);
  const sourceUrl = safeExternalHref(localizedFact.sourceUrl || fact.sourceUrl);
  const sourceName =
    localizedFact.sourceName || fact.sourceName || localizedFact.sourceHint || '';

  return (
    <div
      dir={dir}
      data-testid="myth-fact-slide"
      data-fact-id={fact.id}
      tabIndex={0}
      onKeyDown={(e) => {
        if (choice !== null) return;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          submitChoice('myth');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          submitChoice('fact');
        }
      }}
      className="relative flex h-full min-h-full w-full shrink-0 flex-col justify-between overflow-hidden bg-cik-bg text-cik-text select-none focus:outline-none"
    >
      {/* Background stage */}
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
          showMotionControl={!fact.gifUrl}
          topicText={payload.claim}
        />
        {fact.gifUrl && (
          <CardMediaStage
            url={fact.gifUrl}
            posterUrl={fact.posterUrl}
            mediaType={fact.mediaType}
            mediaSource={fact.mediaSource}
            isActive={isActive}
            title={payload.claim}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-cik-bg/65 via-cik-bg/40 to-cik-bg/95" />
      </div>

      {/* Main interactive stage */}
      <div
        className={`relative z-content mx-auto flex h-full w-full max-w-lg flex-col justify-center gap-4 px-4 pt-14 lg:pt-6 ${
          cookieBannerVisible
            ? 'pb-[calc(6rem+env(safe-area-inset-bottom)+64px)] md:pb-6'
            : 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6'
        }`}
      >
        {/* Top Meta Bar */}
        <div className="flex items-center justify-between gap-2">
          <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-pill border border-cik-line bg-cik-bg-elevated/90 px-3 py-1 text-cik-text shadow-e1 backdrop-blur-md">
            <span>{catMeta.emoji}</span>
            <span>{catMeta.label[langCode] ?? catMeta.label[uiLang]}</span>
          </span>

          <div className="flex items-center gap-1.5">
            {onToggleFavorite && (
              <button
                type="button"
                aria-label="Save"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(fact);
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-pill border border-cik-line shadow-e1 backdrop-blur-md ${
                  isFavorite
                    ? 'bg-cik-butter text-cik-butter-text'
                    : 'bg-cik-bg-elevated/90 text-cik-text'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}
            {onOpenShare && (
              <button
                type="button"
                aria-label="Share"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenShare(fact);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-pill border border-cik-line bg-cik-bg-elevated/90 text-cik-text shadow-e1 backdrop-blur-md"
              >
                <Share className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Swipeable Card */}
        {choice === null ? (
          <motion.div
            data-testid="myth-fact-swipe-card"
            drag={reduced ? false : 'x'}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.45}
            style={reduced ? undefined : { x: dragX, rotate: cardRotate }}
            onDragEnd={handleDragEnd}
            onPointerDown={(e) => e.stopPropagation()}
            whileDrag={{ cursor: 'grabbing' }}
            className="relative cursor-grab touch-pan-y rounded-sticker border-2 border-cik-line bg-cik-bg-elevated/95 p-6 shadow-e3 backdrop-blur-xl"
          >
            {/* Dynamic Swipe Stamps */}
            {!reduced && (
              <>
                <motion.span
                  style={{ opacity: mythStampOpacity }}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 right-4 -rotate-6 rounded-cik-sm border-2 border-cik-rose-text bg-cik-rose px-3 py-1 text-xs font-black uppercase tracking-wider text-cik-rose-text"
                >
                  {copy.mythLabel}
                </motion.span>
                <motion.span
                  style={{ opacity: factStampOpacity }}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 left-4 rotate-6 rounded-cik-sm border-2 border-cik-mint-text bg-cik-mint px-3 py-1 text-xs font-black uppercase tracking-wider text-cik-mint-text"
                >
                  {copy.factLabel}
                </motion.span>
              </>
            )}

            <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-3 py-1 text-cik-cta">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{copy.badge}</span>
            </span>

            <h2 className="cik-title-2 mt-4 text-cik-text">{payload.claim}</h2>
            <p className="cik-caption-1 mt-4 text-cik-text-2">{copy.swipeHint}</p>
          </motion.div>
        ) : (
          <motion.div
            data-testid="myth-fact-reveal"
            role="status"
            aria-live="polite"
            initial={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, x: exitDirection === 'left' ? -24 : 24, scale: 0.96 }
            }
            animate={{ opacity: 1, x: 0, scale: 1 }}
            transition={reduced ? { duration: 0.15 } : motionSpring.reveal}
            className="rounded-sticker border-2 border-cik-line bg-cik-bg-elevated/95 p-6 shadow-e3 backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`cik-footnote inline-flex items-center gap-1.5 rounded-pill px-3 py-1 ${
                  isCorrect
                    ? 'bg-cik-mint text-cik-mint-text'
                    : 'bg-cik-rose text-cik-rose-text'
                }`}
              >
                {isCorrect ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{isCorrect ? copy.correctTitle : copy.wrongTitle}</span>
              </span>

              <span className="cik-caption-1 cik-tabular inline-flex items-center gap-1 rounded-pill bg-cik-butter px-2.5 py-1 text-cik-butter-text">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />+
                {isCorrect ? 20 : 10} XP
              </span>
            </div>

            <p className="cik-headline mt-3 text-cik-cta">
              {payload.verdict === 'fact'
                ? copy.verdictFact
                : payload.verdict === 'nuanced'
                  ? copy.verdictNuanced
                  : copy.verdictMyth}
            </p>
            <p className="cik-body mt-2 text-cik-text">{payload.explanation}</p>

            {sourceName && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-cik-line pt-3">
                <span className="cik-caption-2 text-cik-text-2">{sourceName}</span>
                {sourceUrl && (
                  <a
                    href={sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cik-caption-1 inline-flex items-center gap-1 text-cik-cta underline"
                  >
                    <span>{copy.openSource}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* Accessible Myth / Fact Choice Buttons OR Next CTA */}
        {choice === null ? (
          <div className="grid grid-cols-2 gap-3">
            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              transition={pressTransition(reduced)}
              data-testid="myth-btn"
              onClick={(e) => {
                e.stopPropagation();
                submitChoice('myth');
              }}
              className="cik-headline flex min-h-12 items-center justify-center gap-2 rounded-pill border-2 border-cik-rose-text/30 bg-cik-rose px-4 text-cik-rose-text shadow-e1 transition hover:brightness-95"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.mythLabel}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              transition={pressTransition(reduced)}
              data-testid="fact-btn"
              onClick={(e) => {
                e.stopPropagation();
                submitChoice('fact');
              }}
              className="cik-headline flex min-h-12 items-center justify-center gap-2 rounded-pill border-2 border-cik-mint-text/30 bg-cik-mint px-4 text-cik-mint-text shadow-e1 transition hover:brightness-95"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.factLabel}</span>
            </motion.button>
          </div>
        ) : (
          onNextSlide && (
            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              transition={pressTransition(reduced)}
              data-testid="myth-fact-next-btn"
              onClick={(e) => {
                e.stopPropagation();
                onNextSlide();
              }}
              className="cik-headline inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-6 text-cik-on-cta shadow-sticker"
            >
              <span>{copy.nextCard}</span>
              <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            </motion.button>
          )
        )}
      </div>
    </div>
  );
});

export default MythFactSlide;
