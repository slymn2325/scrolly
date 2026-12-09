'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ChevronRight } from 'lucide-react';
import type { Language } from '@/i18n/translations';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { deriveLiveNotifications, type LiveNotificationItem } from '@/lib/notifications';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import { getDueLocalSrsItems, SRS_UPDATED_EVENT } from '@/utils/srsQueue';
import { loadUserMemory } from '@/utils/userMemory';
import NotificationsSheet, { NotificationBadgeIcon } from '@/components/NotificationsSheet';

const READ_IDS_KEY = 'scrolly_notif_read_ids_v1';
const MAX_STORED_READ_IDS = 100;

function readStoredReadIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(READ_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    );
  } catch {
    return new Set();
  }
}

function writeStoredReadIds(ids: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const list = Array.from(ids).slice(-MAX_STORED_READ_IDS);
    window.localStorage.setItem(READ_IDS_KEY, JSON.stringify(list));
  } catch {
    // Ignore private-mode storage failures.
  }
}

function buildClientFallbackNotifications(lang: Language): LiveNotificationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const memory = loadUserMemory();
    const dueVocab = getDueLocalSrsItems('vocab');
    const latestDueVocabAt =
      dueVocab.length > 0 ? dueVocab[dueVocab.length - 1]?.nextReviewAt ?? null : null;

    return deriveLiveNotifications({
      lang,
      streak: memory.streakDays,
      lastActiveDate: memory.lastActiveDate || null,
      lastVisitDate: memory.lastVisitDate || null,
      lastDailyQuizDate: memory.lastDailyQuizDate || null,
      xp: memory.xp,
      seenCount: memory.seenIds.length,
      badges: memory.badges,
      dueVocabCount: dueVocab.length,
      latestDueVocabAt,
    });
  } catch {
    return [];
  }
}

