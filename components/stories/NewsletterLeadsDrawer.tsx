'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, Mail, X } from 'lucide-react';
import type { StoryLanguage, StoryNewsletterLead } from '@/types/story';

interface NewsletterLeadsDrawerProps {
  open: boolean;
  storyId: string | null;
  storyTitle: string;
  language: StoryLanguage;
  onClose: () => void;
}

function formatLeadDate(iso: string, language: StoryLanguage): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  try {
    return new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(ms));
  } catch {
    return iso.slice(0, 10);
  }
}

export default function NewsletterLeadsDrawer({
  open,
  storyId,
  storyTitle,
  language,
  onClose,
}: NewsletterLeadsDrawerProps) {
  const isTr = language === 'tr';
  const [loading, setLoading] = useState(false);
  const [leads, setLeads] = useState<StoryNewsletterLead[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchLeads = useCallback(async () => {
    if (!storyId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}/leads`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        leads?: StoryNewsletterLead[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(
          isTr ? 'Abone listesi yüklenemedi.' : 'Could not load newsletter leads.'
        );
        return;
      }
      setLeads(Array.isArray(data.leads) ? data.leads : []);
    } catch {
      setErrorMsg(
        isTr ? 'Bağlantı hatası: aboneler alınamadı.' : 'Network error loading leads.'
      );
    } finally {
      setLoading(false);
    }
  }, [storyId, isTr]);

  useEffect(() => {
    if (!open || !storyId) return;
    void fetchLeads();
  }, [open, storyId, fetchLeads]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !storyId) return null;

  const csvDownloadUrl = `/api/stories/${encodeURIComponent(storyId)}/leads?format=csv`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="newsletter-leads-drawer-title"
      data-testid="newsletter-leads-drawer"
      className="cik-scrim pointer-events-auto fixed inset-0 z-[100] flex items-center justify-end p-3 backdrop-blur-[2px] sm:p-6"
      onClick={onClose}
    >
      <aside
        className="pointer-events-auto relative z-10 flex max-h-[88dvh] w-full max-w-[380px] flex-col gap-4 rounded-3xl border border-cik-line bg-cik-bg-elevated p-5 text-cik-text shadow-e3 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 border-b border-cik-line pb-3.5">
          <div className="min-w-0">
            <h2
              id="newsletter-leads-drawer-title"
              className="cik-headline truncate text-cik-text"
            >
              {isTr ? 'Bülten Aboneleri' : 'Newsletter Leads'}
            </h2>
            <p className="truncate text-[11px] font-semibold text-cik-text-2">
              {storyTitle}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={csvDownloadUrl}
              download={`scrolly-leads-${storyId}.csv`}
              data-testid="newsletter-leads-export-csv"
              className="scrolly-tactile inline-flex items-center gap-1.5 rounded-pill bg-cik-cta px-3.5 py-1.5 text-xs font-extrabold text-cik-on-cta"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isTr ? 'CSV İndir' : 'Export CSV'}</span>
            </a>
            <button
              type="button"
              aria-label={isTr ? 'Kapat' : 'Close'}
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-pill border border-cik-line bg-cik-surface text-cik-text-2 transition hover:text-cik-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs font-bold text-cik-text-2">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-cik-cta" aria-hidden="true" />
              <span>{isTr ? 'Aboneler yükleniyor...' : 'Loading leads...'}</span>
            </div>
          ) : errorMsg ? (
            <p
              role="alert"
              className="rounded-xl border border-cik-rose-text/20 bg-cik-rose px-3 py-2.5 text-xs font-bold text-cik-rose-text"
            >
              {errorMsg}
            </p>
          ) : leads.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-cik-line bg-cik-surface-2 px-4 py-8 text-center">
              <Mail className="h-5 w-5 text-cik-text-3" aria-hidden="true" />
              <p className="text-xs font-bold text-cik-text">
                {isTr ? 'Henüz bülten abonesi yok' : 'No newsletter leads yet'}
              </p>
              <p className="text-[11px] font-medium text-cik-text-2">
                {isTr
                  ? 'Okuyucular son slayttaki bülten formuna e-posta bıraktığında burada görünecek.'
                  : 'Subscriber emails submitted on the final slide CTA will appear here.'}
              </p>
            </div>
          ) : (
            <ul
              data-testid="newsletter-leads-list"
              className="flex flex-col divide-y divide-cik-line"
            >
              {leads.map((lead) => (
                <li
                  key={lead.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="truncate text-[13px] font-medium text-cik-text">
                    {lead.email}
                  </span>
                  <span className="shrink-0 text-xs font-medium tabular-nums text-cik-text-2">
                    {formatLeadDate(lead.createdAt, language)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
