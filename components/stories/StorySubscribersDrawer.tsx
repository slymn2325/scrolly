'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  Mail,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { StoryLanguage, StorySubscriberRecord } from '@/types/story';

interface StorySubscribersDrawerProps {
  storyId: string;
  storyTitle: string;
  language: StoryLanguage;
  onClose: () => void;
  onSubscriberCountChange?: (storyId: string, nextCount: number) => void;
}

const PAGE_SIZE = 50;

function formatSubscribedAt(iso: string, isTr: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    const datePart = new Intl.DateTimeFormat(isTr ? 'tr-TR' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
    const timePart = new Intl.DateTimeFormat(isTr ? 'tr-TR' : 'en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${datePart} · ${timePart}`;
  } catch {
    return iso.slice(0, 16).replace('T', ' · ');
  }
}

export default function StorySubscribersDrawer({
  storyId,
  storyTitle,
  language,
  onClose,
  onSubscriberCountChange,
}: StorySubscribersDrawerProps) {
  const isTr = language === 'tr';
  const [subscribers, setSubscribers] = useState<StorySubscriberRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalUnfiltered, setTotalUnfiltered] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const fetchSubscribers = useCallback(
    async (opts: { offset: number; append: boolean; query: string }) => {
      if (opts.append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(opts.offset),
        });
        if (opts.query) {
          params.set('q', opts.query);
        }
        const res = await fetch(
          `/api/stories/${encodeURIComponent(storyId)}/subscribers?${params.toString()}`,
          {
            credentials: 'same-origin',
            cache: 'no-store',
          }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          total?: number;
          totalUnfiltered?: number;
          subscribers?: StorySubscriberRecord[];
        };
        if (!res.ok || !data.ok || !Array.isArray(data.subscribers)) {
          setErrorMsg(
            isTr
              ? 'Aboneler yüklenemedi. Lütfen tekrar dene.'
              : 'Failed to load subscribers. Please try again.'
          );
          return;
        }
        const nextTotal = Math.max(0, Number(data.total) || 0);
        const nextUnfiltered = Math.max(0, Number(data.totalUnfiltered) || 0);
        setTotal(nextTotal);
        setTotalUnfiltered(nextUnfiltered);
        setSubscribers((prev) =>
          opts.append ? [...prev, ...data.subscribers!] : data.subscribers!
        );
        onSubscriberCountChange?.(storyId, nextUnfiltered);
      } catch {
        setErrorMsg(
          isTr
            ? 'Bağlantı hatası. Aboneler yüklenemedi.'
            : 'Network error while loading subscribers.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [storyId, isTr, onSubscriberCountChange]
  );

  useEffect(() => {
    void fetchSubscribers({ offset: 0, append: false, query: debouncedQuery });
  }, [fetchSubscribers, debouncedQuery]);

  const handleDeleteSubscriber = async (subscriber: StorySubscriberRecord) => {
    setDeletingId(subscriber.id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/stories/${encodeURIComponent(storyId)}/subscribers?subscriberId=${encodeURIComponent(
          subscriber.id
        )}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const data = (await res.json()) as { ok?: boolean; total?: number };
      if (!res.ok || !data.ok) {
        setErrorMsg(
          isTr
            ? 'Abone silinemedi. Lütfen tekrar dene.'
            : 'Could not remove subscriber. Please try again.'
        );
        return;
      }
      setSubscribers((prev) => prev.filter((item) => item.id !== subscriber.id));
      const nextUnfiltered =
        typeof data.total === 'number'
          ? Math.max(0, data.total)
          : Math.max(0, totalUnfiltered - 1);
      setTotalUnfiltered(nextUnfiltered);
      setTotal((prev) => Math.max(0, prev - 1));
      onSubscriberCountChange?.(storyId, nextUnfiltered);
    } catch {
      setErrorMsg(
        isTr
          ? 'Abone silinirken ağ hatası oluştu.'
          : 'Network error while removing subscriber.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/stories/${encodeURIComponent(storyId)}/subscribers?format=csv`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        setErrorMsg(
          isTr
            ? 'CSV dışa aktarılamadı. Lütfen tekrar dene.'
            : 'Could not export CSV. Please try again.'
        );
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const filenameMatch = /filename="([^"]+)"/i.exec(disposition);
      const filename = filenameMatch?.[1] || `subscribers-${storyId}.csv`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setExported(true);
      setTimeout(() => setExported(false), 1800);
    } catch {
      setErrorMsg(
        isTr ? 'CSV indirilirken ağ hatası oluştu.' : 'Network error while exporting CSV.'
      );
    } finally {
      setExporting(false);
    }
  };

  const hasMore = subscribers.length < total;
  const leadsLabel = isTr
    ? `${totalUnfiltered} abone`
    : `${totalUnfiltered} ${totalUnfiltered === 1 ? 'lead' : 'leads'}`;

  return (
    <div
      className="fixed inset-0 z-modal flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={isTr ? 'Aboneler Paneli' : 'Subscribers Drawer'}
      data-testid="subscribers-drawer"
    >
      <div
        className="fixed inset-0 bg-midnight/35 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-full max-w-[540px] flex-col border-l border-cik-line bg-cik-surface shadow-cozy-lg">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-cik-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="truncate font-display text-base font-bold text-cik-text">
              {isTr ? `Aboneler · ${storyTitle}` : `Subscribers · ${storyTitle}`}
            </h2>
            <span
              data-testid="subscribers-count-badge"
              className="inline-flex shrink-0 items-center rounded-pill bg-cik-cta/12 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-cik-cta"
            >
              {leadsLabel}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting || totalUnfiltered === 0}
              data-testid="export-subscribers-csv"
              className="inline-flex items-center gap-1.5 rounded-ctl bg-cik-cta px-3.5 py-2 text-xs font-extrabold text-cik-on-cta transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : exported ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {exported
                  ? isTr
                    ? 'İndirildi'
                    : 'Exported'
                  : isTr
                    ? 'CSV İndir'
                    : 'Export CSV'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isTr ? 'Paneli kapat' : 'Close drawer'}
              className="rounded-ctl p-2 text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="border-b border-cik-line px-5 py-3.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cik-text-3"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isTr ? 'Abone e-postalarında ara...' : 'Search subscriber emails...'
              }
              aria-label={isTr ? 'Abone e-postalarında ara' : 'Search subscriber emails'}
              data-testid="subscribers-search-input"
              className="w-full rounded-ctl border border-cik-line bg-cik-bg-elevated py-2 pl-9 pr-8 text-xs font-medium text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-cta/25"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isTr ? 'Aramayı temizle' : 'Clear search'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-cik-text-3 hover:text-cik-text"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg ? (
          <div
            role="alert"
            className="mx-5 mt-3 flex items-center justify-between gap-2 rounded-ctl border border-cik-rose bg-cik-rose/60 px-3 py-2 text-xs font-bold text-cik-rose-text"
          >
            <span className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() =>
                void fetchSubscribers({ offset: 0, append: false, query: debouncedQuery })
              }
              className="shrink-0 underline"
            >
              {isTr ? 'Tekrar Dene' : 'Retry'}
            </button>
          </div>
        ) : null}

        {/* Subscribers Table / Body */}
        <div className="flex-1 overflow-y-auto px-5 py-2">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-xs font-bold text-cik-text-2">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-cik-cta" aria-hidden="true" />
              <span>{isTr ? 'Aboneler yükleniyor...' : 'Loading subscribers...'}</span>
            </div>
          ) : subscribers.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cik-line bg-cik-surface-2/60 px-6 py-12 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-cik-cta/12 text-cik-cta">
                {debouncedQuery ? (
                  <Search className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Mail className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <p className="text-sm font-bold text-cik-text">
                {debouncedQuery
                  ? isTr
                    ? 'Eşleşen abone bulunamadı'
                    : 'No matching subscribers'
                  : isTr
                    ? 'Henüz abone yok'
                    : 'No subscribers yet'}
              </p>
              <p className="mt-1 max-w-xs text-xs font-medium text-cik-text-2">
                {debouncedQuery
                  ? isTr
                    ? `"${debouncedQuery}" için sonuç bulunamadı.`
                    : `No subscriber emails match "${debouncedQuery}".`
                  : isTr
                    ? 'Okuyucular son slayttaki bülten formunu doldurduğunda e-postalar burada listelenir.'
                    : 'When readers subscribe on the final slide of this story, their emails will appear here.'}
              </p>
            </div>
          ) : (
            <>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-cik-line">
                    <th className="py-2.5 pr-3 text-[11px] font-bold uppercase tracking-wider text-cik-text-3">
                      {isTr ? 'E-posta' : 'Email'}
                    </th>
                    <th className="py-2.5 pr-3 text-[11px] font-bold uppercase tracking-wider text-cik-text-3">
                      {isTr ? 'Kayıt Tarihi' : 'Subscribed At'}
                    </th>
                    <th className="py-2.5 text-right text-[11px] font-bold uppercase tracking-wider text-cik-text-3">
                      {isTr ? 'İşlem' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cik-line/60">
                  {subscribers.map((subscriber) => (
                    <tr
                      key={subscriber.id}
                      data-testid={`subscriber-row-${subscriber.id}`}
                      className="group transition-colors hover:bg-cik-surface-2/60"
                    >
                      <td className="py-3 pr-3 text-xs font-semibold text-cik-text break-all">
                        {subscriber.email}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 font-mono text-[11px] font-medium tabular-nums text-cik-text-2">
                        {formatSubscribedAt(subscriber.subscribedAt, isTr)}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={deletingId === subscriber.id}
                          onClick={() => void handleDeleteSubscriber(subscriber)}
                          aria-label={
                            isTr
                              ? `${subscriber.email} abonesini sil`
                              : `Remove ${subscriber.email}`
                          }
                          data-testid={`delete-subscriber-${subscriber.id}`}
                          className="inline-flex items-center justify-center rounded-lg p-1.5 text-cik-text-3 transition-colors hover:bg-cik-rose/60 hover:text-cik-rose-text disabled:opacity-50"
                        >
                          {deletingId === subscriber.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {hasMore ? (
                <div className="py-4 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                      void fetchSubscribers({
                        offset: subscribers.length,
                        append: true,
                        query: debouncedQuery,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface-2 px-4 py-1.5 text-xs font-bold text-cik-text hover:bg-cik-cta/10 disabled:opacity-50"
                  >
                    {loadingMore ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isTr
                        ? `Daha Fazla Yükle (${total - subscribers.length})`
                        : `Load More (${total - subscribers.length} remaining)`}
                    </span>
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
