import { STORY_ACCENT_PRESETS, type StoryAccentPreset } from '../types/story.ts';

export type AppearanceMode = 'light' | 'dark' | 'system';

const DEFAULT_STORY_ACCENT_PRESET: StoryAccentPreset =
  STORY_ACCENT_PRESETS.find((preset) => preset.id === 'indigo') ?? STORY_ACCENT_PRESETS[0];

/**
 * Resolves a saved story accent (hex, fill, or preset id) to its curated
 * WCAG-verified role pair. Arbitrary non-preset hex values fall back to the
 * verified indigo role pair.
 */
export function resolveStoryAccentPreset(accent?: string | null): StoryAccentPreset {
  if (!accent) return DEFAULT_STORY_ACCENT_PRESET;
  const normalized = accent.trim().toUpperCase();
  if (!normalized) return DEFAULT_STORY_ACCENT_PRESET;
  return (
    STORY_ACCENT_PRESETS.find(
      (preset) =>
        preset.hex.toUpperCase() === normalized ||
        preset.fill.toUpperCase() === normalized ||
        preset.id.toUpperCase() === normalized,
    ) ?? DEFAULT_STORY_ACCENT_PRESET
  );
}

export interface DocumentThemeInput {
  darkMode: boolean;
  themeCustomized?: boolean;
  appearance?: AppearanceMode;
}

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

/**
 * Light is the default. Dark is applied only when the user chose it,
 * or when appearance is system and the OS prefers dark.
 */
export function resolveDocumentDark(input: DocumentThemeInput, prefersDark: boolean): boolean {
  const appearance = input.appearance;
  if (appearance === 'light' || appearance === 'dark' || appearance === 'system') {
    switch (appearance) {
      case 'light':
        return false;
      case 'dark':
        return true;
      case 'system':
        return prefersDark;
      default: {
        const neverAppearance: never = appearance;
        return neverAppearance;
      }
    }
  }
  return input.themeCustomized === true && input.darkMode === true;
}

export function applyAppearance<T extends DocumentThemeInput>(
  state: T,
  appearance: AppearanceMode,
  prefersDark: boolean,
): T & { appearance: AppearanceMode; themeCustomized: true; darkMode: boolean } {
  const next = { ...state, appearance, themeCustomized: true as const };
  return { ...next, darkMode: resolveDocumentDark(next, prefersDark) };
}

let themeSwitchRaf = 0;

/**
 * Synchronously toggles root theme classes/attributes, suppresses lingering CSS
 * color transitions for one paint cycle, and forces style recalc so Chromium
 * repaints color-mix / backdrop surfaces cleanly without stale dark frames.
 */
export function applyDocumentThemeSync(wantDark: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (themeSwitchRaf && typeof window !== 'undefined') {
    window.cancelAnimationFrame(themeSwitchRaf);
    themeSwitchRaf = 0;
  }

  root.classList.add('scrolly-theme-switching');
  root.classList.toggle('dark', wantDark);
  const mode = wantDark ? 'dark' : 'light';
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  if (document.body) {
    document.body.setAttribute('data-theme', mode);
  }

  // Force synchronous style/layout flush before removing transition guard
  void root.offsetHeight;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('scrolly-theme-applied', { detail: { dark: wantDark } }));
    themeSwitchRaf = window.requestAnimationFrame(() => {
      themeSwitchRaf = window.requestAnimationFrame(() => {
        root.classList.remove('scrolly-theme-switching');
        themeSwitchRaf = 0;
      });
    });
  } else {
    root.classList.remove('scrolly-theme-switching');
  }
}
