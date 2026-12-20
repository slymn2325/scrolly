'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronUp,
  Copy,
  MessageCircle,
  RotateCw,
  Share2,
  Target,
  Users,
} from 'lucide-react';
import GuessWidget, { type GuessAnswerDetails } from '@/components/GuessWidget';
import SpoilerRevealText from '@/components/SpoilerRevealText';
import { getCategoryMeta, type CategoryId, type Language } from '@/i18n/translations';
import type { FeedFactCard } from '@/lib/factProjection';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { DEVICE_ID_HEADER_NAME } from '@/lib/piiScrub';
import {
  buildDailyGuessShareText,
  computeDailyGuessPercentile,
  getDailyGuessDateIso,
  getDailyGuessNumber,
} from '@/lib/dailyGuess';
import { getOrCreateDeviceId, trackEvent } from '@/lib/telemetry';
import type { FactCard } from '@/types/fact';
import { getFactPrimarySlug, getFactUrl } from '@/utils/factsData';

interface DailyGuessCardProps {
  fact: FeedFactCard | FactCard;
  lang: Language;
  onGuessReward: (
    xpAwarded: number,
    isAccurate: boolean,
    category?: CategoryId,
    accuracyPct?: number
  ) => void;
  onButtonPop: () => void;
}

interface StoredDailyGuess {
  date: string;
  factId: string;
  tier: 'spotOn' | 'close' | 'participated';
  earnedXp: number;
  accuracyPct: number;
  topPct: number;
}

const DAILY_GUESS_STORAGE_KEY = 'scrolly_daily_guess_v1';

function readStoredDailyGuess(expectedDate: string, factId: string): StoredDailyGuess | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DAILY_GUESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDailyGuess>;
    if (
      parsed?.date === expectedDate &&
      parsed?.factId === factId &&
      typeof parsed?.accuracyPct === 'number' &&
      typeof parsed?.earnedXp === 'number' &&
      (parsed.tier === 'spotOn' || parsed.tier === 'close' || parsed.tier === 'participated')
    ) {
      return {
        date: expectedDate,
        factId,
        tier: parsed.tier,
        earnedXp: parsed.earnedXp,
        accuracyPct: parsed.accuracyPct,
        topPct: typeof parsed.topPct === 'number' ? parsed.topPct : 10,
      };
    }
  } catch {
    // Ignore storage read failures
  }
  return null;
}

function writeStoredDailyGuess(record: StoredDailyGuess): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DAILY_GUESS_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota failures
  }
}

