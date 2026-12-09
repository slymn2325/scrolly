import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import type { FactCard } from '@/types/fact';
import { buildFactHref, getFactPrimarySlug } from '@/utils/factsData';
import { getTurkishFactHref } from '@/utils/turkishSeo';

/** 2026-07-17 is puzzle #0, so 2026-11-17 is Scrolly Günlük #123. */
const DAILY_EPOCH_UTC = Date.UTC(2026, 6, 17);
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const PUBLIC_SITE_HOST = 'scrolly.live';
export const PUBLIC_SITE_ORIGIN = `https://${PUBLIC_SITE_HOST}`;

export interface UtmTagOptions {
  source: string;
  medium: string;
  campaign?: string;
  content?: string;
  term?: string;
}

/**
 * Append standardized UTM parameters to an absolute or relative URL without
 * overwriting unrelated query parameters.
 */
export function appendUtmParams(rawUrl: string, utm: UtmTagOptions): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  const isAbsolute = /^https?:\/\//i.test(trimmed);
  try {
    const parsed = new URL(trimmed, PUBLIC_SITE_ORIGIN);
    if (utm.source.trim()) parsed.searchParams.set('utm_source', utm.source.trim().toLowerCase());
    if (utm.medium.trim()) parsed.searchParams.set('utm_medium', utm.medium.trim().toLowerCase());
    if (utm.campaign?.trim()) {
      parsed.searchParams.set('utm_campaign', utm.campaign.trim().toLowerCase());
    }
    if (utm.content?.trim()) {
      parsed.searchParams.set('utm_content', utm.content.trim().slice(0, 80));
    }
    if (utm.term?.trim()) {
      parsed.searchParams.set('utm_term', utm.term.trim().slice(0, 80));
    }
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return trimmed;
  }
}

export function parseIsoDate(raw: string | null | undefined): string | null {
  const value = String(raw || '').trim();
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

export function dailyPuzzleNumber(isoDate: string): number {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return 0;
  const [year, month, day] = parsed.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, day);
  return Math.round((utc - DAILY_EPOCH_UTC) / 86_400_000);
}

