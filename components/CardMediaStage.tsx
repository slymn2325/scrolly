'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import AccessibleLoopVideo from '@/components/AccessibleLoopVideo';
import { motionVideoUrl, staticPosterUrl } from '@/utils/cardMediaUrl';
import { usePrefersReducedMotion } from '@/utils/usePrefersReducedMotion';

/** Card stage widths: phone, tablet, lg 520, xl 560. Not 100vw. */
const CARD_IMAGE_SIZES =
  '(min-width: 1280px) 560px, (min-width: 1024px) 520px, (min-width: 768px) 720px, 390px';
const VISIBLE_BEFORE_VIDEO_MS = 600;

type NetworkConnection = EventTarget & { saveData?: boolean };

function networkConnection(): NetworkConnection | null {
  if (typeof navigator === 'undefined') return null;
  const connection = (navigator as Navigator & { connection?: NetworkConnection }).connection;
  return connection ?? null;
}

function isSaveDataEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  return networkConnection()?.saveData === true;
}

export default function CardMediaStage({
  url,
  posterUrl,
  mediaType,
  isActive,
  title,
  failed = false,
  empty = false,
  priority = false,
  testId = 'card-topic-gif',
  onFailed,
}: {
  url?: string | null;
  posterUrl?: string | null;
  mediaType?: string | null;
  mediaSource?: string | null;
  isActive: boolean;
  title: string;
  failed?: boolean;
  empty?: boolean;
  /** First card: preload the still poster. Next.js 16 name for the old priority prop. */
  priority?: boolean;
  testId?: string;
  onFailed?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [posterFailed, setPosterFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [allowMotion, setAllowMotion] = useState(false);
  const [saveData, setSaveData] = useState(false);
  const poster = failed ? null : staticPosterUrl(url, posterUrl);
  const videoUrl = failed || videoFailed ? null : motionVideoUrl(url, mediaType);
  const showPoster = Boolean(poster) && !posterFailed;
  const preloadPoster = priority && !poster?.includes('magnifying-glass');
  const showVideo = Boolean(videoUrl) && isActive && !saveData && (allowMotion || reducedMotion);
  const showFallback = !showPoster && !showVideo && (failed || empty || posterFailed);

  useEffect(() => {
    setPosterFailed(false);
    setVideoFailed(false);
  }, [url, posterUrl]);

  useEffect(() => {
    const root = rootRef.current;
    let timerId = 0;
    let cancelled = false;
    setAllowMotion(false);
    setSaveData(isSaveDataEnabled());

    const clearTimer = () => {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
    };
    const stop = () => {
      clearTimer();
      if (!cancelled) setAllowMotion(false);
    };
    const arm = () => {
      clearTimer();
      if (isSaveDataEnabled()) {
        stop();
        return;
      }
      timerId = window.setTimeout(() => {
        if (!cancelled && !isSaveDataEnabled()) setAllowMotion(true);
      }, VISIBLE_BEFORE_VIDEO_MS);
    };

    if (!isActive || !videoUrl || !root || isSaveDataEnabled()) {
      return () => {
        cancelled = true;
        clearTimer();
      };
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        const visible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.55);
        if (visible) arm();
        else stop();
      },
      { threshold: [0, 0.55, 1] }
    );
    observer.observe(root);

    const onConnectionChange = () => {
      const nextSaveData = isSaveDataEnabled();
      setSaveData(nextSaveData);
      if (nextSaveData) stop();
    };
    const connection = networkConnection();
    connection?.addEventListener('change', onConnectionChange);

    return () => {
      cancelled = true;
      clearTimer();
      observer.disconnect();
      connection?.removeEventListener('change', onConnectionChange);
    };
  }, [isActive, videoUrl]);

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-0 bg-gradient-to-br from-cik-pink/55 via-cik-surface-2 to-cik-bg"
    >
      {showPoster && poster ? (
        <Image
          src={poster}
          alt={title}
          fill
          preload={preloadPoster}
          fetchPriority={preloadPoster ? 'high' : 'auto'}
          loading={preloadPoster ? undefined : isActive ? 'eager' : 'lazy'}
          sizes={CARD_IMAGE_SIZES}
          data-testid={testId}
          onError={() => {
            setPosterFailed(true);
            if (!videoUrl) onFailed?.();
          }}
          className="pointer-events-none absolute inset-0 z-[2] h-full w-full rounded-none object-cover lg:rounded-t-[28px]"
        />
      ) : null}
      {showVideo && videoUrl ? (
        <AccessibleLoopVideo
          src={videoUrl}
          poster={poster || undefined}
          active={isActive && (allowMotion || reducedMotion)}
          preload="none"
          testId="card-topic-video"
          buttonClassName="absolute right-3 top-3 z-20"
          onError={() => {
            setVideoFailed(true);
            if (posterFailed || !poster) onFailed?.();
          }}
          className="pointer-events-none absolute inset-0 z-[3] h-full w-full rounded-none object-cover lg:rounded-t-[28px]"
        />
      ) : null}
      {showFallback ? (
        <div
          data-testid="card-media-fallback"
          className="absolute inset-0 z-[2] flex items-end bg-gradient-to-br from-cik-pink/90 via-cik-surface-2/85 to-cik-bg/95 p-5"
        >
          <p className="font-display text-2xl font-semibold leading-tight text-cik-text line-clamp-3">{title}</p>
        </div>
      ) : null}
    </div>
  );
}
