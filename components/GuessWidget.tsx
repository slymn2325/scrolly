'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, HelpCircle, RotateCw, Sparkles, Target } from 'lucide-react';
import GuessBellCurve, { type GuessDistributionPayload } from '@/components/GuessBellCurve';
import { getSyncUiStrings } from '@/i18n/lazyLoader';
import { type Language, translations } from '@/i18n/translations';
import { formatValueWithUnit } from '@/lib/formatUnit';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { motionSpring, pressTransition } from '@/lib/motion';
import type { GuessChallenge } from '@/types/fact';
import { vibrateTap } from '@/utils/haptics';

export interface GuessAnswerDetails {
  userGuess: number | string;
  correctValue: number | string;
  accuracyPct: number;
}

interface GuessWidgetProps {
  factId: string;
  challenge: GuessChallenge;
  lang: Language;
  uiLang?: EnabledLanguageCode | string;
  hideFlipCta?: boolean;
  hideXpBadge?: boolean;
  compact?: boolean;
  textAlign?: 'left' | 'center';
  onGuessAnswered: (
    xpAwarded: number,
    isAccurate: boolean,
    details: GuessAnswerDetails
  ) => void;
  onGuessLocked?: (factId: string) => void;
  onRequestFlip: () => void;
  onButtonPop: () => void;
  initialAnsweredState?: {
    tier: 'spotOn' | 'close' | 'participated';
    earnedXp: number;
    accuracyPct: number;
    userGuess?: number;
  } | null;
}

const LOCK_GUESS_LABELS: Record<EnabledLanguageCode, string> = {
  tr: 'Tahmini kilitle',
  en: 'Lock guess',
  es: 'Fijar estimación',
  de: 'Schätzung sperren',
  fr: 'Valider l’estimation',
  it: 'Blocca stima',
  pt: 'Confirmar palpite',
  ja: '予想を確定',
  ko: '예측 확정',
  ar: 'تثبيت التخمين',
  ru: 'Зафиксировать',
  zh: '锁定猜测',
};

function clampStep(value: number, min: number, max: number, step: number): number {
  const snapped = Math.round(value / step) * step;
  const rounded = Number(snapped.toFixed(4));
  return Math.min(max, Math.max(min, rounded));
}

