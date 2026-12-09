import type {
  StoryBrandTheme,
  StoryCardItem,
  StoryCtaConfig,
  StoryLanguage,
  StoryTheme,
} from '@/types/story';

const FALLBACK_STORY_THEME: StoryTheme = {
  mode: 'dark',
  accent: '#4F46E5',
  surfaceStyle: 'glass',
  overlayOpacity: 58,
  textAlign: 'left',
  fontStyle: 'modern',
};

export const STUDIO_GUEST_DRAFT_KEY = 'scrolly_studio_guest_draft_v1';
export const STUDIO_GUEST_MODE_KEY = 'scrolly_studio_guest_mode_v1';

export interface StudioGuestDraft {
  version: 1;
  title: string;
  sourceUrl: string;
  language: StoryLanguage;
  cards: StoryCardItem[];
  theme: StoryTheme;
  ctaConfig: StoryCtaConfig;
  brandTheme: StoryBrandTheme;
  isPublic: boolean;
  allowEmbed: boolean;
  allowedDomainsInput: string;
  selectedCardId: string;
  updatedAt: number;
}

function getStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidCard(raw: unknown): raw is StoryCardItem {
  if (!raw || typeof raw !== 'object') return false;
  const card = raw as Partial<StoryCardItem>;
  return (
    typeof card.id === 'string' &&
    card.id.trim().length > 0 &&
    typeof card.headline === 'string' &&
    typeof card.body === 'string' &&
    typeof card.question === 'string' &&
    Array.isArray(card.options) &&
    card.options.every((opt) => typeof opt === 'string') &&
    typeof card.correctIndex === 'number' &&
    typeof card.sourceLabel === 'string' &&
    typeof card.mediaUrl === 'string'
  );
}

export function loadStudioGuestDraft(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): StudioGuestDraft | null {
  const target = getStorage(storage);
  if (!target) return null;

  try {
    const raw = target.getItem(STUDIO_GUEST_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioGuestDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.cards) || parsed.cards.length === 0) return null;

    const validCards = parsed.cards.filter(isValidCard);
    if (validCards.length === 0) return null;

    const language: StoryLanguage = parsed.language === 'en' ? 'en' : 'tr';
    const selectedCardId =
      typeof parsed.selectedCardId === 'string' &&
      validCards.some((c) => c.id === parsed.selectedCardId)
        ? parsed.selectedCardId
        : validCards[0].id;

    return {
      version: 1,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : '',
      language,
      cards: validCards,
      theme: {
        ...FALLBACK_STORY_THEME,
        ...(parsed.theme && typeof parsed.theme === 'object' ? parsed.theme : {}),
      },
      ctaConfig:
        parsed.ctaConfig && typeof parsed.ctaConfig === 'object'
          ? parsed.ctaConfig
          : {
              enabled: false,
              type: 'link',
              label: language === 'tr' ? 'Bültene Katıl' : 'Join Newsletter',
              url: '',
              placeholder: language === 'tr' ? 'ornek@eposta.com' : 'you@example.com',
              successMessage:
                language === 'tr' ? 'Kaydın alındı!' : 'Thanks for subscribing!',
            },
      brandTheme:
        parsed.brandTheme && typeof parsed.brandTheme === 'object'
          ? parsed.brandTheme
          : {
              brandName: '',
              logoUrl: '',
              hideBranding: false,
            },
      isPublic: parsed.isPublic !== false,
      allowEmbed: parsed.allowEmbed !== false,
      allowedDomainsInput:
        typeof parsed.allowedDomainsInput === 'string' ? parsed.allowedDomainsInput : '',
      selectedCardId,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveStudioGuestDraft(
  draft: Omit<StudioGuestDraft, 'version' | 'updatedAt'>,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): boolean {
  const target = getStorage(storage);
  if (!target) return false;

  try {
    const payload: StudioGuestDraft = {
      ...draft,
      version: 1,
      updatedAt: Date.now(),
    };
    target.setItem(STUDIO_GUEST_DRAFT_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearStudioGuestDraft(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const target = getStorage(storage);
  if (!target) return;

  try {
    target.removeItem(STUDIO_GUEST_DRAFT_KEY);
  } catch {
    // Ignore private browsing / storage errors
  }
}

export function isStudioGuestModeActive(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): boolean {
  const target = getStorage(storage);
  if (!target) return false;

  try {
    return target.getItem(STUDIO_GUEST_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStudioGuestModeActive(
  active: boolean,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const target = getStorage(storage);
  if (!target) return;

  try {
    if (active) {
      target.setItem(STUDIO_GUEST_MODE_KEY, '1');
    } else {
      target.removeItem(STUDIO_GUEST_MODE_KEY);
    }
  } catch {
    // Ignore private browsing / storage errors
  }
}
