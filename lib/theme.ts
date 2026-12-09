export type AppearanceMode = 'light' | 'dark' | 'system';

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

/**
 * Resolves the user's preferred dark mode directly from localStorage
 * (`merak_user_state_v1`) and system `prefers-color-scheme` without
 * relying on React context providers (safe for global-error boundaries).
 */
export function resolveRecoveryDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  let prefersDark: boolean;
  try {
    prefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    prefersDark = false;
  }
  try {
    const raw = window.localStorage?.getItem('merak_user_state_v1');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<DocumentThemeInput> | null;
    if (!parsed || typeof parsed !== 'object') return false;
    return resolveDocumentDark(
      {
        darkMode: parsed.darkMode === true,
        themeCustomized: parsed.themeCustomized === true,
        appearance: isAppearanceMode(parsed.appearance) ? parsed.appearance : undefined,
      },
      prefersDark,
    );
  } catch {
    return false;
  }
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
