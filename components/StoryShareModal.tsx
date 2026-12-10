'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { Check, Copy, Download, Film, Loader2, MessageCircle, Share2, X } from 'lucide-react';
import AccessibleLoopVideo from '@/components/AccessibleLoopVideo';
import BrandLogo from '@/components/BrandLogo';
import IconButton from '@/components/cikartma/IconButton';
import Skeleton from '@/components/cikartma/Skeleton';
import { getSyncUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import { type Language } from '@/i18n/translations';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { detectMediaProvider } from '@/lib/mediaProvider';
import { fetchCardMediaFromApi } from '@/lib/telemetry';
import { sheetDismiss, sheetTransition } from '@/lib/motion';
import type { FactCard, LocalizedContent } from '@/types/fact';
import { motionVideoUrl, staticPosterUrl } from '@/utils/cardMediaUrl';
import { getFactPrimarySlug, getFactUrl } from '@/utils/factsData';
import { getTurkishFactHref, getTurkishWordHref } from '@/utils/turkishSeo';
import { resolveFallbackVisualQuery } from '@/utils/topicMotif';
import {
  buildOgImagePath,
  canonicalFactShareUrl,
  shareOrDownloadOgStoryImage,
} from '@/utils/viralShare';
import type { GeneratedCanvasAsset } from '@/utils/storyCanvasGenerator';
import { useEscapeClose } from '@/utils/useEscapeClose';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The still the open card is already showing, so the share frame matches it. */
function visibleCardStill(): string | null {
  if (typeof document === 'undefined') return null;
  const viewH = window.innerHeight;
  let bestSrc = '';
  let bestVisible = 0;
  document.querySelectorAll('[data-testid="card-topic-gif"]').forEach((node) => {
    if (!(node instanceof HTMLImageElement)) return;
    const box = node.getBoundingClientRect();
    const visible = Math.max(0, Math.min(box.bottom, viewH) - Math.max(box.top, 0));
    const raw = node.currentSrc || node.src;
    if (!raw || visible <= bestVisible) return;
    bestVisible = visible;
    bestSrc = raw;
  });
  if (bestSrc) return bestSrc;
  document.querySelectorAll('video').forEach((node) => {
    if (!(node instanceof HTMLVideoElement)) return;
    const box = node.getBoundingClientRect();
    const visible = Math.max(0, Math.min(box.bottom, viewH) - Math.max(box.top, 0));
    const poster = node.poster || '';
    if (!poster || visible <= bestVisible) return;
    bestVisible = visible;
    bestSrc = poster;
  });
  return bestSrc || null;
}

function stillFromMedia(
  url?: string | null,
  posterUrl?: string | null,
  mediaType?: string | null
): string | null {
  const poster = staticPosterUrl(url, posterUrl);
  if (poster) return poster;
  const rawPoster = (posterUrl || '').trim();
  if (rawPoster.startsWith('https://') || rawPoster.startsWith('/')) return rawPoster;
  const video = motionVideoUrl(url, mediaType);
  if (video) return video;
  const src = (url || '').trim();
  if (src.startsWith('https://') || src.startsWith('/')) return src;
  return null;
}

function StoryPreviewMedia({
  src,
  lang,
  onReady,
}: {
  src: string;
  lang?: string;
  onReady: (ok: boolean) => void;
}) {
  const isVideo = /\.mp4(?:$|[?#])/i.test(src);
  if (isVideo) {
    return (
      <AccessibleLoopVideo
        src={src}
        preload="auto"
        lang={lang}
        testId="story-preview-img"
        buttonClassName="absolute right-2 top-2 z-20"
        onLoadedData={() => onReady(true)}
        onError={() => onReady(false)}
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }
  return (
    <img
      ref={(node) => {
        if (node?.complete && node.naturalWidth > 0) onReady(true);
      }}
      src={src}
      alt=""
      data-testid="story-preview-img"
      onLoad={() => onReady(true)}
      onError={() => onReady(false)}
      className="absolute inset-0 h-full w-full object-cover"
    />
  );
}

interface StoryShareModalProps {
  open: boolean;
  fact: FactCard | null;
  lang: Language;
  uiLang?: EnabledLanguageCode | string;
  uiStrings?: UiStrings;
  translatedContent?: Partial<LocalizedContent> | null;
  onClose: () => void;
  onButtonPop: () => void;
}

export default function StoryShareModal({
  open,
  fact,
  lang,
  uiLang,
  uiStrings,
  translatedContent,
  onClose,
  onButtonPop,
}: StoryShareModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const reduced = useReducedMotion() === true;
  const [mounted, setMounted] = useState(false);
  const [previewHasImage, setPreviewHasImage] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const apiTriedRef = useRef(false);
  const [asset, setAsset] = useState<GeneratedCanvasAsset | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadedFeedback, setDownloadedFeedback] = useState(false);
  const [downloadingGif, setDownloadingGif] = useState(false);
  const [sharingOgStory, setSharingOgStory] = useState(false);
  const [ogStoryStatusMsg, setOgStoryStatusMsg] = useState<string | null>(null);
  const [gifStatusMsg, setGifStatusMsg] = useState<string | null>(null);
  const [showQuickShareMenu, setShowQuickShareMenu] = useState(false);

  const activeUiLang: EnabledLanguageCode = normalizeEnabledLanguage(uiLang) ?? lang;
  const baseLang: Language = activeUiLang === 'tr' ? 'tr' : 'en';
  const t = uiStrings ?? getSyncUiStrings(activeUiLang);

  const localized = useMemo(
    () => (fact ? resolveClientFactContent(fact, activeUiLang, translatedContent) : null),
    [fact, activeUiLang, translatedContent]
  );

  const localizedFact = useMemo<FactCard | null>(() => {
    if (!fact || !localized) return fact;
    return {
      ...fact,
      [baseLang]: localized,
    };
  }, [fact, localized, baseLang]);

  useEscapeClose(open, onClose);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setPreviewHasImage(false);
    setPreviewSrc(null);
    apiTriedRef.current = false;
  }, [fact, open]);

  useEffect(() => {
    if (!open || !fact) return;
    let cancelled = false;
    const local = stillFromMedia(fact.gifUrl, fact.posterUrl, fact.mediaType);
    const dom = visibleCardStill();
    const first = dom || local;
    if (first) {
      setPreviewSrc(first);
      return;
    }
    const query =
      fact.visualQuery?.trim() ||
      resolveFallbackVisualQuery({
        category: fact.category,
        title: fact.en.title,
        factText: fact.en.factText,
        tag: fact.en.tag,
      });
    void fetchCardMediaFromApi(query, getFactPrimarySlug(fact), false).then((media) => {
      if (cancelled) return;
      apiTriedRef.current = true;
      const next = stillFromMedia(media?.url, media?.posterUrl, media?.mediaType);
      if (next) setPreviewSrc(next);
      else {
        setPreviewHasImage(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, fact]);

  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: false } }));
    };
  }, [open]);

  useEffect(() => {
    if (!open || !mounted) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !mounted) return;
    const layer = layerRef.current;
    if (!layer) return;
    const changed: HTMLElement[] = [];
    Array.from(document.body.children).forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      if (node === layer || node.contains(layer)) return;
      if (node.dataset.cikLayer === 'auth-modal') return;
      if (node.hasAttribute('inert')) return;
      node.setAttribute('inert', '');
      changed.push(node);
    });
    return () => {
      changed.forEach((node) => node.removeAttribute('inert'));
    };
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !localizedFact) {
      setAsset((prev) => {
        if (prev?.dataUrl?.startsWith('blob:')) URL.revokeObjectURL(prev.dataUrl);
        return null;
      });
      setGenerating(false);
      setShowQuickShareMenu(false);
      setGifStatusMsg(null);
      setOgStoryStatusMsg(null);
      return;
    }

    let cancelled = false;
    let producedUrl: string | null = null;
    setGenerating(true);
    setShowQuickShareMenu(false);
    setGifStatusMsg(null);
    setOgStoryStatusMsg(null);

    const frameId = window.requestAnimationFrame(() => {
      void import('@/utils/storyCanvasGenerator')
        .then(({ generateStoryCardImage }) => generateStoryCardImage(localizedFact, baseLang))
        .then((res) => {
          if (cancelled) {
            if (res.dataUrl.startsWith('blob:')) URL.revokeObjectURL(res.dataUrl);
            return;
          }
          producedUrl = res.dataUrl;
          setAsset((prev) => {
            if (prev?.dataUrl && prev.dataUrl !== res.dataUrl && prev.dataUrl.startsWith('blob:')) {
              URL.revokeObjectURL(prev.dataUrl);
            }
            return res;
          });
        })
        .catch(() => {
          if (!cancelled) setAsset(null);
        })
        .finally(() => {
          if (!cancelled) setGenerating(false);
        });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      if (producedUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(producedUrl);
      }
    };
  }, [open, localizedFact, baseLang]);

  const triggerDownload = (dataUrl: string, fileName: string, showPngToast = true) => {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (showPngToast) {
      setDownloadedFeedback(true);
      setTimeout(() => setDownloadedFeedback(false), 2400);
    }
  };

  const buildSharePayload = (targetFact: FactCard) => {
    const resolvedLocalized =
      localized && targetFact.id === fact?.id ? localized : targetFact[baseLang];
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://scrolly.live';
    const isVocabFact = targetFact.sketchType === 'vocabulary';
    const shareUrl = isVocabFact
      ? baseLang === 'tr' && resolvedLocalized.title
        ? `${origin}${getTurkishWordHref(resolvedLocalized.title)}`
        : `${origin}${baseLang === 'en' ? '/en' : ''}/?category=vocabulary&vocab=${encodeURIComponent(targetFact.id)}`
      : baseLang === 'tr'
        ? `${origin}${getTurkishFactHref(targetFact)}`
        : `${origin}${getFactUrl(targetFact, baseLang)}`;
    const shareText = `${resolvedLocalized.title} · ${t.brandName}`;
    return { localized: resolvedLocalized, shareUrl, shareText };
  };

  const handleNativeShare = async () => {
    if (!asset || !fact) return;
    onButtonPop();

    const { localized, shareUrl, shareText } = buildSharePayload(fact);

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function' &&
      navigator.canShare({ files: [asset.file] })
    ) {
      try {
        await navigator.share({
          files: [asset.file],
          title: localized.title,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    triggerDownload(asset.dataUrl, `scrolly-story-${getFactPrimarySlug(fact)}.png`);
    setShowQuickShareMenu(true);
  };

  const handleDownloadPng = () => {
    if (!asset || !fact) return;
    onButtonPop();
    triggerDownload(asset.dataUrl, `scrolly-story-${getFactPrimarySlug(fact)}.png`);
  };

  const handleShareOrDownloadOgStory = async () => {
    if (!fact || sharingOgStory) return;
    onButtonPop();
    setSharingOgStory(true);
    setOgStoryStatusMsg(null);

    const slug = getFactPrimarySlug(fact);
    const isVocab = fact.sketchType === 'vocabulary';
    const ogUrl = isVocab
      ? buildOgImagePath(
          { kind: 'learn', pair: 'tr-en', slug: fact.id || slug, lang: baseLang },
          'story'
        )
      : buildOgImagePath({ kind: 'fact', slug, lang: activeUiLang }, 'story');
    const { localized: shareLocalized, shareUrl, shareText } = buildSharePayload(fact);

    try {
      const result = await shareOrDownloadOgStoryImage({
        ogUrl,
        filename: `scrolly-9-16-${slug}.png`,
        title: shareLocalized.title,
        text: shareText,
        url: shareUrl,
      });

      if (result.method === 'shared') {
        setOgStoryStatusMsg(
          activeUiLang === 'tr' ? '9:16 Story paylaşıldı ✓' : '9:16 Story shared ✓'
        );
      } else if (result.method === 'downloaded') {
        setDownloadedFeedback(true);
        setTimeout(() => setDownloadedFeedback(false), 2400);
        setShowQuickShareMenu(true);
        setOgStoryStatusMsg(
          activeUiLang === 'tr'
            ? '9:16 Story PNG olarak indirildi ✓'
            : '9:16 Story PNG downloaded ✓'
        );
      } else if (result.method === 'error') {
        setOgStoryStatusMsg(
          activeUiLang === 'tr'
            ? '9:16 Story hazırlanırken hata oluştu.'
            : 'Could not generate 9:16 Story PNG.'
        );
      }
    } finally {
      setSharingOgStory(false);
    }
  };

  const handleShareOrDownloadAnimatedGif = async () => {
    if (!fact?.gifUrl || downloadingGif) return;
    onButtonPop();
    setDownloadingGif(true);
    setGifStatusMsg(null);
    const { localized, shareUrl, shareText } = buildSharePayload(fact);
    const slug = getFactPrimarySlug(fact);

    try {
      const { fetchProxiedMediaFile } = await import('@/utils/storyCanvasGenerator');
      const media = await fetchProxiedMediaFile(fact.gifUrl, slug);
      try {
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.canShare === 'function' &&
          typeof navigator.share === 'function' &&
          navigator.canShare({ files: [media.file] })
        ) {
          try {
            await navigator.share({
              files: [media.file],
              title: localized.title,
              text: shareText,
              url: shareUrl,
            });
            setGifStatusMsg(lang === 'tr' ? 'Hareketli GIF paylaşıldı' : 'Animated GIF shared');
            return;
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
              return;
            }
          }
        }

        triggerDownload(media.objectUrl, media.filename, false);
        setGifStatusMsg(
          lang === 'tr' ? `İndirildi: ${media.filename}` : `Downloaded: ${media.filename}`
        );
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(media.objectUrl), 1500);
      }
    } catch {
      setGifStatusMsg(
        lang === 'tr'
          ? 'GIF indirilemedi. Hikaye kartını PNG olarak paylaşabilirsin.'
          : 'Could not fetch the GIF. Share the story card as a PNG.'
      );
    } finally {
      setDownloadingGif(false);
    }
  };

  const canonicalCopyUrl = fact
    ? fact.sketchType === 'vocabulary'
      ? `${typeof window !== 'undefined' ? window.location.origin : 'https://scrolly.live'}${baseLang === 'en' ? '/en' : ''}/?category=vocabulary&vocab=${encodeURIComponent(fact.id)}`
      : canonicalFactShareUrl(fact, baseLang)
    : '';

  const handleCopyLink = async () => {
    if (!fact || !canonicalCopyUrl) return;
    onButtonPop();
    try {
      await navigator.clipboard.writeText(canonicalCopyUrl);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2400);
  };

  const markPreview = (ok: boolean) => {
    if (ok) {
      setPreviewHasImage(true);
      return;
    }
    if (!apiTriedRef.current && fact) {
      apiTriedRef.current = true;
      const query =
        fact.visualQuery?.trim() ||
        resolveFallbackVisualQuery({
          category: fact.category,
          title: fact.en.title,
          factText: fact.en.factText,
          tag: fact.en.tag,
        });
      void fetchCardMediaFromApi(query, getFactPrimarySlug(fact), false).then((media) => {
        const next = stillFromMedia(media?.url, media?.posterUrl, media?.mediaType);
        if (next && next !== previewSrc) {
          setPreviewHasImage(false);
          setPreviewSrc(next);
          return;
        }
        setPreviewHasImage(false);
      });
      return;
    }
    setPreviewHasImage(false);
  };

  if (!mounted || !open || !fact) return null;

  const { shareUrl, shareText } = buildSharePayload(fact);
  const provider = detectMediaProvider({
    gifUrl: fact.gifUrl,
    posterUrl: fact.posterUrl,
    videoUrl: fact.gifUrl,
  });
  const providerLabel = provider?.id === 'wikimedia' ? 'Wikimedia' : provider?.label;
  const animatedGifBtnLabel = activeUiLang === 'tr' ? 'GIF paylaş' : 'Share GIF';

  return createPortal(
    <AnimatePresence>
      <div
        ref={layerRef}
        data-cik-layer="sheet"
        className="pointer-events-auto fixed inset-0 z-[100] flex items-end justify-center"
        role="presentation"
      >
        <motion.div
          className="cik-scrim absolute inset-0 z-0"
          aria-hidden="true"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: sheetTransition(reduced, 'close') }}
          transition={sheetTransition(reduced, 'open')}
        />
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-testid="story-share-modal"
          onClick={(e) => e.stopPropagation()}
          drag={reduced ? false : 'y'}
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0 }}
          dragElastic={0.2}
          dragMomentum={false}
          onDragEnd={(_, info) => {
            const height = panelRef.current?.getBoundingClientRect().height ?? 1;
            const pulled = info.offset.y > height * sheetDismiss.distanceRatio;
            const flung = info.velocity.y > sheetDismiss.velocityPxPerSec;
            if (pulled || flung) onClose();
          }}
          initial={reduced ? { opacity: 0 } : { y: '100%' }}
          animate={reduced ? { opacity: 1 } : { y: 0 }}
          exit={
            reduced
              ? { opacity: 0, transition: sheetTransition(true, 'close') }
              : { y: '100%', transition: sheetTransition(false, 'close') }
          }
          transition={sheetTransition(reduced, 'open')}
          className="cik-sheet pointer-events-auto relative z-10 flex max-h-[calc(100dvh-64px)] w-full max-w-lg flex-col bg-cik-surface text-cik-text"
        >
          <div
            className="flex h-11 w-full items-center justify-center"
            style={{ touchAction: 'none' }}
            onPointerDown={(event) => {
              if (reduced) return;
              dragControls.start(event);
            }}
          >
            <span aria-hidden="true" className="h-1 w-8 rounded-pill bg-cik-line" />
          </div>
          <div className="flex items-center gap-2 px-4 pb-2">
            <h2 id={titleId} className="cik-title-3 min-w-0 flex-1 truncate text-cik-text">
              {t.storyModalTitle}
            </h2>
            <span className="cik-footnote inline-flex h-8 shrink-0 items-center rounded-pill bg-cik-pink px-3 text-cik-text">
              9:16
            </span>
            <IconButton
              label={t.sheetClose}
              data-testid="story-close-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="relative z-20 shrink-0 cursor-pointer pointer-events-auto"
            >
              <X size={20} strokeWidth={2} aria-hidden="true" />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
            <div className="flex items-center gap-3">
              <BrandLogo size={40} id="story-share-brand" />
              <p className="cik-subhead text-cik-text-2">{t.storyModalSubtitle}</p>
            </div>

            <div className="relative mx-auto mt-4 aspect-[9/16] w-40 overflow-hidden rounded-cik-lg bg-cik-pink">
              {previewSrc ? (
                <StoryPreviewMedia src={previewSrc} lang={activeUiLang} onReady={markPreview} />
              ) : null}
              {!previewHasImage && (
                <Skeleton className="absolute inset-0 h-full w-full rounded-cik-lg" />
              )}
              {generating && (
                <div
                  data-testid="story-share-loading-indicator"
                  className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-cik-bg/70 px-2 text-center backdrop-blur-sm"
                >
                  <Loader2 className="h-5 w-5 animate-spin text-cik-cta" aria-hidden="true" />
                  <span className="cik-caption-2 font-bold text-cik-text">{t.storyGenerating}</span>
                </div>
              )}
              {previewHasImage && (
                <div className="absolute inset-x-0 bottom-0 bg-cik-text px-3 py-3">
                  <p className="cik-caption-2 line-clamp-4 text-cik-bg">
                    {localized?.title ?? fact[baseLang].title}
                  </p>
                  <p className="cik-caption-2 mt-1 text-cik-bg">scrolly.live</p>
                  {providerLabel ? (
                    <p className="cik-caption-2 mt-1 text-cik-bg">{providerLabel}</p>
                  ) : null}
                </div>
              )}
            </div>

            {generating && !asset ? (
              <p className="cik-caption-2 mt-3 text-center text-cik-text-2">{t.storyGenerating}</p>
            ) : null}

            {downloadedFeedback && (
              <p className="cik-footnote mt-3 text-center text-cik-mint-text">
                {t.storyDownloadSavedToast}
              </p>
            )}

            {gifStatusMsg && (
              <p
                data-testid="story-gif-status"
                className="cik-footnote mt-2 text-center text-cik-text-2"
              >
                {gifStatusMsg}
              </p>
            )}

            {ogStoryStatusMsg && (
              <p
                data-testid="story-og-status"
                className="cik-footnote mt-2 text-center text-cik-mint-text"
              >
                {ogStoryStatusMsg}
              </p>
            )}

            <div className="mt-4 flex flex-col gap-2">
              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.96 }}
                disabled={sharingOgStory}
                aria-busy={sharingOgStory || generating}
                onClick={() => {
                  if (asset) {
                    void handleNativeShare();
                  } else {
                    void handleShareOrDownloadOgStory();
                  }
                }}
                data-testid="story-share-native-btn"
                className="cik-headline flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-cik-on-cta disabled:opacity-60"
              >
                {sharingOgStory || (generating && !asset) ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Share2 size={16} strokeWidth={2} aria-hidden="true" />
                )}
                <span>{t.storyShareNativeBtn}</span>
              </motion.button>

              {fact.gifUrl && (
                <motion.button
                  type="button"
                  whileTap={reduced ? undefined : { scale: 0.96 }}
                  disabled={downloadingGif}
                  onClick={() => void handleShareOrDownloadAnimatedGif()}
                  data-testid="story-animated-gif-btn"
                  className="cik-footnote flex h-11 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface-2 px-4 text-cik-text disabled:opacity-40"
                >
                  <Film size={16} strokeWidth={2} aria-hidden="true" />
                  <span>{downloadingGif ? t.storyGenerating : animatedGifBtnLabel}</span>
                </motion.button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <motion.button
                  type="button"
                  whileTap={reduced ? undefined : { scale: 0.96 }}
                  disabled={sharingOgStory}
                  onClick={() => {
                    if (asset) {
                      handleDownloadPng();
                    } else {
                      void handleShareOrDownloadOgStory();
                    }
                  }}
                  data-testid="story-download-btn"
                  className="cik-footnote flex h-11 items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3 text-cik-text disabled:opacity-50"
                >
                  {sharingOgStory || (generating && !asset) ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download size={16} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{t.storyDownloadBtn}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={reduced ? undefined : { scale: 0.96 }}
                  onClick={handleCopyLink}
                  data-testid="story-copy-link-btn"
                  data-share-url={canonicalCopyUrl}
                  className={`cik-footnote flex h-11 items-center justify-center gap-2 rounded-pill px-3 ${
                    copiedLink ? 'bg-cik-mint text-cik-mint-text' : 'bg-cik-surface-2 text-cik-text'
                  }`}
                >
                  {copiedLink ? (
                    <Check size={16} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Copy size={16} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{copiedLink ? t.copiedLink : t.storyCopyLinkBtn}</span>
                </motion.button>
              </div>

              {showQuickShareMenu && (
                <div
                  data-testid="story-quick-share-menu"
                  className="rounded-cik-lg bg-cik-pink p-3"
                >
                  <p className="cik-footnote mb-2 text-center text-cik-text">
                    {lang === 'tr' ? 'Görsel indi. Paylaş:' : 'Image saved. Share it:'}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={onButtonPop}
                      data-testid="story-quick-whatsapp"
                      className="cik-caption-1 flex h-11 items-center justify-center gap-1 rounded-pill bg-cik-mint px-2 text-cik-mint-text"
                    >
                      <MessageCircle size={16} strokeWidth={2} aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>
                    <a
                      href={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={onButtonPop}
                      data-testid="story-quick-x"
                      className="cik-caption-1 flex h-11 items-center justify-center gap-1 rounded-pill bg-cik-text px-2 text-cik-bg"
                    >
                      <Share2 size={16} strokeWidth={2} aria-hidden="true" />
                      <span>X</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      data-testid="story-quick-copy"
                      className="cik-caption-1 flex h-11 items-center justify-center gap-1 rounded-pill bg-cik-cta px-2 text-cik-on-cta"
                    >
                      <Copy size={16} strokeWidth={2} aria-hidden="true" />
                      <span>
                        {copiedLink
                          ? lang === 'tr'
                            ? 'Kopya'
                            : 'Copied'
                          : lang === 'tr'
                            ? 'Kopyala'
                            : 'Copy'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