export function istanbulTodayIso(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function canonicalFactShareUrl(
  slugOrFact: string | Pick<FactCard, 'id' | 'slug' | 'tr' | 'en'>,
  lang: 'tr' | 'en',
  utm: UtmTagOptions = { source: 'fact_share', medium: 'social', campaign: 'fact_card' }
): string {
  const baseUrl =
    typeof slugOrFact !== 'string'
      ? lang === 'tr'
        ? `${PUBLIC_SITE_ORIGIN}${getTurkishFactHref(slugOrFact)}`
        : `${PUBLIC_SITE_ORIGIN}${buildFactHref(getFactPrimarySlug(slugOrFact as FactCard), 'en')}`
      : `${PUBLIC_SITE_ORIGIN}${buildFactHref(slugOrFact, lang)}`;
  return appendUtmParams(baseUrl, utm);
}

export function dailyResultPath(isoDate: string, lang: 'tr' | 'en'): string {
  return lang === 'en' ? `/en/daily/${isoDate}` : `/gunluk/${isoDate}`;
}

export function dailyPlayHref(isoDate: string, lang: 'tr' | 'en'): string {
  const params = new URLSearchParams({ openQuiz: 'daily', quizDate: isoDate });
  if (lang === 'en') params.set('lang', 'en');
  return `/?${params.toString()}`;
}

export function buildDailyResultShareText(input: {
  lang: 'tr' | 'en';
  isoDate: string;
  results: boolean[];
  elapsedSec: number;
}): string {
  const number = dailyPuzzleNumber(input.isoDate);
  const grid = input.results.map((ok) => (ok ? '🟩' : '🟥')).join('');
  const correct = input.results.filter(Boolean).length;
  const total = input.results.length;
  const seconds = Math.max(0, Math.round(input.elapsedSec));
  const taggedUrl = appendUtmParams(
    `${PUBLIC_SITE_ORIGIN}${dailyResultPath(input.isoDate, input.lang)}`,
    { source: 'daily_share', medium: 'social', campaign: 'daily_quiz' }
  );
  if (input.lang === 'en') {
    return `Scrolly Daily #${number} ${grid} ${correct}/${total} ⏱ ${seconds}s ${taggedUrl}`;
  }
  return `Scrolly Günlük #${number} ${grid} ${correct}/${total} ⏱ ${seconds} sn ${taggedUrl}`;
}

export function duelInvitePath(code: string, lang: 'tr' | 'en'): string {
  const safe = String(code || '').trim().toUpperCase();
  return lang === 'en' ? `/en/duel/${safe}` : `/duello/${safe}`;
}

export function duelInviteUrl(
  code: string,
  lang: 'tr' | 'en',
  origin?: string,
  utm: UtmTagOptions = { source: 'duel_invite', medium: 'viral', campaign: 'duel_room' }
): string {
  const base = origin && /^https?:\/\//.test(origin) ? origin.replace(/\/$/, '') : PUBLIC_SITE_ORIGIN;
  return appendUtmParams(`${base}${duelInvitePath(code, lang)}`, utm);
}

export function duelJoinHref(code: string, lang: 'tr' | 'en'): string {
  const params = new URLSearchParams({ tab: 'duel', room: code.trim().toUpperCase() });
  if (lang === 'en') params.set('lang', 'en');
  return `/?${params.toString()}`;
}

function cleanInviteName(name: string): string {
  let out = '';
  const source = String(name || '');
  for (let i = 0; i < source.length && out.length < 24; i += 1) {
    const code = source.charCodeAt(i);
    const ch = source[i];
    if (code < 32 || ch === '<' || ch === '>') continue;
    out += ch;
  }
  return out.trim();
}

export function duelInviteTitle(name: string, lang: 'tr' | 'en'): string {
  const clean = cleanInviteName(name);
  if (lang === 'en') {
    return clean ? `${clean} challenged you to a Scrolly duel` : 'You are invited to a Scrolly duel';
  }
  return clean ? `${clean} seni Scrolly düellosuna çağırdı` : 'Seni Scrolly düellosuna çağırdı';
}

export type OgStoryTarget =
  | { kind: 'fact'; slug: string; lang?: string }
  | { kind: 'learn'; pair: string; slug: string; lang?: string }
  | {
      kind: 'daily';
      lang?: string;
      date?: string;
      puzzle?: number;
      score?: number;
      results?: string;
      streak?: number;
    }
  | {
      kind: 'duel';
      code?: string;
      mode?: '1v1' | 'arena' | 'duel';
      lang?: string;
      host?: string;
      category?: string;
      title?: string;
      players?: number;
      questions?: number;
    };

export function buildOgImagePath(
  target: OgStoryTarget,
  format: 'story' | 'card' = 'story'
): string {
  const params = new URLSearchParams();
  if (format === 'story') {
    params.set('format', 'story');
  }

  if (target.kind === 'fact') {
    if (target.lang) params.set('lang', target.lang);
    const qs = params.toString();
    return `/api/og/fact/${encodeURIComponent(target.slug)}${qs ? `?${qs}` : ''}`;
  }

  if (target.kind === 'learn') {
    if (target.lang) params.set('lang', target.lang);
    const qs = params.toString();
    return `/api/og/learn/${encodeURIComponent(target.pair)}/${encodeURIComponent(target.slug)}${qs ? `?${qs}` : ''}`;
  }

  if (target.kind === 'daily') {
    if (target.lang) params.set('lang', target.lang);
    if (target.date) params.set('date', target.date);
    if (typeof target.puzzle === 'number') params.set('puzzle', String(target.puzzle));
    if (typeof target.score === 'number') params.set('score', String(target.score));
    if (target.results) params.set('results', target.results);
    if (typeof target.streak === 'number') params.set('streak', String(target.streak));
    const qs = params.toString();
    return `/api/og/daily${qs ? `?${qs}` : ''}`;
  }

  if (target.code) params.set('code', target.code);
  if (target.mode) params.set('mode', target.mode);
  if (target.lang) params.set('lang', target.lang);
  if (target.host) params.set('host', target.host);
  if (target.category) params.set('category', target.category);
  if (target.title) params.set('title', target.title);
  if (typeof target.players === 'number') params.set('players', String(target.players));
  if (typeof target.questions === 'number') params.set('questions', String(target.questions));
  const qs = params.toString();
  return `/api/og/duel${qs ? `?${qs}` : ''}`;
}

export async function shareOrDownloadOgStoryImage(options: {
  ogUrl: string;
  filename: string;
  title: string;
  text: string;
  url: string;
}): Promise<{ ok: boolean; method: 'shared' | 'downloaded' | 'aborted' | 'error' }> {
  if (typeof window === 'undefined') {
    return { ok: false, method: 'error' };
  }

  try {
    const res = await clientFetch(options.ogUrl, {
      cache: 'no-store',
      timeoutMs: CLIENT_FETCH_TIMEOUTS.media,
    });
    if (!res.ok) {
      return { ok: false, method: 'error' };
    }
    const blob = await res.blob();
    const safeFilename = options.filename.endsWith('.png')
      ? options.filename
      : `${options.filename}.png`;
    const file = new File([blob], safeFilename, { type: 'image/png' });

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title: options.title,
          text: options.text,
          url: options.url,
        });
        return { ok: true, method: 'shared' };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { ok: false, method: 'aborted' };
        }
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = safeFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return { ok: true, method: 'downloaded' };
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    }
  } catch {
    return { ok: false, method: 'error' };
  }
}