export default function NotificationsBell({
  lang,
  uiLang,
}: {
  lang: Language;
  uiLang?: EnabledLanguageCode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notes, setNotes] = useState<LiveNotificationItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const activeUiLang = normalizeEnabledLanguage(uiLang) ?? lang;
  const noteLang: Language = activeUiLang === 'tr' ? 'tr' : 'en';
  const chrome = getUiChromeCopy(activeUiLang);

  const loadLiveNotifications = useCallback(async () => {
    try {
      const res = await fetch(`/api/notifications?lang=${noteLang}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setNotes(buildClientFallbackNotifications(noteLang));
        return;
      }
      const json = (await res.json()) as {
        ok?: boolean;
        source?: string;
        items?: LiveNotificationItem[];
      };
      if (json.ok && json.source === 'postgres' && Array.isArray(json.items)) {
        setNotes(json.items);
        return;
      }
      setNotes(buildClientFallbackNotifications(noteLang));
    } catch {
      setNotes(buildClientFallbackNotifications(noteLang));
    }
  }, [noteLang]);

  useEffect(() => {
    setReadIds(readStoredReadIds());
  }, []);

  useEffect(() => {
    void loadLiveNotifications();
  }, [loadLiveNotifications]);

  useEffect(() => {
    if (menuOpen || sheetOpen) {
      void loadLiveNotifications();
    }
  }, [menuOpen, sheetOpen, loadLiveNotifications]);

  useEffect(() => {
    const onRefresh = () => {
      void loadLiveNotifications();
    };
    window.addEventListener('scrolly-auth-changed', onRefresh);
    window.addEventListener(SRS_UPDATED_EVENT, onRefresh);
    return () => {
      window.removeEventListener('scrolly-auth-changed', onRefresh);
      window.removeEventListener(SRS_UPDATED_EVENT, onRefresh);
    };
  }, [loadLiveNotifications]);

  useEffect(() => {
    const onChromeBlock = (event: Event) => {
      const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      if (open) setMenuOpen(false);
    };
    window.addEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
    return () => window.removeEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenuOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);

  const markRead = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      writeStoredReadIds(next);
      return next;
    });
  };

  const markAll = () => {
    if (notes.length === 0) return;
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const note of notes) {
        next.add(note.id);
      }
      writeStoredReadIds(next);
      return next;
    });
  };

  const handleManageDigest = () => {
    setMenuOpen(false);
    setSheetOpen(false);
    window.dispatchEvent(
      new CustomEvent('scrolly-open-tab', { detail: { tab: 'diploma', section: 'settings' } })
    );
  };

  const unread = notes.filter((note) => !readIds.has(note.id)).length;
  const label =
    unread > 0 ? `${chrome.notifications} (${unread})` : chrome.notifications;

  return (
    <>
      <div ref={rootRef} className="relative shrink-0">
        <button
          ref={buttonRef}
          type="button"
          data-testid="home-bell-btn"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2 lg:h-9 lg:w-9"
        >
          <Bell size={18} strokeWidth={2} aria-hidden="true" className="h-[18px] w-[18px] lg:h-5 lg:w-5" />
          {unread > 0 && (
            <span
              data-testid="home-bell-unread-badge"
              className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cik-cta px-1 text-[10px] font-semibold leading-none text-cik-on-cta"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>

        {menuOpen ? (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[80] lg:hidden"
              onClick={() => setMenuOpen(false)}
              onWheel={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchMove={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            />
            <div
              role="menu"
              aria-label={chrome.notifications}
              data-testid="notifications-dropdown"
              data-scroll-contain="true"
              onWheel={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              className="scrollbar-thin overscroll-contain pointer-events-auto absolute right-0 top-full z-[90] mt-2 max-h-[70dvh] w-80 max-w-[calc(100vw-24px)] overflow-y-auto rounded-2xl border border-cik-line bg-cik-surface p-2.5 text-cik-text shadow-2xl outline-none ring-0 focus:outline-none focus:ring-0"
            >
              <div className="flex items-center justify-between gap-2 border-b border-cik-line px-2 pb-2 pt-1">
                <span className="text-xs font-extrabold">{chrome.notifications}</span>
                {notes.length > 0 ? (
                  <button
                    type="button"
                    onClick={markAll}
                    disabled={unread === 0}
                    className="text-[11px] font-bold text-cik-cta hover:underline focus:outline-none disabled:text-cik-text-2 disabled:no-underline"
                  >
                    {chrome.markAllRead}
                  </button>
                ) : null}
              </div>

              {notes.length === 0 ? (
                <div
                  data-testid="notifications-dropdown-empty"
                  className="px-3 py-5 text-center"
                >
                  <p className="text-xs font-bold text-cik-text">
                    {noteLang === 'tr' ? 'Bildirim yok' : 'Nothing new'}
                  </p>
                  <p className="mt-1 text-[11px] text-cik-text-2">
                    {noteLang === 'tr'
                      ? 'Seri, kelime tekrarı ve Günlük Sprint hatırlatmaları burada görünür.'
                      : 'Streak, Word Lab review, and Daily Sprint reminders will appear here.'}
                  </p>
                </div>
              ) : (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {notes.map((note) => {
                    const isRead = readIds.has(note.id);
                    return (
                      <li key={note.id}>
                        <button
                          type="button"
                          onClick={() => {
                            if (!isRead) markRead(note.id);
                          }}
                          className={`flex w-full items-start gap-2.5 rounded-xl px-2 py-2 text-left transition-colors ${
                            isRead
                              ? 'opacity-75 hover:bg-cik-surface-2'
                              : 'bg-cik-surface-2 hover:bg-cik-surface'
                          }`}
                        >
                          <span className="relative mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cik-line bg-cik-surface">
                            <NotificationBadgeIcon id={note.kind} size={14} />
                            {!isRead ? (
                              <span
                                aria-hidden="true"
                                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-cik-cta"
                              />
                            ) : null}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <p
                                className={`min-w-0 truncate text-xs font-bold ${
                                  isRead ? 'text-cik-text-2' : 'text-cik-text'
                                }`}
                              >
                                {note.title}
                              </p>
                              <time
                                dateTime={note.timestamp}
                                className="shrink-0 text-[10px] font-semibold text-cik-text-3"
                              >
                                {note.when}
                              </time>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-cik-text-2">
                              {note.body}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="button"
                data-testid="notifications-see-all-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  requestAnimationFrame(() => setSheetOpen(true));
                }}
                className="mt-1.5 flex w-full items-center justify-between rounded-xl border-t border-cik-line px-2.5 py-2.5 text-xs font-extrabold text-cik-cta hover:bg-cik-surface-2 focus:outline-none"
              >
                <span>{`${chrome.seeAll} →`}</span>
                <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : null}
      </div>

      <NotificationsSheet
        open={sheetOpen}
        lang={noteLang}
        uiLang={activeUiLang}
        notes={notes}
        readIds={readIds}
        onClose={() => setSheetOpen(false)}
        onMarkRead={markRead}
        onMarkAll={markAll}
        onManageDigest={handleManageDigest}
      />
    </>
  );
}
