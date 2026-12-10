import { redactSecrets } from '@/lib/media/filters';
import {
  consumeHourlyGifQuotaServer,
  getHourlyGifQuotaStatusServer,
  isProviderCircuitOpen,
  markGifHourlyQuotaExhaustedServer,
  recordProviderOutcome,
} from '@/lib/media/quota';

const WIKIMEDIA_UA = 'ScrollyBot/1.0 (https://scrolly.live; contact@scrolly.live)';

export type ProviderErrorKind = 'auth' | 'rate_limit' | 'http' | 'timeout' | 'network' | null;

export interface ProviderFetchMeta {
  status: number;
  ok: boolean;
  rateLimited: boolean;
  authError: boolean;
  error?: string;
  errorKind: ProviderErrorKind;
}

export interface GiphyImageVariants {
  fixed_height?: {
    url?: string;
    webp?: string;
    mp4?: string;
    width?: string | number;
    height?: string | number;
  };
  fixed_height_small?: { url?: string; webp?: string };
  downsized_small?: { mp4?: string; width?: string | number; height?: string | number };
  downsized_medium?: { url?: string };
  original?: {
    url?: string;
    webp?: string;
    mp4?: string;
    width?: string | number;
    height?: string | number;
  };
  fixed_height_still?: { url?: string };
  original_still?: { url?: string };
}

export interface GiphyApiRow {
  id?: string;
  title?: string;
  slug?: string;
  url?: string;
  is_sticker?: number | boolean;
  tags?: string[];
  images?: GiphyImageVariants;
}

export interface GiphyFetchOptions {
  apiKey: string;
  query?: string;
  endpoint?: 'search' | 'trending';
  limit?: number;
  offset?: number;
  rating?: 'g' | 'pg';
  lang?: string;
  timeoutMs?: number;
}

export interface GiphyFetchResult extends ProviderFetchMeta {
  rows: GiphyApiRow[];
}

export async function fetchGiphyGifs(options: GiphyFetchOptions): Promise<GiphyFetchResult> {
  const endpointKind = options.endpoint ?? (options.query ? 'search' : 'trending');
  const endpoint =
    endpointKind === 'trending'
      ? 'https://api.giphy.com/v1/gifs/trending'
      : 'https://api.giphy.com/v1/gifs/search';
  const params = new URLSearchParams({
    api_key: options.apiKey,
    limit: String(options.limit ?? 8),
    offset: String(options.offset ?? 0),
    rating: options.rating ?? 'pg',
    ...(endpointKind === 'search' && options.query
      ? { q: options.query, lang: options.lang ?? 'en' }
      : {}),
  });

  try {
    const res = await fetch(`${endpoint}?${params.toString()}`, {
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
      headers: { Accept: 'application/json' },
    });

    if (res.status === 401 || res.status === 403) {
      return {
        rows: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: true,
        error: `http_${res.status}`,
        errorKind: 'auth',
      };
    }
    if (res.status === 429) {
      return {
        rows: [],
        status: 429,
        ok: false,
        rateLimited: true,
        authError: false,
        error: 'rate_limited',
        errorKind: 'rate_limit',
      };
    }
    if (!res.ok) {
      return {
        rows: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: false,
        error: `http_${res.status}`,
        errorKind: 'http',
      };
    }

    const json = (await res.json()) as { data?: GiphyApiRow[] };
    const rows = Array.isArray(json.data) ? json.data : [];
    return {
      rows,
      status: 200,
      ok: true,
      rateLimited: false,
      authError: false,
      errorKind: null,
    };
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|aborted|AbortError/i.test(msg);
    return {
      rows: [],
      status: 0,
      ok: false,
      rateLimited: false,
      authError: false,
      error: msg,
      errorKind: isTimeout ? 'timeout' : 'network',
    };
  }
}

export interface PexelsVideoFile {
  file_type?: string;
  quality?: string;
  width?: number;
  height?: number;
  link?: string;
}

export interface PexelsVideoItem {
  id?: number;
  url?: string;
  duration?: number;
  width?: number;
  height?: number;
  image?: string;
  user?: { name?: string };
  video_files?: PexelsVideoFile[];
  video_pictures?: Array<{ picture?: string }>;
}

export interface PexelsVideosFetchOptions {
  apiKey: string;
  query: string;
  perPage?: number;
  orientation?: 'portrait' | 'landscape' | 'square';
  size?: 'large' | 'medium' | 'small';
  timeoutMs?: number;
}

export interface PexelsVideosFetchResult extends ProviderFetchMeta {
  videos: PexelsVideoItem[];
}

