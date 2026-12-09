'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Heart,
  Keyboard,
  Loader2,
  Lock,
  Share,
  Sparkles,
} from 'lucide-react';
import IconButton from '@/components/cikartma/IconButton';
import MediaAttributionBadge from '@/components/MediaAttributionBadge';
import type { FeedSlideItem } from '@/components/TikTokFeed';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { formatValueWithUnit } from '@/lib/formatUnit';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import type { FactCard, LocalizedContent } from '@/types/fact';
import type { VocabPartOfSpeech } from '@/types/vocabulary';
import { buildFactHref, getFactPrimarySlug } from '@/utils/factsData';
import { formatPhoneticForDisplay, safeExternalHref } from '@/utils/phoneticDisplay';
import { getTurkishFactHref, getTurkishWordHref } from '@/utils/turkishSeo';

const PART_OF_SPEECH_LABELS: Record<VocabPartOfSpeech, { tr: string; en: string }> = {
  isim: { tr: 'İsim', en: 'Noun' },
  sıfat: { tr: 'Sıfat', en: 'Adjective' },
  fiil: { tr: 'Fiil', en: 'Verb' },
  zarf: { tr: 'Zarf', en: 'Adverb' },
  edat: { tr: 'Edat', en: 'Preposition' },
};

export type DesktopRailMode = 'cluster' | 'actions' | 'insight';

interface DesktopFeedSideRailProps {
  onPrev: () => void;
  onNext: () => void;
  lang: Language;
  uiLang?: EnabledLanguageCode;
  darkMode: boolean;
  activeFact?: FactCard | null;
  activeSlide?: FeedSlideItem | null;
  translatedContent?: Partial<LocalizedContent> | null;
  isTranslating?: boolean;
  isGuessLocked?: boolean;
  isLiked?: boolean;
  isSaved?: boolean;
  likesCount?: number;
  onLike?: () => void;
  onSave?: () => void;
  onDetail?: () => void;
  onShare?: () => void;
  isDetailOpen?: boolean;
  mode?: DesktopRailMode;
}

/**
 * Desktop vertical action column + up/down steppers immediately adjacent to the card,
 * paired on wide screens (`xl:`) with a non-duplicating Insight / Source & Keyboard Shortcuts panel.
 */
