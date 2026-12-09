import type {
  StoryCardItem,
  StoryLanguage,
  StoryTheme,
} from '@/types/story';

const VALID_GRADIENT_IDS = [
  'cosmic-plum',
  'midnight-aurora',
  'berry-velvet',
  'deep-ocean',
  'amber-editorial',
  'emerald-noir',
] as const;

const FALLBACK_STORY_THEME: StoryTheme = {
  mode: 'dark',
  accent: '#4F46E5',
  surfaceStyle: 'glass',
  overlayOpacity: 58,
  textAlign: 'left',
  fontStyle: 'modern',
};

export const STUDIO_GUEST_DRAFT_STORAGE_KEY = 'scrolly_studio_guest_draft_v1';
export const STUDIO_GUEST_DRAFT_KEY = STUDIO_GUEST_DRAFT_STORAGE_KEY;
export const STUDIO_GUEST_MODE_KEY = 'scrolly_studio_guest_mode_v1';
export const STUDIO_GUEST_DRAFT_MAX_BYTES = 64 * 1024;
export const STUDIO_GUEST_DRAFT_MAX_CARDS = 12;

export interface StudioGuestDraft {
  version: 1;
  title: string;
  sourceUrl: string;
  language: StoryLanguage;
  theme: StoryTheme;
  cards: StoryCardItem[];
  selectedCardId?: string;
  updatedAt: number;
}

export type StudioGuestDraftInput = Omit<StudioGuestDraft, 'version' | 'updatedAt'>;

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLen);
}

function sanitizeCard(raw: unknown, idx: number): StoryCardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = clampString(obj.id, 64).trim() || `draft-card-${idx + 1}`;
  const headline = clampString(obj.headline, 140);
  const body = clampString(obj.body, 520);
  const question = clampString(obj.question, 220);
  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const options = rawOptions
    .slice(0, 4)
    .map((opt) => clampString(opt, 120));
  const safeOptions = options.length >= 2 ? options : ['Option 1', 'Option 2'];
  const rawCorrect = Number(obj.correctIndex);
  const correctIndex =
    Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect < safeOptions.length
      ? rawCorrect
      : 0;
  const sourceLabel = clampString(obj.sourceLabel, 100);
  const mediaUrl = clampString(obj.mediaUrl, 500);
  const gradientId =
    typeof obj.gradientId === 'string' &&
    (VALID_GRADIENT_IDS as readonly string[]).includes(obj.gradientId)
      ? obj.gradientId
      : VALID_GRADIENT_IDS[idx % VALID_GRADIENT_IDS.length];

  return {
    id,
    headline,
    body,
    question,
    options: safeOptions,
    correctIndex,
    sourceLabel,
    mediaUrl,
    gradientId,
    quizEnabled: obj.quizEnabled !== false,
    ...(typeof obj.ctaLabel === 'string' && obj.ctaLabel
      ? { ctaLabel: clampString(obj.ctaLabel, 60) }
      : {}),
    ...(typeof obj.ctaUrl === 'string' && obj.ctaUrl
      ? { ctaUrl: clampString(obj.ctaUrl, 500) }
      : {}),
  };
}

function sanitizeTheme(raw: unknown): StoryTheme {
  if (!raw || typeof raw !== 'object') {
    return { ...FALLBACK_STORY_THEME };
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === 'light' ? 'light' : 'dark';
  const accent =
    typeof obj.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accent)
      ? obj.accent
      : FALLBACK_STORY_THEME.accent;
  const surfaceStyle =
    obj.surfaceStyle === 'solid' || obj.surfaceStyle === 'editorial' ? obj.surfaceStyle : 'glass';
  const overlayNum = Number(obj.overlayOpacity);
  const overlayOpacity =
    Number.isFinite(overlayNum) && overlayNum >= 20 && overlayNum <= 85
      ? Math.round(overlayNum)
      : FALLBACK_STORY_THEME.overlayOpacity;
  const textAlign = obj.textAlign === 'center' ? 'center' : 'left';
  const fontStyle =
    obj.fontStyle === 'editorial' || obj.fontStyle === 'rounded' ? obj.fontStyle : 'modern';

  return {
    mode,
    accent,
    surfaceStyle,
    overlayOpacity,
    textAlign,
    fontStyle,
  };
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

export function serializeStudioGuestDraft(input: StudioGuestDraftInput): string | null {
  const language: StoryLanguage = input.language === 'en' ? 'en' : 'tr';
  const cards = (Array.isArray(input.cards) ? input.cards : [])
    .slice(0, STUDIO_GUEST_DRAFT_MAX_CARDS)
    .map((card, idx) => sanitizeCard(card, idx))
    .filter((card): card is StoryCardItem => card !== null);

  if (cards.length === 0) return null;

  const selectedCardId =
    input.selectedCardId && cards.some((card) => card.id === input.selectedCardId)
      ? input.selectedCardId
      : cards[0].id;

  const payload: StudioGuestDraft = {
    version: 1,
    title: clampString(input.title, 140),
    sourceUrl: clampString(input.sourceUrl, 500),
    language,
    theme: sanitizeTheme(input.theme),
    cards,
    selectedCardId,
    updatedAt: Date.now(),
  };

  const json = JSON.stringify(payload);
  if (utf8ByteLength(json) > STUDIO_GUEST_DRAFT_MAX_BYTES) {
    return null;
  }
  return json;
}

export function parseStudioGuestDraft(raw: string | null | undefined): StudioGuestDraft | null {
  if (!raw || utf8ByteLength(raw) > STUDIO_GUEST_DRAFT_MAX_BYTES) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null;
    const language: StoryLanguage = parsed.language === 'en' ? 'en' : 'tr';
    const cards = (Array.isArray(parsed.cards) ? parsed.cards : [])
      .slice(0, STUDIO_GUEST_DRAFT_MAX_CARDS)
      .map((card, idx) => sanitizeCard(card, idx))
      .filter((card): card is StoryCardItem => card !== null);

    if (cards.length === 0) return null;

    const selectedCardId =
      typeof parsed.selectedCardId === 'string' &&
      cards.some((card) => card.id === parsed.selectedCardId)
        ? parsed.selectedCardId
        : cards[0].id;

    return {
      version: 1,
      title: clampString(parsed.title, 140),
      sourceUrl: clampString(parsed.sourceUrl, 500),
      language,
      theme: sanitizeTheme(parsed.theme),
      cards,
      selectedCardId,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function loadStudioGuestDraft(storage?: Pick<Storage, 'getItem'>): StudioGuestDraft | null {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return null;
    return parseStudioGuestDraft(target.getItem(STUDIO_GUEST_DRAFT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveStudioGuestDraft(
  input: StudioGuestDraftInput,
  storage?: Pick<Storage, 'setItem'>
): boolean {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    const serialized = serializeStudioGuestDraft(input);
    if (!serialized) return false;
    target.setItem(STUDIO_GUEST_DRAFT_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function clearStudioGuestDraft(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return;
    target.removeItem(STUDIO_GUEST_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup failures
  }
}

export function isStudioGuestModeActive(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    return target.getItem(STUDIO_GUEST_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStudioGuestModeActive(
  active: boolean,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>
): void {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return;
    if (active) {
      target.setItem(STUDIO_GUEST_MODE_KEY, '1');
    } else {
      target.removeItem(STUDIO_GUEST_MODE_KEY);
    }
  } catch {
    // Ignore private browsing / storage errors
  }
}