export default function DailyGuessCard({
  fact,
  lang,
  onGuessReward,
  onButtonPop,
}: DailyGuessCardProps) {
  const isEn = lang === 'en';
  const dateIso = getDailyGuessDateIso();
  const puzzleNumber = getDailyGuessNumber(dateIso);
  const localized = resolveClientFactContent(fact, lang);
  const challenge = localized.guessChallenge;
  const catMeta = getCategoryMeta(fact.category);

  const [savedAttempt, setSavedAttempt] = useState<StoredDailyGuess | null>(() =>
    readStoredDailyGuess(dateIso, fact.id)
  );
  const [totalParticipants, setTotalParticipants] = useState<number>(0);
  const [showFactReveal, setShowFactReveal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const revealRef = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion() === true;

  useEffect(() => {
    setSavedAttempt(readStoredDailyGuess(dateIso, fact.id));
    setShowFactReveal(false);
    setSyncFailed(false);
  }, [dateIso, fact.id]);

  useEffect(() => {
    let cancelled = false;
    const loadStats = async () => {
      try {
        const deviceId = getOrCreateDeviceId();
        const res = await fetch(
          `/api/daily-guess?date=${encodeURIComponent(dateIso)}`,
          {
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              [DEVICE_ID_HEADER_NAME]: deviceId,
            },
          }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          ok?: boolean;
          totalParticipants?: number;
          attempt?: { accuracyPct?: number; topPct?: number } | null;
        };
        if (cancelled) return;
        if (typeof data.totalParticipants === 'number') {
          setTotalParticipants(data.totalParticipants);
        }
        if (data.attempt && typeof data.attempt.topPct === 'number') {
          setSavedAttempt((prev) => {
            if (!prev) return prev;
            const next = { ...prev, topPct: data.attempt!.topPct! };
            writeStoredDailyGuess(next);
            return next;
          });
        }
      } catch {
        // Ignore offline stats fetch errors
      }
    };
    void loadStats();
    return () => {
      cancelled = true;
    };
  }, [dateIso]);

  if (!challenge) return null;

  const syncAttemptToServer = async (record: StoredDailyGuess) => {
    setRetryingSync(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await fetch('/api/daily-guess', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: dateIso,
          factId: fact.id,
          deviceId,
          accuracyPct: record.accuracyPct,
        }),
      });
      if (!res.ok) {
        setSyncFailed(true);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        topPct?: number;
        totalParticipants?: number;
      };
      if (!data?.ok) {
        setSyncFailed(true);
        return;
      }
      setSyncFailed(false);
      if (typeof data.totalParticipants === 'number') {
        setTotalParticipants(data.totalParticipants);
      }
      if (typeof data.topPct === 'number') {
        const updated = { ...record, topPct: data.topPct };
        writeStoredDailyGuess(updated);
        setSavedAttempt(updated);
      }
    } catch {
      setSyncFailed(true);
    } finally {
      setRetryingSync(false);
    }
  };

  const handleAnswered = (
    xpAwarded: number,
    isAccurate: boolean,
    details: GuessAnswerDetails
  ) => {
    const tier: StoredDailyGuess['tier'] =
      xpAwarded >= 20 ? 'spotOn' : xpAwarded >= 15 ? 'close' : 'participated';
    const fallbackTop = computeDailyGuessPercentile(details.accuracyPct, []);
    const localRecord: StoredDailyGuess = {
      date: dateIso,
      factId: fact.id,
      tier,
      earnedXp: xpAwarded,
      accuracyPct: details.accuracyPct,
      topPct: fallbackTop,
    };
    writeStoredDailyGuess(localRecord);
    setSavedAttempt(localRecord);
    setSyncFailed(false);

    onGuessReward(xpAwarded, isAccurate, fact.category, details.accuracyPct);
    void trackEvent(getFactPrimarySlug(fact), fact.category, 'quick_guess', {
      dailyGuess: true,
      puzzleNumber,
      accuracyPct: details.accuracyPct,
    });

    void syncAttemptToServer(localRecord);
  };

  const shareText = savedAttempt
    ? buildDailyGuessShareText({
        lang,
        number: puzzleNumber,
        accuracyPct: savedAttempt.accuracyPct,
        topPct: savedAttempt.topPct,
      })
    : '';

  const handleCopy = async () => {
    if (!shareText) return;
    onButtonPop();
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleWebShare = async () => {
    if (!shareText) return;
    onButtonPop();
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: isEn
            ? `Scrolly Daily Guess #${puzzleNumber}`
            : `Scrolly Günün Tahmini #${puzzleNumber}`,
          text: shareText,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy();
  };

  const whatsappUrl = shareText
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : '#';
  const xUrl = shareText
    ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`
    : '#';

  return (
    <section
      data-testid="daily-guess-card"
      className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-xl bg-cik-cta/10 px-3 py-1 text-cik-cta">
          <Target size={15} strokeWidth={2.2} aria-hidden="true" />
          <span className="tabular-nums">
            {isEn
              ? `Daily Guess #${puzzleNumber}`
              : `Günün Tahmini #${puzzleNumber}`}
          </span>
        </span>
        <div className="flex items-center gap-2">
          {totalParticipants > 0 && (
            <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 rounded-xl bg-cik-surface-2 px-2.5 py-1 text-cik-text-2">
              <Users size={13} strokeWidth={2} aria-hidden="true" />
              <span>{totalParticipants}</span>
            </span>
          )}
          <span className="cik-caption-2 rounded-xl bg-cik-butter px-2.5 py-1 text-cik-butter-text">
            {catMeta.emoji} {catMeta.label[lang]}
          </span>
        </div>
      </div>

      <h3 className="cik-headline mt-3 text-cik-text">
        <SpoilerRevealText
          text={localized.title}
          target={
            typeof challenge.correctValue === 'number'
              ? { correctValue: challenge.correctValue, unit: challenge.unit }
              : challenge.type === 'binary' &&
                  typeof challenge.correctOptionIndex === 'number' &&
                  Array.isArray(challenge.options)
                ? { binaryOption: challenge.options[challenge.correctOptionIndex] ?? null }
                : null
          }
          revealed={Boolean(savedAttempt)}
          badgeLabel={isEn ? 'Hidden answer' : 'Gizli cevap'}
        />
      </h3>

      <div className="mt-3">
        <GuessWidget
          factId={`daily-guess-${dateIso}-${fact.id}`}
          challenge={challenge}
          lang={lang}
          onGuessAnswered={handleAnswered}
          onRequestFlip={() => {
            onButtonPop();
            setShowFactReveal((prev) => {
              const next = !prev;
              if (next) {
                window.requestAnimationFrame(() => {
                  revealRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                });
              }
              return next;
            });
          }}
          onButtonPop={onButtonPop}
          initialAnsweredState={
            savedAttempt
              ? {
                  tier: savedAttempt.tier,
                  earnedXp: savedAttempt.earnedXp,
                  accuracyPct: savedAttempt.accuracyPct,
                }
              : null
          }
        />
      </div>

      <AnimatePresence initial={false}>
        {showFactReveal && (
          <motion.div
            ref={revealRef}
            data-testid="daily-guess-why-card"
            initial={reduced ? { opacity: 0 } : { opacity: 0, rotateX: -12, y: 6 }}
            animate={{ opacity: 1, rotateX: 0, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.22 }}
            className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-cik-text shadow-sm dark:border-indigo-500/30 dark:bg-indigo-500/10"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-xl bg-cik-surface px-2.5 py-1 text-cik-cta">
                <RotateCw size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>{isEn ? "Why It's True" : 'Neden Böyle?'}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowFactReveal(false)}
                className="cik-caption-1 inline-flex min-h-8 items-center gap-1 rounded-xl px-2.5 text-cik-text-2 hover:bg-cik-surface"
              >
                <ChevronUp size={15} strokeWidth={2} aria-hidden="true" />
                <span>{isEn ? 'Hide' : 'Gizle'}</span>
              </button>
            </div>
            <p className="cik-callout mt-2.5 text-cik-text">{localized.factText}</p>
            {(localized.deepDiveDetail || localized.quiz?.explanation) &&
              (localized.deepDiveDetail || localized.quiz?.explanation)?.trim() !==
                localized.factText.trim() && (
                <p className="cik-footnote mt-2 text-cik-text-2">
                  {localized.deepDiveDetail || localized.quiz?.explanation}
                </p>
              )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-cik-line pt-2.5">
              {fact.sourceName || localized.sourceHint ? (
                <span className="cik-caption-2 inline-flex items-center gap-1.5 text-cik-text-2">
                  <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
                  <span>{fact.sourceName || localized.sourceHint}</span>
                </span>
              ) : (
                <span />
              )}
              <Link
                href={getFactUrl(fact, lang)}
                onClick={onButtonPop}
                className="cik-caption-1 inline-flex min-h-9 items-center gap-1 rounded-pill bg-cik-cta px-3 text-cik-on-cta"
              >
                <span>{isEn ? 'Read Full Fact' : 'Tam Kartı İncele'}</span>
                <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {savedAttempt && (
        <div
          data-testid="daily-guess-share-box"
          className="mt-3 flex flex-col gap-2.5 rounded-xl border border-cik-line bg-cik-surface-2 p-3.5"
        >
          {syncFailed && (
            <div
              role="alert"
              data-testid="daily-guess-save-warning"
              className="cik-caption-1 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cik-rose px-3 py-2 text-cik-rose-text"
            >
              <span>
                {isEn
                  ? 'Saved on this device, but could not sync to the server.'
                  : 'Tahminin bu cihaza kaydedildi ancak sunucuya gönderilemedi.'}
              </span>
              <button
                type="button"
                disabled={retryingSync}
                data-testid="daily-guess-retry-btn"
                onClick={() => void syncAttemptToServer(savedAttempt)}
                className="cik-caption-2 inline-flex min-h-8 items-center rounded-pill border border-cik-line bg-cik-surface px-3 text-cik-text disabled:opacity-60"
              >
                {retryingSync
                  ? isEn
                    ? 'Retrying...'
                    : 'Deneniyor...'
                  : isEn
                    ? 'Retry'
                    : 'Tekrar dene'}
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="cik-footnote cik-tabular rounded-xl bg-cik-mint px-3 py-1 text-cik-mint-text">
              {isEn
                ? `${savedAttempt.accuracyPct}% Accuracy`
                : `%${savedAttempt.accuracyPct} İsabet`}
            </span>
            <span
              data-testid="daily-guess-percentile"
              className="cik-footnote cik-tabular rounded-xl bg-cik-butter px-3 py-1 text-cik-butter-text"
            >
              {isEn ? `Top ${savedAttempt.topPct}%` : `Top %${savedAttempt.topPct}`}
            </span>
          </div>

          <p
            data-testid="daily-guess-share-preview"
            className="cik-caption-2 select-all rounded-lg bg-cik-surface px-2.5 py-2 font-mono text-cik-text-2"
          >
            {shareText}
          </p>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              type="button"
              data-testid="daily-guess-copy-btn"
              onClick={() => void handleCopy()}
              className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-cta px-3 text-cik-on-cta"
            >
              {copied ? (
                <Check size={15} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Copy size={15} strokeWidth={2.2} aria-hidden="true" />
              )}
              <span>
                {copied
                  ? isEn
                    ? 'Copied!'
                    : 'Kopyalandı'
                  : isEn
                    ? 'Copy'
                    : 'Kopyala'}
              </span>
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onButtonPop}
              data-testid="daily-guess-whatsapp-btn"
              className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-mint px-3 text-cik-mint-text"
            >
              <MessageCircle size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>WhatsApp</span>
            </a>

            <a
              href={xUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onButtonPop}
              data-testid="daily-guess-x-btn"
              className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-text px-3 text-cik-bg"
            >
              <span>X</span>
            </a>

            <button
              type="button"
              onClick={() => void handleWebShare()}
              data-testid="daily-guess-share-btn"
              className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 text-cik-text"
            >
              <Share2 size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{isEn ? 'Share' : 'Paylaş'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
