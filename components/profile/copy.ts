import { useUiStrings } from '@/i18n/I18nContext';
import { getSyncUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import type { Language } from '@/i18n/translations';

export interface ProfileCopy {
  appearance: string;
  light: string;
  dark: string;
  system: string;
  language: string;
  turkish: string;
  english: string;
  sound: string;
  haptics: string;
  on: string;
  off: string;
  cookies: string;
  cookiesOn: string;
  cookiesOff: string;
  account: string;
  connected: string;
  signOut: string;
  connect: string;
  connectBody: string;
  resetTitle: string;
  resetBody: string;
  resetConfirm: string;
  cancel: string;
  legal: string;
  privacy: string;
  contact: string;
  about: string;
  terms: string;
  version: string;
  albumEmptyTitle: string;
  albumEmptyBody: string;
  backToFeed: string;
  savedFilter: string;
  likedFilter: string;
  vocabFilter: string;
  remove: string;
  undo: string;
  removed: string;
  scrolla: string;
  weeklyXp: string;
  streakCalendar: string;
  editNick: string;
  xpRing: string;
  locked: string;
  error: string;
  offline: string;
  vocabEmpty: string;
  editFromHeader: string;
  themeToLight: string;
  themeToDark: string;
  soundOn: string;
  soundOff: string;
}

export function profileCopyFromUiStrings(t: UiStrings): ProfileCopy {
  return {
    appearance: t.profileAppearance,
    light: t.profileLight,
    dark: t.profileDark,
    system: t.profileSystem,
    language: t.profileLanguage,
    turkish: t.profileTurkish,
    english: t.profileEnglish,
    sound: t.profileSound,
    haptics: t.profileHaptics,
    on: t.profileOn,
    off: t.profileOff,
    cookies: t.profileCookies,
    cookiesOn: t.profileCookiesOn,
    cookiesOff: t.profileCookiesOff,
    account: t.profileAccount,
    connected: t.profileConnected,
    signOut: t.profileSignOut,
    connect: t.profileConnect,
    connectBody: t.profileConnectBody,
    resetTitle: t.profileResetTitle,
    resetBody: t.profileResetBody,
    resetConfirm: t.profileResetConfirm,
    cancel: t.profileCancel,
    legal: t.profileLegal,
    privacy: t.profilePrivacy,
    contact: t.profileContact,
    about: t.profileAbout,
    terms: t.profileTerms,
    version: t.profileVersion,
    albumEmptyTitle: t.profileAlbumEmptyTitle,
    albumEmptyBody: t.profileAlbumEmptyBody,
    backToFeed: t.profileBackToFeed,
    savedFilter: t.profileSavedFilter,
    likedFilter: t.profileLikedFilter,
    vocabFilter: t.profileVocabFilter,
    remove: t.profileRemove,
    undo: t.profileUndo,
    removed: t.profileRemoved,
    scrolla: t.profileScrolla,
    weeklyXp: t.profileWeeklyXp,
    streakCalendar: t.profileStreakCalendar,
    editNick: t.profileEditNick,
    xpRing: t.profileXpRing,
    locked: t.profileLocked,
    error: t.profileError,
    offline: t.profileOffline,
    vocabEmpty: t.profileVocabEmpty,
    editFromHeader: t.profileEditFromHeader,
    themeToLight: t.profileThemeToLight,
    themeToDark: t.profileThemeToDark,
    soundOn: t.profileSoundMute,
    soundOff: t.profileSoundUnmute,
  };
}

export function useProfileCopy(fallbackLang?: Language | string): ProfileCopy {
  const t = useUiStrings(fallbackLang);
  return profileCopyFromUiStrings(t);
}

export function profileCopy(lang: Language | string): ProfileCopy {
  return profileCopyFromUiStrings(getSyncUiStrings(lang));
}