export default function GuessWidget({
  factId,
  challenge,
  lang,
  uiLang,
  hideFlipCta = false,
  hideXpBadge = false,
  compact = false,
  textAlign = 'left',
  onGuessAnswered,
  onGuessLocked,
  onRequestFlip,
  onButtonPop,
  initialAnsweredState = null,
}: GuessWidgetProps) {
  const activeUiLang: EnabledLanguageCode = normalizeEnabledLanguage(uiLang) ?? lang;
  const baseLang: Language = activeUiLang === 'tr' ? 'tr' : 'en';
  const t = getSyncUiStrings(activeUiLang) ?? translations[baseLang];
  const copy = t;
  const reduced = useReducedMotion() === true;

  const isSlider = challenge.type === 'slider';
  const minVal = challenge.min ?? 0;
  const maxVal = challenge.max ?? 100;
  const stepVal = challenge.step ?? 1;

  const initialSliderValue = useMemo(() => {
    const mid = (minVal + maxVal) / 2;
    return clampStep(mid, minVal, maxVal, stepVal);
  }, [minVal, maxVal, stepVal]);

  const [sliderValue, setSliderValue] = useState<number>(initialSliderValue);
  const [submitted, setSubmitted] = useState<boolean>(Boolean(initialAnsweredState));
  const [tier, setTier] = useState<'spotOn' | 'close' | 'participated' | null>(
    initialAnsweredState?.tier ?? null
  );
  const [earnedXp, setEarnedXp] = useState<number>(initialAnsweredState?.earnedXp ?? 0);
  const [accuracyPct, setAccuracyPct] = useState<number>(
    initialAnsweredState?.accuracyPct ?? 100
  );
  const [submittedGuessValue, setSubmittedGuessValue] = useState<number | null>(
    typeof initialAnsweredState?.userGuess === 'number' &&
      Number.isFinite(initialAnsweredState.userGuess)
      ? initialAnsweredState.userGuess
      : null
  );
  const [distribution, setDistribution] = useState<GuessDistributionPayload | null>(null);
  const [isPostingDistribution, setIsPostingDistribution] = useState<boolean>(false);
  const postAbortRef = useRef<AbortController | null>(null);
  const prevFactIdRef = useRef<string>(factId);

  useEffect(() => {
    return () => {
      postAbortRef.current?.abort();
      postAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const factChanged = prevFactIdRef.current !== factId;
    prevFactIdRef.current = factId;

    if (factChanged) {
      postAbortRef.current?.abort();
      postAbortRef.current = null;
      setIsPostingDistribution(false);
      setDistribution(null);
      setSliderValue(initialSliderValue);
    }

    if (initialAnsweredState) {
      setSubmitted(true);
      setTier(initialAnsweredState.tier);
      setEarnedXp(initialAnsweredState.earnedXp);
      setAccuracyPct(initialAnsweredState.accuracyPct);
      if (
        typeof initialAnsweredState.userGuess === 'number' &&
        Number.isFinite(initialAnsweredState.userGuess)
      ) {
        setSubmittedGuessValue(initialAnsweredState.userGuess);
      } else if (factChanged) {
        setSubmittedGuessValue(null);
      }
    } else {
      if (!factChanged) {
        setSliderValue(initialSliderValue);
        setDistribution(null);
      }
      setSubmitted(false);
      setTier(null);
      setEarnedXp(0);
      setAccuracyPct(100);
      setSubmittedGuessValue(null);
    }
  }, [factId, initialSliderValue, initialAnsweredState]);

  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const lockGuess = () => {
    if (submitted) return;
    vibrateTap(15);
    onButtonPop();

    const target = challenge.correctValue ?? initialSliderValue;
    const span = Math.max(1, maxVal - minVal);
    const diff = Math.abs(sliderValue - target);
    const spotOnTol = Math.max(stepVal * 0.5, span * 0.08);
    const closeTol = Math.max(stepVal * 1.5, span * 0.22);

    let nextTier: 'spotOn' | 'close' | 'participated' = 'participated';
    let xpAwarded = 10;
    let isAccurate = false;

    if (diff <= spotOnTol) {
      nextTier = 'spotOn';
      xpAwarded = 20;
      isAccurate = true;
    } else if (diff <= closeTol) {
      nextTier = 'close';
      xpAwarded = 15;
      isAccurate = true;
    }

    const computedAccuracyPct = Math.max(0, Math.min(100, Math.round((1 - diff / span) * 100)));

    setTier(nextTier);
    setEarnedXp(xpAwarded);
    setAccuracyPct(computedAccuracyPct);
    setSubmittedGuessValue(sliderValue);
    setSubmitted(true);
    onGuessLocked?.(factId);
    onGuessAnswered(xpAwarded, isAccurate, {
      userGuess: sliderValue,
      correctValue: target,
      accuracyPct: computedAccuracyPct,
    });

    if (typeof window !== 'undefined') {
      postAbortRef.current?.abort();
      const controller = new AbortController();
      postAbortRef.current = controller;
      setIsPostingDistribution(true);

      void fetch('/api/facts/guess-distribution', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          slug: factId,
          guess: sliderValue,
          min: minVal,
          max: maxVal,
          correctValue: target,
        }),
      })
        .then(async (res) => {
          if (controller.signal.aborted || postAbortRef.current !== controller) return;
          if (!res.ok) return;
          const json = (await res.json()) as GuessDistributionPayload;
          if (controller.signal.aborted || postAbortRef.current !== controller) return;
          if (json?.buckets && Array.isArray(json.buckets) && json.buckets.length > 0) {
            setDistribution(json);
          }
        })
        .catch(() => {
          // Bell curve cleanly falls back offline
        })
        .finally(() => {
          if (postAbortRef.current === controller) {
            postAbortRef.current = null;
            setIsPostingDistribution(false);
          }
        });
    }
  };

  const handleSliderSubmit = (e: React.MouseEvent) => {
    e.stopPropagation();
    lockGuess();
  };

  const handleBinaryPick = (e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    if (submitted) return;
    vibrateTap(15);
    onButtonPop();

    const correctIdx = challenge.correctOptionIndex ?? 0;
    const isCorrect = idx === correctIdx;
    const nextTier: 'spotOn' | 'participated' = isCorrect ? 'spotOn' : 'participated';
    const xpAwarded = isCorrect ? 20 : 10;
    const computedAccuracyPct = isCorrect ? 100 : 0;

    setTier(nextTier);
    setEarnedXp(xpAwarded);
    setAccuracyPct(computedAccuracyPct);
    setSubmitted(true);
    onGuessLocked?.(factId);
    onGuessAnswered(xpAwarded, isCorrect, {
      userGuess: challenge.options?.[idx] ?? idx,
      correctValue: challenge.options?.[correctIdx] ?? correctIdx,
      accuracyPct: computedAccuracyPct,
    });
  };

  const nudgeSlider = (direction: 1 | -1, steps: number) => {
    setSliderValue((current) => clampStep(current + direction * stepVal * steps, minVal, maxVal, stepVal));
  };

  const sliderValueText = formatValueWithUnit(sliderValue, challenge.unit, activeUiLang);
  const minLabelText = formatValueWithUnit(minVal, challenge.unit, activeUiLang);
  const maxLabelText = formatValueWithUnit(maxVal, challenge.unit, activeUiLang);
  const correctDisplay = isSlider
    ? formatValueWithUnit(challenge.correctValue ?? initialSliderValue, challenge.unit, activeUiLang)
    : challenge.options?.[challenge.correctOptionIndex ?? 0] ?? '';
  const valueIsLong = sliderValueText.length > 16;

  const rawTierMessage =
    tier === 'spotOn'
      ? t.guessSpotOn
      : tier === 'close'
        ? t.guessClose
        : t.guessParticipated;
  const tierMessage = rawTierMessage
    .replace(/\s*\(\s*\+\d+\s*XP\s*\)/gi, '')
    .replace(/\s*·?\s*\+\d+\s*XP/gi, '')
    .trim();

  const binaryOptions = (challenge.options ?? []).slice(0, 4);
  const accurate = tier === 'spotOn' || tier === 'close';

  return (
    <div
      data-testid="guess-widget"
      onClick={stop}
      onDoubleClick={stop}
      onPointerDown={stop}
      onTouchStart={stop}
      className={`pointer-events-auto w-full touch-pan-y rounded-cik-md border border-cik-line bg-cik-surface-2 text-cik-text shadow-e1 ${
        submitted ? 'p-2' : compact ? 'rounded-2xl p-2.5' : 'p-3'
      }`}
    >
      <style>{`
        .guess-range {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 44px;
          margin: 0;
          background: transparent;
          cursor: pointer;
        }
        .guess-range.guess-range-compact {
          height: 36px;
        }
        .guess-range:focus-visible {
          outline: 3px solid var(--cik-focus);
          outline-offset: 2px;
        }
        .guess-range::-webkit-slider-runnable-track {
          height: 5px;
          border-radius: 999px;
          background: var(--cik-line);
        }
        .guess-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          height: 28px;
          width: 28px;
          margin-top: -11.5px;
          border-radius: 999px;
          border: 2px solid var(--cik-bg-elevated);
          background: var(--cik-cta);
          box-shadow: var(--cik-e1);
        }
        .guess-range::-moz-range-track {
          height: 5px;
          border-radius: 999px;
          background: var(--cik-line);
          border: 0;
        }
        .guess-range::-moz-range-thumb {
          height: 28px;
          width: 28px;
          border-radius: 999px;
          border: 2px solid var(--cik-bg-elevated);
          background: var(--cik-cta);
          box-shadow: var(--cik-e1);
        }
      `}</style>
      <p
        className={`flex items-start gap-1.5 text-cik-text ${
          textAlign === 'center' || compact ? 'justify-center text-center' : 'text-left'
        } ${
          submitted ? 'mb-1 text-xs font-semibold leading-snug' : compact ? 'mb-1 text-xs font-semibold leading-snug' : 'cik-callout mb-2'
        }`}
      >
        {!compact && <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cik-text-2" aria-hidden="true" />}
        <span className={textAlign === 'center' || compact ? 'min-w-0 leading-snug' : 'min-w-0 flex-1 leading-snug'}>
          {challenge.prompt}
        </span>
      </p>

      {!submitted ? (
        isSlider ? (
          <div className={`flex flex-col ${compact ? 'gap-1' : 'gap-2'}`}>
            <p
              data-testid="guess-live-value"
              title={sliderValueText}
              className={`cik-tabular mx-auto max-w-full whitespace-nowrap truncate text-center ${
                compact
                  ? `font-extrabold text-cik-cta ${valueIsLong ? 'text-base' : 'text-lg leading-tight'}`
                  : `text-cik-text ${valueIsLong ? 'cik-title-3' : 'cik-title-2'}`
              }`}
            >
              {sliderValueText}
            </p>
            {compact ? (
              <div className="flex items-center gap-2">
                <span data-testid="guess-min" className="cik-footnote shrink-0 font-semibold text-cik-text-2">
                  {minLabelText}
                </span>
                <input
                  type="range"
                  min={minVal}
                  max={maxVal}
                  step={stepVal}
                  value={sliderValue}
                  aria-label={copy.guessSliderAriaLabel}
                  aria-valuemin={minVal}
                  aria-valuemax={maxVal}
                  aria-valuenow={sliderValue}
                  aria-valuetext={sliderValueText}
                  data-testid="guess-slider-input"
                  onClick={stop}
                  onDoubleClick={stop}
                  onPointerDown={stop}
                  onTouchStart={stop}
                  onKeyDown={(e) => {
                    if (
                      e.key !== 'ArrowLeft' &&
                      e.key !== 'ArrowRight' &&
                      e.key !== 'ArrowUp' &&
                      e.key !== 'ArrowDown'
                    ) {
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    const direction = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
                    nudgeSlider(direction, e.shiftKey ? 10 : 1);
                  }}
                  onChange={(e) => {
                    e.stopPropagation();
                    setSliderValue(clampStep(Number(e.target.value), minVal, maxVal, stepVal));
                  }}
                  className="guess-range guess-range-compact min-w-0 flex-1"
                />
                <span data-testid="guess-max" className="cik-footnote shrink-0 text-right font-semibold text-cik-text-2">
                  {maxLabelText}
                </span>
              </div>
            ) : (
              <>
                <input
                  type="range"
                  min={minVal}
                  max={maxVal}
                  step={stepVal}
                  value={sliderValue}
                  aria-label={copy.guessSliderAriaLabel}
                  aria-valuemin={minVal}
                  aria-valuemax={maxVal}
                  aria-valuenow={sliderValue}
                  aria-valuetext={sliderValueText}
                  data-testid="guess-slider-input"
                  onClick={stop}
                  onDoubleClick={stop}
                  onPointerDown={stop}
                  onTouchStart={stop}
                  onKeyDown={(e) => {
                    if (
                      e.key !== 'ArrowLeft' &&
                      e.key !== 'ArrowRight' &&
                      e.key !== 'ArrowUp' &&
                      e.key !== 'ArrowDown'
                    ) {
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    const direction = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
                    nudgeSlider(direction, e.shiftKey ? 10 : 1);
                  }}
                  onChange={(e) => {
                    e.stopPropagation();
                    setSliderValue(clampStep(Number(e.target.value), minVal, maxVal, stepVal));
                  }}
                  className="guess-range"
                />
                <div className="flex items-start justify-between gap-3">
                  <span data-testid="guess-min" className="cik-footnote min-w-0 truncate text-cik-text-2">
                    {minLabelText}
                  </span>
                  <span data-testid="guess-max" className="cik-footnote min-w-0 truncate text-right text-cik-text-2">
                    {maxLabelText}
                  </span>
                </div>
              </>
            )}

            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              transition={pressTransition(reduced)}
              data-testid="guess-submit-btn"
              onClick={handleSliderSubmit}
              onDoubleClick={stop}
              className={`cik-headline mx-auto flex items-center justify-center rounded-pill border border-white/15 bg-cik-cta px-5 text-cik-on-cta shadow-sticker transition hover:brightness-105 active:shadow-sticker-press ${
                compact ? 'mt-0.5 min-h-10 w-full text-[13px] font-semibold' : 'mt-1 min-h-11 min-w-[160px]'
              }`}
            >
              {LOCK_GUESS_LABELS[activeUiLang] ?? LOCK_GUESS_LABELS.en}
            </motion.button>
          </div>
        ) : (
          <div
            data-testid="guess-binary-grid"
            className={`grid grid-cols-1 ${compact ? 'gap-1.5' : 'gap-2'}`}
          >
            {binaryOptions.map((opt, idx) => (
              <motion.button
                key={`${factId}-opt-${idx}`}
                type="button"
                whileTap={reduced ? undefined : { scale: 0.96 }}
                transition={pressTransition(reduced)}
                data-testid={`guess-binary-${idx}`}
                onClick={(e) => handleBinaryPick(e, idx)}
                onDoubleClick={stop}
                className={`flex items-center justify-center rounded-cik-md border border-cik-line bg-cik-bg-elevated/95 px-3 text-center text-cik-text shadow-e1 transition hover:border-cik-cta/50 hover:bg-cik-surface ${
                  compact ? 'min-h-10 py-1.5 text-xs font-extrabold' : 'cik-headline min-h-11 py-2'
                }`}
              >
                <span>{opt}</span>
              </motion.button>
            ))}
          </div>
        )
      ) : (
        <div className="flex flex-col">
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            transition={reduced ? { duration: 0.15 } : motionSpring.reveal}
            data-testid="guess-result-banner"
            role="status"
            aria-live="polite"
            className={`flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-cik-md border px-2.5 py-1.5 ${
              accurate
                ? 'border-cik-mint-text/20 bg-cik-mint text-cik-mint-text'
                : 'border-cik-rose-text/20 bg-cik-rose text-cik-rose-text'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="cik-footnote flex flex-wrap items-center gap-1.5">
                {tier === 'spotOn' ? (
                  <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 leading-snug">{tierMessage}</span>
                {!hideXpBadge && (
                  <span className="cik-caption-2 cik-tabular inline-flex shrink-0 items-center gap-1 rounded-pill bg-cik-butter px-2 py-0.5 text-cik-butter-text">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />+{earnedXp} XP
                    {isSlider ? ` · ${activeUiLang === 'tr' ? `%${accuracyPct}` : `${accuracyPct}%`}` : ''}
                  </span>
                )}
              </div>
              <p className="cik-footnote mt-0.5">
                {t.guessReveal}: <span className="whitespace-nowrap font-extrabold">{correctDisplay}</span>
              </p>
            </div>

            {!hideFlipCta && (
              <button
                type="button"
                data-testid="guess-flip-cta-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestFlip();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={stop}
                className="cik-footnote inline-flex min-h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-pill border border-cik-line bg-cik-bg-elevated px-2.5 py-1 text-cik-text shadow-e1 transition hover:bg-cik-surface active:scale-[0.97] sm:min-h-8 sm:w-auto"
              >
                <RotateCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.guessFlipCta}</span>
              </button>
            )}
          </motion.div>

          {isSlider && (
            <GuessBellCurve
              slug={factId}
              min={minVal}
              max={maxVal}
              unit={challenge.unit}
              userGuess={submittedGuessValue}
              correctValue={challenge.correctValue ?? initialSliderValue}
              lang={activeUiLang}
              preloadedDistribution={distribution}
              skipFetch={isPostingDistribution}
            />
          )}
        </div>
      )}
    </div>
  );
}