export default function DesktopFeedSideRail({
  onPrev,
  onNext,
  lang,
  uiLang,
  darkMode,
  activeFact,
  activeSlide,
  translatedContent,
  isTranslating = false,
  isGuessLocked = false,
  isLiked = false,
  isSaved = false,
  likesCount = 0,
  onLike,
  onSave,
  onDetail,
  onShare,
  isDetailOpen = false,
  mode = 'cluster',
}: DesktopFeedSideRailProps) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const showActions = mode === 'cluster' || mode === 'actions';
  const showInsight = mode === 'cluster' || mode === 'insight';
  const activeUiLang = normalizeEnabledLanguage(uiLang) ?? lang;
  const uiDir = getLanguageMeta(activeUiLang)?.dir ?? 'ltr';
  const chrome = getUiChromeCopy(activeUiLang);

  const hasFact = Boolean(activeFact);
  const isVocab = activeSlide?.type === 'vocabulary';
  const canLike = Boolean(hasFact || isVocab);
  const canSave = Boolean(hasFact || isVocab);
  const canDetail = Boolean(hasFact || isVocab);
  const canShare = Boolean(hasFact || isVocab);
  const catMeta = activeFact ? getCategoryMeta(activeFact.category) : null;
  const localized = activeFact
    ? resolveClientFactContent(activeFact, activeUiLang, translatedContent)
    : null;
  const sourceName =
    localized?.sourceName ||
    activeFact?.sourceName ||
    localized?.sourceHint ||
    chrome.verifiedSourceFallback;
  const sourceUrl = safeExternalHref(localized?.sourceUrl || activeFact?.sourceUrl);
  const hasGuessChallenge = Boolean(localized?.guessChallenge);
  const isAnalysisUnlocked = !hasGuessChallenge || isGuessLocked;
  const deepAnalysisText =
    localized?.deepDiveDetail || localized?.quiz?.explanation || chrome.deepAnalysisFallback;
  const estimatedReadSec =
    activeFact?.readingTimeSec ??
    Math.max(15, Math.round((deepAnalysisText.split(/\s+/).filter(Boolean).length || 45) / 3));

  const slideSummary = (() => {
    if (activeFact && localized) {
      return {
        kind: 'fact' as const,
        badge: `${catMeta?.label[activeUiLang] ?? catMeta?.label[lang] ?? activeFact.category}`,
        xpLabel: '+15 XP',
      };
    }
    if (activeSlide?.type === 'vocabulary') {
      const card = activeSlide.card;
      const cefr = (card.cefrLevel || 'B2/C1').trim().toUpperCase();
      const localizedPos = PART_OF_SPEECH_LABELS[card.partOfSpeech]?.[lang] || card.partOfSpeech;
      const synonyms = (card.synonyms || [])
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 2);
      return {
        kind: 'other' as const,
        badge: lang === 'tr' ? 'Kelime Laboratuvarı' : 'Word Lab',
        subLabel: [cefr, localizedPos, formatPhoneticForDisplay(card.phonetic)]
          .filter(Boolean)
          .join(' · '),
        definitionEn: card.definitionEn,
        exampleEn: card.exampleEn,
        synonyms,
        note:
          lang === 'tr'
            ? 'Anlamı & Çeviriyi Göster ile çeviri ve eş anlamlıları aç, Test Et ile +15 XP kazan.'
            : 'Tap Show Meaning & Translation to reveal translations and synonyms, then Test Yourself for +15 XP.',
        xpLabel: '+15 XP',
      };
    }
    if (activeSlide?.type === 'quizCta') {
      return {
        kind: 'other' as const,
        badge: lang === 'tr' ? 'Hızlı Quiz' : 'Quick Quiz',
        subLabel: lang === 'tr' ? '5 Soruluk Hafıza Tekrarı' : '5-Question Memory Recall',
        note:
          lang === 'tr'
            ? 'Az önce incelediğin kartları hızlı tekrar ile pekiştirerek serini ve lig puanını yükselt.'
            : 'Reinforce the cards you just explored to boost your streak and league standing.',
        xpLabel: '+50 XP',
      };
    }
    if (activeSlide?.type === 'ad') {
      return {
        kind: 'other' as const,
        badge: lang === 'tr' ? 'Bilgi Molası' : 'Quick Break',
        subLabel: lang === 'tr' ? 'Akış & Düello' : 'Feed & Scrolla',
        note:
          lang === 'tr'
            ? 'Yeni kategori kartları için aşağı kaydırabilir veya Scrolla 1v1 odası başlatabilirsin.'
            : 'Scroll down for more verified cards or launch a Scrolla 1v1 duel.',
        xpLabel: '1v1',
      };
    }
    return null;
  })();

  const hintText = localized?.guessChallenge?.prompt
    ? localized.guessChallenge.prompt
    : chrome.hintFallback;

  return (
    <div
      data-testid="desktop-feed-side-cluster"
      data-mode={mode}
      className={
        mode === 'insight'
          ? 'flex h-full min-h-0 w-full shrink-0 flex-col self-stretch'
          : 'hidden shrink-0 flex-col items-center justify-center self-center gap-3 lg:flex'
      }
    >
      {showActions && (
        <aside
          data-testid="desktop-feed-side-rail"
          data-theme={darkMode ? 'dark' : 'light'}
          className="relative flex w-11 shrink-0 flex-col items-center justify-center gap-3 self-center"
          aria-label={chrome.cardActionsAria}
        >
          {onLike && (
            <div className="flex flex-col items-center gap-0.5">
              <IconButton
                label={likesCount > 0 ? `${chrome.likeLabel} ${likesCount}` : chrome.likeLabel}
                data-testid="desktop-action-like"
                onClick={onLike}
                disabled={!canLike}
                aria-pressed={isLiked}
                className={
                  isLiked && canLike ? 'bg-cik-cta text-cik-on-cta' : 'disabled:opacity-40'
                }
              >
                <Heart
                  size={24}
                  strokeWidth={2}
                  className={isLiked && canLike ? 'fill-current' : ''}
                />
              </IconButton>
              {likesCount > 0 ? (
                <span className="cik-caption-2 cik-tabular text-cik-text-2">
                  {likesCount > 999 ? `${(likesCount / 1000).toFixed(1)}k` : likesCount}
                </span>
              ) : null}
            </div>
          )}
          {onSave && (
            <IconButton
              label={chrome.saveLabel}
              data-testid="desktop-action-save"
              onClick={onSave}
              disabled={!canSave}
              aria-pressed={isSaved}
              className={
                isSaved && canSave ? 'bg-cik-butter text-cik-butter-text' : 'disabled:opacity-40'
              }
            >
              <Bookmark
                size={24}
                strokeWidth={2}
                className={isSaved && canSave ? 'fill-current' : ''}
              />
            </IconButton>
          )}
          {onDetail && (
            <IconButton
              label={isDetailOpen ? chrome.backToCard : chrome.detailLabel}
              data-testid="desktop-action-detail"
              onClick={onDetail}
              disabled={!canDetail}
              aria-pressed={isDetailOpen}
              className={
                isDetailOpen && canDetail ? 'bg-cik-cta/10 text-cik-cta' : 'disabled:opacity-40'
              }
            >
              <BookOpen size={24} strokeWidth={2} />
            </IconButton>
          )}
          {onShare && (
            <IconButton
              label={chrome.shareLabel}
              data-testid="desktop-action-share"
              onClick={onShare}
              disabled={!canShare}
              className="disabled:opacity-40"
            >
              <Share size={24} strokeWidth={2} />
            </IconButton>
          )}
          <IconButton label={chrome.prevCard} data-testid="desktop-feed-prev" onClick={onPrev}>
            <ChevronUp size={24} strokeWidth={2} />
          </IconButton>
          <IconButton label={chrome.nextCard} data-testid="desktop-feed-next" onClick={onNext}>
            <ChevronDown size={24} strokeWidth={2} />
          </IconButton>
        </aside>
      )}

      {showInsight && slideSummary && (
        <aside
          data-testid="desktop-info-shortcut-panel"
          data-theme={darkMode ? 'dark' : 'light'}
          data-scroll-contain="true"
          dir={uiDir}
          className={`flex h-full w-full shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl border border-cik-line bg-cik-surface p-5 text-cik-text shadow-sm ${
            mode === 'cluster' ? 'hidden xl:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="cik-footnote inline-flex items-center rounded-xl bg-cik-cta/10 px-3 py-1 font-bold text-cik-cta">
              {slideSummary.badge}
            </span>
            <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 rounded-xl bg-cik-butter px-2.5 py-1 text-cik-butter-text">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{slideSummary.xpLabel}</span>
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <p data-testid="desktop-insight-heading" className="cik-caption-2 text-cik-text-2">
                {chrome.contextLabel}
              </p>
              {isTranslating ? (
                <span
                  data-testid="translating-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-cik-line bg-cik-surface-2 px-2 py-0.5 text-[11px] font-medium text-cik-text-2"
                >
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
                  <span>{chrome.translatingLabel}</span>
                </span>
              ) : null}
            </div>
            {slideSummary.kind === 'fact' ? (
              <div
                data-testid={
                  isAnalysisUnlocked ? 'desktop-insight-unlocked' : 'desktop-insight-locked'
                }
                className="mt-2 rounded-cik-md bg-cik-surface-2 p-3"
              >
                {isAnalysisUnlocked ? (
                  <div className="space-y-2">
                    {localized?.guessChallenge ? (
                      <div
                        data-testid="desktop-insight-answer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cik-mint-text/30 bg-cik-mint px-2.5 py-1 text-xs font-extrabold text-cik-mint-text"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {`${chrome.answerPrefix}: `}
                          <span className="whitespace-nowrap">
                            {localized.guessChallenge.type === 'slider' &&
                            typeof localized.guessChallenge.correctValue === 'number'
                              ? formatValueWithUnit(
                                  localized.guessChallenge.correctValue,
                                  localized.guessChallenge.unit,
                                  activeUiLang
                                )
                              : Array.isArray(localized.guessChallenge.options) &&
                                  typeof localized.guessChallenge.correctOptionIndex === 'number'
                                ? (localized.guessChallenge.options[
                                    localized.guessChallenge.correctOptionIndex
                                  ] ?? '—')
                                : '—'}
                          </span>
                        </span>
                      </div>
                    ) : null}
                    <p className="cik-subhead text-cik-text">{deepAnalysisText}</p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <Lock
                        className="mt-0.5 h-4 w-4 shrink-0 text-cik-text-2"
                        aria-hidden="true"
                      />
                      <p className="cik-subhead text-cik-text">{hintText}</p>
                    </div>
                    <p className="cik-caption-2 cik-tabular mt-2 text-cik-text-2">
                      {activeUiLang === 'tr' ? `~${estimatedReadSec} sn` : `~${estimatedReadSec}s`}
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                {slideSummary.subLabel && (
                  <p className="cik-footnote text-cik-text-2">{slideSummary.subLabel}</p>
                )}
                {'definitionEn' in slideSummary && slideSummary.definitionEn && (
                  <p className="cik-subhead text-cik-text">{slideSummary.definitionEn}</p>
                )}
                {'exampleEn' in slideSummary && slideSummary.exampleEn && (
                  <p className="cik-subhead text-cik-text-2">“{slideSummary.exampleEn}”</p>
                )}
                <p className="cik-subhead text-cik-text">{slideSummary.note}</p>
              </div>
            )}
          </div>

          {hasFact && (
            <div className="rounded-cik-md bg-cik-surface-2 px-3 py-3">
              <p className="cik-caption-2 text-cik-text-2">{chrome.sourceLabel}</p>
              {sourceUrl ? (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cik-footnote mt-1 inline-flex min-h-11 items-center gap-2 text-cik-cta underline"
                >
                  <span className="line-clamp-1">{sourceName}</span>
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <p className="cik-footnote mt-1 text-cik-text">{sourceName}</p>
              )}
              {activeFact ? (
                <Link
                  href={
                    activeUiLang === 'en'
                      ? buildFactHref(getFactPrimarySlug(activeFact), 'en')
                      : getTurkishFactHref(activeFact)
                  }
                  data-testid="desktop-rail-permanent-link"
                  className="cik-footnote mt-2 inline-flex items-center gap-1 font-extrabold text-cik-cta hover:underline"
                >
                  <span>
                    {activeUiLang === 'en' ? 'Open permanent card →' : 'Kalıcı kart sayfasını aç →'}
                  </span>
                </Link>
              ) : null}
              {activeFact ? (
                <MediaAttributionBadge
                  className="mt-2"
                  lang={activeUiLang}
                  card={{
                    gifUrl: activeFact.gifUrl,
                    posterUrl: activeFact.posterUrl,
                    mediaSource: activeFact.mediaSource,
                    mediaProvider: activeFact.mediaSource,
                    mediaCredit: activeFact.mediaCredit,
                  }}
                />
              ) : null}
            </div>
          )}

          {isVocab && activeSlide?.type === 'vocabulary' ? (
            <div className="rounded-cik-md bg-cik-surface-2 px-3 py-3">
              <p className="cik-caption-2 text-cik-text-2">
                {activeUiLang === 'en' ? 'Permanent Page' : 'Kalıcı Kelime Sayfası'}
              </p>
              <Link
                href={getTurkishWordHref(activeSlide.card)}
                data-testid="desktop-rail-word-link"
                className="cik-footnote mt-1 inline-flex items-center gap-1 font-extrabold text-cik-cta hover:underline"
              >
                <span>
                  {activeSlide.card.word} —{' '}
                  {activeUiLang === 'en' ? 'Open word guide →' : 'Kelime sayfasını aç →'}
                </span>
              </Link>
            </div>
          ) : null}

          <div className="rounded-cik-md bg-cik-surface-2 px-3 py-3">
            <button
              type="button"
              data-testid="desktop-shortcuts-toggle"
              onClick={() => setShortcutsOpen((open) => !open)}
              aria-expanded={shortcutsOpen}
              className="cik-footnote flex min-h-11 w-full items-center justify-between gap-2 text-cik-text"
            >
              <span className="inline-flex items-center gap-2">
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                <span>{chrome.keyboardLabel}</span>
              </span>
              {shortcutsOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {shortcutsOpen && (
              <ul className="cik-caption-2 mt-2 space-y-2 text-cik-text-2">
                <li className="flex items-center justify-between gap-2">
                  <span>{chrome.nextCard}</span>
                  <kbd className="rounded-cik-sm bg-cik-bg-elevated px-2 py-1 font-mono text-cik-text">
                    ↓ J
                  </kbd>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span>{chrome.prevCard}</span>
                  <kbd className="rounded-cik-sm bg-cik-bg-elevated px-2 py-1 font-mono text-cik-text">
                    ↑ K
                  </kbd>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span>{chrome.detailLabel}</span>
                  <kbd className="rounded-cik-sm bg-cik-bg-elevated px-2 py-1 font-mono text-cik-text">
                    Space
                  </kbd>
                </li>
              </ul>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
