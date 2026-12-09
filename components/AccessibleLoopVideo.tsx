'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import MediaMotionToggle from '@/components/MediaMotionToggle';
import { prefersReducedMotionNow, usePrefersReducedMotion } from '@/utils/usePrefersReducedMotion';

export interface AccessibleLoopVideoProps {
  src?: string;
  poster?: string;
  active?: boolean;
  loop?: boolean;
  muted?: boolean;
  playsInline?: boolean;
  preload?: 'none' | 'metadata' | 'auto';
  className?: string;
  buttonClassName?: string;
  lang?: string;
  pauseLabel?: string;
  playLabel?: string;
  testId?: string;
  buttonTestId?: string;
  onLoadedData?: React.ReactEventHandler<HTMLVideoElement>;
  onError?: React.ReactEventHandler<HTMLVideoElement>;
}

export default function AccessibleLoopVideo({
  src,
  poster,
  active = true,
  loop = true,
  muted = true,
  playsInline = true,
  preload = 'none',
  className = '',
  buttonClassName = 'absolute right-3 top-3 z-20',
  lang,
  pauseLabel,
  playLabel,
  testId,
  buttonTestId = 'media-motion-toggle',
  onLoadedData,
  onError,
}: AccessibleLoopVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(() => !active || prefersReducedMotionNow());

  // Reset manual override if OS reduced-motion is turned on
  useEffect(() => {
    if (reducedMotion) {
      setUserPaused(null);
    }
  }, [reducedMotion]);

  // Reset manual override when media source changes
  useEffect(() => {
    setUserPaused(null);
  }, [src]);

  const effectiveReduced = reducedMotion || prefersReducedMotionNow();
  const desiredPaused = userPaused !== null ? userPaused : effectiveReduced;
  const shouldPlay = active && !desiredPaused;

  useEffect(() => {
    const node = videoRef.current;
    if (!node) return;

    if (!shouldPlay) {
      node.pause();
      setIsPaused(true);
      return;
    }

    const playPromise = node.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setIsPaused(node.paused);
        })
        .catch(() => {
          setIsPaused(true);
        });
    } else {
      setIsPaused(node.paused);
    }
  }, [shouldPlay, src]);

  const handleToggle = useCallback(() => {
    const node = videoRef.current;
    if (isPaused) {
      setUserPaused(false);
      if (node) {
        const playPromise = node.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              setIsPaused(node.paused);
            })
            .catch(() => {
              setIsPaused(true);
            });
        } else {
          setIsPaused(node.paused);
        }
      } else {
        setIsPaused(false);
      }
    } else {
      setUserPaused(true);
      if (node) {
        node.pause();
      }
      setIsPaused(true);
    }
  }, [isPaused]);

  return (
    <>
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        autoPlay={shouldPlay}
        loop={loop}
        muted={muted}
        playsInline={playsInline}
        preload={preload}
        data-testid={testId}
        onPlay={() => setIsPaused(false)}
        onPause={() => setIsPaused(true)}
        onLoadedData={onLoadedData}
        onError={onError}
        className={className}
      />
      <MediaMotionToggle
        paused={isPaused}
        onToggle={handleToggle}
        lang={lang}
        pauseLabel={pauseLabel}
        playLabel={playLabel}
        testId={buttonTestId}
        className={buttonClassName}
      />
    </>
  );
}
