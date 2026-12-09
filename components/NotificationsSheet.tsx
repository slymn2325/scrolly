'use client';

import React, { useEffect } from 'react';
import { Award, Bell, BookOpen, ChevronRight, Flame, Mail, Sparkles, Swords, Target, Trophy } from 'lucide-react';
import type { Language } from '@/i18n/translations';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import type { EnabledLanguageCode } from '@/lib/languages';
import type { LiveNotificationItem } from '@/lib/notifications';
import EmptyState from '@/components/cikartma/EmptyState';
import Sheet from '@/components/cikartma/Sheet';

export function NotificationBadgeIcon({
  id,
  size = 16,
}: {
  id: string;
  size?: number;
}) {
  const kind = id.includes(':') ? id.split(':')[0] : id;
  switch (kind) {
    case 'streak':
      return <Flame size={size} strokeWidth={2.2} className="notif-icon-amber" aria-hidden="true" />;
    case 'league':
      return <Trophy size={size} strokeWidth={2.2} className="notif-icon-amber" aria-hidden="true" />;
    case 'badge':
      return <Award size={size} strokeWidth={2.2} className="notif-icon-emerald" aria-hidden="true" />;
    case 'duel':
      return <Swords size={size} strokeWidth={2.2} className="notif-icon-rose" aria-hidden="true" />;
    case 'sets':
      return <Sparkles size={size} strokeWidth={2.2} className="notif-icon-indigo" aria-hidden="true" />;
    case 'vocab':
      return <BookOpen size={size} strokeWidth={2.2} className="notif-icon-indigo" aria-hidden="true" />;
    case 'daily':
      return <Target size={size} strokeWidth={2.2} className="notif-icon-emerald" aria-hidden="true" />;
    default:
      return <Bell size={size} strokeWidth={2.2} className="notif-icon-indigo" aria-hidden="true" />;
  }
}

interface NotificationsSheetProps {
  open: boolean;
  lang: Language;
  uiLang?: EnabledLanguageCode;
  notes: LiveNotificationItem[];
  readIds: ReadonlySet<string>;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAll: () => void;
  onManageDigest: () => void;
}

export default function NotificationsSheet({
  open,
  lang,
  uiLang,
  notes,
  readIds,
  onClose,
  onMarkRead,
  onMarkAll,
  onManageDigest,
}: NotificationsSheetProps) {
  const chrome = getUiChromeCopy(uiLang ?? lang);
  const title = chrome.notifications;
  const unreadCount = notes.filter((note) => !readIds.has(note.id)).length;

  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: false } }));
    };
  }, [open]);

  const markAllLabel =
    notes.length > 0 && unreadCount === 0
      ? lang === 'tr'
        ? 'Hepsi okundu'
        : 'All caught up'
      : chrome.markAllRead;

  const digestTitle = lang === 'tr' ? 'Haftalık özet e-postası' : 'Weekly digest email';
  const digestDescription =
    lang === 'tr'
      ? 'Her hafta en çok yanılınan 5 gerçek ve 1 kelime kartı al'
      : 'Get the top 5 missed facts and 1 word card every week';
  const digestManageLabel = lang === 'tr' ? 'Yönet' : 'Manage';

  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <div data-testid="notification-center" className="flex flex-col gap-3">
        {notes.length > 0 ? (
          <div>
            <button
              type="button"
              data-testid="notifications-mark-all-btn"
              onClick={onMarkAll}
              disabled={unreadCount === 0}
              className={`cik-footnote inline-flex h-9 items-center font-semibold transition-colors ${
                unreadCount === 0
                  ? 'cursor-default text-cik-text-2'
                  : 'text-cik-cta hover:underline'
              }`}
            >
              {markAllLabel}
            </button>
          </div>
        ) : null}

        {notes.length === 0 ? (
          <EmptyState
            title={lang === 'tr' ? 'Bildirim yok' : 'Nothing new'}
            body={
              lang === 'tr'
                ? 'Seri, Kelime Laboratuvarı tekrarları ve Günlük Sprint hatırlatmaları burada görünür.'
                : 'Live reminders for your streak, Word Lab reviews, and Daily Sprint will appear here.'
            }
            imageSrc="/assets/fluent/empty-nest.png"
          />
        ) : (
          <ul className="flex flex-col gap-2.5">
            {notes.map((note) => {
              const isRead = readIds.has(note.id);
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    data-testid={`notification-item-${note.kind}`}
                    data-read={isRead ? 'true' : 'false'}
                    onClick={() => {
                      if (!isRead) onMarkRead(note.id);
                    }}
                    className={`flex min-h-[64px] w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                      isRead
                        ? 'border-cik-line/70 bg-cik-bg'
                        : 'border-cik-line bg-cik-surface-2 hover:border-cik-cta/40'
                    }`}
                  >
                    <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cik-line bg-cik-surface shadow-sm">
                      <NotificationBadgeIcon id={note.kind} size={17} />
                      {!isRead ? (
                        <span
                          aria-hidden="true"
                          data-testid={`notification-unread-dot-${note.kind}`}
                          className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-cik-cta ring-2 ring-cik-surface"
                        />
                      ) : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`cik-headline min-w-0 truncate ${
                            isRead ? 'text-cik-text-2' : 'text-cik-text'
                          }`}
                        >
                          {note.title}
                        </p>
                        <time
                          dateTime={note.timestamp}
                          className="cik-caption-2 shrink-0 text-cik-text-3"
                        >
                          {note.when}
                        </time>
                      </div>
                      <p className="cik-subhead mt-0.5 text-cik-text-2">{note.body}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div
          data-testid="notification-digest-callout"
          className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-cik-line bg-cik-surface p-3.5 shadow-sm"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cik-pink text-cik-cta">
              <Mail size={17} strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="cik-headline text-cik-text">{digestTitle}</h3>
              <p className="cik-caption-2 mt-0.5 text-cik-text-2">{digestDescription}</p>
            </div>
          </div>
          <button
            type="button"
            data-testid="notification-digest-manage-btn"
            onClick={onManageDigest}
            className="cik-footnote inline-flex shrink-0 items-center gap-0.5 rounded-lg px-2 py-2 font-semibold text-cik-cta transition-colors hover:bg-cik-surface-2"
          >
            <span>{digestManageLabel}</span>
            <ChevronRight size={16} strokeWidth={2.3} aria-hidden="true" />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