export async function fetchPexelsVideos(
  options: PexelsVideosFetchOptions
): Promise<PexelsVideosFetchResult> {
  const params = new URLSearchParams({
    query: options.query,
    per_page: String(options.perPage ?? 10),
    ...(options.orientation ? { orientation: options.orientation } : {}),
    ...(options.size ? { size: options.size } : {}),
  });

  try {
    const res = await fetch(`https://api.pexels.com/videos/search?${params.toString()}`, {
      headers: { Authorization: options.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });

    if (res.status === 429) {
      return {
        videos: [],
        status: 429,
        ok: false,
        rateLimited: true,
        authError: false,
        error: 'rate_limited',
        errorKind: 'rate_limit',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        videos: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: true,
        error: `http_${res.status}`,
        errorKind: 'auth',
      };
    }
    if (!res.ok) {
      return {
        videos: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: false,
        error: `http_${res.status}`,
        errorKind: 'http',
      };
    }

    const json = (await res.json()) as { videos?: PexelsVideoItem[] };
    return {
      videos: Array.isArray(json.videos) ? json.videos : [],
      status: 200,
      ok: true,
      rateLimited: false,
      authError: false,
      errorKind: null,
    };
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|aborted|AbortError/i.test(msg);
    return {
      videos: [],
      status: 0,
      ok: false,
      rateLimited: false,
      authError: false,
      error: msg,
      errorKind: isTimeout ? 'timeout' : 'network',
    };
  }
}

export interface PexelsPhotoItem {
  id?: number;
  photographer?: string;
  src?: {
    large2x?: string;
    large?: string;
    medium?: string;
  };
}

export interface PexelsPhotosFetchResult extends ProviderFetchMeta {
  photos: PexelsPhotoItem[];
}

export async function fetchPexelsPhotos(options: {
  apiKey: string;
  query: string;
  perPage?: number;
  timeoutMs?: number;
}): Promise<PexelsPhotosFetchResult> {
  const params = new URLSearchParams({
    query: options.query,
    per_page: String(options.perPage ?? 5),
  });

  try {
    const res = await fetch(`https://api.pexels.com/v1/search?${params.toString()}`, {
      headers: { Authorization: options.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });

    if (res.status === 429) {
      return {
        photos: [],
        status: 429,
        ok: false,
        rateLimited: true,
        authError: false,
        error: 'rate_limited',
        errorKind: 'rate_limit',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        photos: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: true,
        error: `http_${res.status}`,
        errorKind: 'auth',
      };
    }
    if (!res.ok) {
      return {
        photos: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: false,
        error: `http_${res.status}`,
        errorKind: 'http',
      };
    }

    const json = (await res.json()) as { photos?: PexelsPhotoItem[] };
    return {
      photos: Array.isArray(json.photos) ? json.photos : [],
      status: 200,
      ok: true,
      rateLimited: false,
      authError: false,
      errorKind: null,
    };
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|aborted|AbortError/i.test(msg);
    return {
      photos: [],
      status: 0,
      ok: false,
      rateLimited: false,
      authError: false,
      error: msg,
      errorKind: isTimeout ? 'timeout' : 'network',
    };
  }
}

export interface PixabayVariant {
  url?: string;
  width?: number;
  height?: number;
  size?: number;
  thumbnail?: string;
}

export interface PixabayVideoHit {
  id?: number;
  tags?: string;
  user?: string;
  duration?: number;
  videos?: {
    large?: PixabayVariant;
    medium?: PixabayVariant;
    small?: PixabayVariant;
    tiny?: PixabayVariant;
  };
}

export interface PixabayVideosFetchResult extends ProviderFetchMeta {
  hits: PixabayVideoHit[];
}

export async function fetchPixabayVideos(options: {
  apiKey: string;
  query: string;
  perPage?: number;
  timeoutMs?: number;
}): Promise<PixabayVideosFetchResult> {
  const params = new URLSearchParams({
    key: options.apiKey,
    q: options.query,
    per_page: String(options.perPage ?? 10),
    safesearch: 'true',
  });

  try {
    const res = await fetch(`https://pixabay.com/api/videos/?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });

    if (res.status === 429) {
      return {
        hits: [],
        status: 429,
        ok: false,
        rateLimited: true,
        authError: false,
        error: 'rate_limited',
        errorKind: 'rate_limit',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        hits: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: true,
        error: `http_${res.status}`,
        errorKind: 'auth',
      };
    }
    if (!res.ok) {
      return {
        hits: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: false,
        error: `http_${res.status}`,
        errorKind: 'http',
      };
    }

    const json = (await res.json()) as { hits?: PixabayVideoHit[] };
    return {
      hits: Array.isArray(json.hits) ? json.hits : [],
      status: 200,
      ok: true,
      rateLimited: false,
      authError: false,
      errorKind: null,
    };
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|aborted|AbortError/i.test(msg);
    return {
      hits: [],
      status: 0,
      ok: false,
      rateLimited: false,
      authError: false,
      error: msg,
      errorKind: isTimeout ? 'timeout' : 'network',
    };
  }
}

export interface WikimediaImagePage {
  pageid?: number;
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    mime?: string;
    width?: number;
    thumbwidth?: number;
  }>;
}

export interface WikimediaFetchResult extends ProviderFetchMeta {
  pages: WikimediaImagePage[];
}

export async function fetchWikimediaImages(options: {
  query: string;
  limit?: number;
  thumbWidth?: number;
  timeoutMs?: number;
}): Promise<WikimediaFetchResult> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: options.query,
    gsrnamespace: '6',
    gsrlimit: String(options.limit ?? 8),
    prop: 'imageinfo',
    iiprop: 'url|mime|size',
    iiurlwidth: String(options.thumbWidth ?? 1200),
    format: 'json',
    origin: '*',
  });

  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: { 'User-Agent': WIKIMEDIA_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });

    if (res.status === 429) {
      return {
        pages: [],
        status: 429,
        ok: false,
        rateLimited: true,
        authError: false,
        error: 'rate_limited',
        errorKind: 'rate_limit',
      };
    }
    if (!res.ok) {
      return {
        pages: [],
        status: res.status,
        ok: false,
        rateLimited: false,
        authError: false,
        error: `http_${res.status}`,
        errorKind: 'http',
      };
    }

    const json = (await res.json()) as {
      query?: { pages?: Record<string, WikimediaImagePage> };
    };
    return {
      pages: Object.values(json.query?.pages || {}),
      status: 200,
      ok: true,
      rateLimited: false,
      authError: false,
      errorKind: null,
    };
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|aborted|AbortError/i.test(msg);
    return {
      pages: [],
      status: 0,
      ok: false,
      rateLimited: false,
      authError: false,
      error: msg,
      errorKind: isTimeout ? 'timeout' : 'network',
    };
  }
}

export interface CardMediaResult {
  url: string | null;
  posterUrl: string | null;
  mediaType: 'video' | 'gif' | 'image' | null;
  mediaSource: 'pexels' | 'pixabay' | 'giphy' | 'wikimedia' | null;
  mediaCredit: string | null;
}

export interface ResolveCardMediaInput {
  query?: string;
  category?: string;
  slug?: string;
  isVocab?: boolean;
}

export function emptyCardMedia(): CardMediaResult {
  return {
    url: null,
    posterUrl: null,
    mediaType: null,
    mediaSource: null,
    mediaCredit: null,
  };
}

function cleanCardQuery(raw?: string): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function pickPexelsMp4(video: PexelsVideoItem): string {
  const files = Array.isArray(video.video_files) ? video.video_files : [];
  const mp4s = files.filter((file) => {
    const type = String(file?.file_type || '');
    const link = String(file?.link || '');
    return type === 'video/mp4' || /\.mp4(\?|$)/i.test(link);
  });
  const sized = mp4s.find((file) => {
    const width = Number(file?.width || 0);
    return width >= 720 && width <= 1280;
  });
  const chosen = sized || mp4s[0];
  return chosen?.link ? String(chosen.link) : '';
}

function pickGiphyCardFile(
  images?: GiphyImageVariants
): { url: string; mediaType: 'video' | 'gif' } | null {
  const mp4 = images?.original?.mp4 || images?.fixed_height?.mp4 || '';
  if (mp4) return { url: String(mp4), mediaType: 'video' };
  const gif =
    images?.original?.url || images?.fixed_height?.url || images?.downsized_medium?.url || '';
  if (!gif) return null;
  return { url: String(gif), mediaType: 'gif' };
}

function pickWikimediaCardUrl(
  info?: NonNullable<WikimediaImagePage['imageinfo']>[number]
): string | null {
  const mime = String(info?.mime || '').toLowerCase();
  const width = Number(info?.width || info?.thumbwidth || 0);
  const url = String(info?.thumburl || info?.url || '');
  if (!url.startsWith('https://')) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return null;
  if (width < 600) return null;
  return url;
}

/**
 * One search path for card media: Pexels video -> Pixabay video -> Giphy -> Pexels photo -> Wikimedia.
 * Replaces `lib/resolveCardMedia.mjs` while enforcing the shared Giphy quota and circuit breaker.
 */
export async function resolveCardMedia(
  input: ResolveCardMediaInput = {}
): Promise<CardMediaResult> {
  const query = cleanCardQuery(input.query);
  if (!query) return emptyCardMedia();

  const pexelsKey = String(process.env.PEXELS_API_KEY || '').trim();
  const pixabayKey = String(process.env.PIXABAY_API_KEY || '').trim();
  const giphyKey = String(process.env.GIPHY_API_KEY || '').trim();

  if (pexelsKey) {
    const res = await fetchPexelsVideos({
      apiKey: pexelsKey,
      query,
      perPage: 5,
      orientation: 'landscape',
      timeoutMs: 8000,
    });
    if (res.ok && res.videos.length > 0) {
      const short = res.videos.find((v) => Number(v?.duration || 99) <= 25);
      const video = short || res.videos[0];
      const url = pickPexelsMp4(video);
      if (url) {
        return {
          url,
          posterUrl: video?.image ? String(video.image) : null,
          mediaType: 'video',
          mediaSource: 'pexels',
          mediaCredit: String(video?.user?.name || '').trim() || 'Pexels',
        };
      }
    } else if (res.error) {
      console.warn('[resolveCardMedia] pexels video:', res.error);
    }
  }

  if (pixabayKey) {
    const res = await fetchPixabayVideos({
      apiKey: pixabayKey,
      query,
      perPage: 5,
      timeoutMs: 8000,
    });
    if (res.ok && res.hits.length > 0) {
      const hit = res.hits[0];
      const videos = hit.videos || {};
      const url = videos.medium?.url || videos.small?.url || '';
      if (url) {
        return {
          url: String(url),
          posterUrl: videos.small?.thumbnail ? String(videos.small.thumbnail) : null,
          mediaType: 'video',
          mediaSource: 'pixabay',
          mediaCredit: String(hit.user || 'Pixabay'),
        };
      }
    } else if (res.error) {
      console.warn('[resolveCardMedia] pixabay:', res.error);
    }
  }

  if (giphyKey && !isProviderCircuitOpen('giphy')) {
    const quotaStatus = await getHourlyGifQuotaStatusServer();
    if (!quotaStatus.exhausted && (await consumeHourlyGifQuotaServer())) {
      const res = await fetchGiphyGifs({
        apiKey: giphyKey,
        query,
        limit: 5,
        rating: 'pg',
        lang: 'en',
        timeoutMs: 8000,
      });
      if (res.rateLimited) {
        await markGifHourlyQuotaExhaustedServer();
      } else if (res.authError || res.ok) {
        await recordProviderOutcome('giphy', null, {
          status: res.status,
          rateLimited: res.rateLimited,
          authError: res.authError,
          error: res.error || null,
        });
      }
      if (res.ok) {
        for (const row of res.rows) {
          const picked = pickGiphyCardFile(row?.images);
          if (!picked?.url?.startsWith('https://')) continue;
          return {
            url: picked.url,
            posterUrl:
              row?.images?.fixed_height_still?.url || row?.images?.original_still?.url || null,
            mediaType: picked.mediaType,
            mediaSource: 'giphy',
            mediaCredit: 'GIPHY',
          };
        }
      } else if (res.error) {
        console.warn('[resolveCardMedia] giphy:', res.error);
      }
    }
  }

  if (pexelsKey) {
    const res = await fetchPexelsPhotos({
      apiKey: pexelsKey,
      query,
      perPage: 5,
      timeoutMs: 8000,
    });
    if (res.ok && res.photos.length > 0) {
      const photo = res.photos[0];
      const src = photo?.src || {};
      const url = src.large2x || src.large || '';
      if (url) {
        return {
          url: String(url),
          posterUrl: src.medium ? String(src.medium) : null,
          mediaType: 'image',
          mediaSource: 'pexels',
          mediaCredit: String(photo?.photographer || 'Pexels'),
        };
      }
    } else if (res.error) {
      console.warn('[resolveCardMedia] pexels photo:', res.error);
    }
  }

  const wmRes = await fetchWikimediaImages({
    query,
    limit: 8,
    thumbWidth: 1200,
    timeoutMs: 8000,
  });
  if (wmRes.ok) {
    for (const page of wmRes.pages) {
      const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : undefined;
      const url = pickWikimediaCardUrl(info);
      if (!url) continue;
      return {
        url,
        posterUrl: null,
        mediaType: 'image',
        mediaSource: 'wikimedia',
        mediaCredit: 'Wikimedia Commons',
      };
    }
  } else if (wmRes.error) {
    console.warn('[resolveCardMedia] wikimedia:', wmRes.error);
  }

  return emptyCardMedia();
}
