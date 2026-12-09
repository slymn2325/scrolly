'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type AnnouncePoliteness = 'polite' | 'assertive';
export type AnnounceFn = (message: string, politeness?: AnnouncePoliteness) => void;

const NOOP_ANNOUNCE: AnnounceFn = () => {};

const LiveAnnouncerContext = createContext<AnnounceFn>(NOOP_ANNOUNCE);

const REANNOUNCE_DELAY_MS = 50;

export function LiveAnnouncerProvider({ children }: { children: React.ReactNode }) {
  const [politeMessage, setPoliteMessage] = useState('');
  const [assertiveMessage, setAssertiveMessage] = useState('');

  const politeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assertiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (politeTimerRef.current) {
        clearTimeout(politeTimerRef.current);
      }
      if (assertiveTimerRef.current) {
        clearTimeout(assertiveTimerRef.current);
      }
    };
  }, []);

  const announce = useCallback<AnnounceFn>((rawMessage, politeness = 'polite') => {
    const cleanMessage = rawMessage.trim();
    if (!cleanMessage) return;

    if (politeness === 'assertive') {
      if (assertiveTimerRef.current) {
        clearTimeout(assertiveTimerRef.current);
      }
      setAssertiveMessage('');
      assertiveTimerRef.current = setTimeout(() => {
        assertiveTimerRef.current = null;
        setAssertiveMessage(cleanMessage);
      }, REANNOUNCE_DELAY_MS);
      return;
    }

    if (politeTimerRef.current) {
      clearTimeout(politeTimerRef.current);
    }
    setPoliteMessage('');
    politeTimerRef.current = setTimeout(() => {
      politeTimerRef.current = null;
      setPoliteMessage(cleanMessage);
    }, REANNOUNCE_DELAY_MS);
  }, []);

  return (
    <LiveAnnouncerContext.Provider value={announce}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="live-announcer-polite"
        className="sr-only"
      >
        {politeMessage}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="live-announcer-assertive"
        className="sr-only"
      >
        {assertiveMessage}
      </div>
    </LiveAnnouncerContext.Provider>
  );
}

export function useAnnounce(): AnnounceFn {
  return useContext(LiveAnnouncerContext);
}
