'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import confetti from 'canvas-confetti';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, RotateCcw, Target, X } from 'lucide-react';
import { checkIsStandalone } from '@/components/PwaInstallPrompt';
import ProfileHeaderTools from '@/components/ProfileHeaderTools';
import TopicRadarChart from '@/components/TopicRadarChart';
import IconButton from '@/components/cikartma/IconButton';
import DiplomaBadges from '@/components/profile/DiplomaBadges';
import ProfileHeader from '@/components/profile/ProfileHeader';
import ProfileTabs, { type ProfilePane } from '@/components/profile/ProfileTabs';
import SavedList from '@/components/profile/SavedList';
import SettingsSheet from '@/components/profile/SettingsSheet';
import StatsSummary from '@/components/profile/StatsSummary';
import StickerAlbum from '@/components/profile/StickerAlbum';
import { profileCopy } from '@/components/profile/copy';
import {
  COOKIE_CHOICE_EVENT,
  paintAppearance,
  paintLanguage,
  prefersDarkScheme,
  readCookieChoice,
  readHapticsEnabled,
  writeHapticsEnabled,
} from '@/components/profile/persist';
import { useEscapeClose } from '@/utils/useEscapeClose';
import {
  type CategoryId,
  type Language,
  translations,
} from '@/i18n/translations';
import { applyAppearance, type AppearanceMode } from '@/lib/theme';
import { logoutSession } from '@/lib/authClient';
import { motionSpring, motionTiming } from '@/lib/motion';
import { fetchProfileFromApi, getOrCreateDeviceId } from '@/lib/telemetry';
import { applyGoogleConsentChoice } from '@/utils/consent';
import { generateDiplomaCertificateImage } from '@/utils/diplomaCanvasGenerator';
import type { FactCard } from '@/utils/factsData';
import { UI_ICON_PATHS } from '@/utils/icons8Assets';
import { loadLikedFactIds, removeLikedFact } from '@/utils/likedFacts';
import { loadSavedFactIds, removeSavedFact, SAVED_FACTS_UPDATED_EVENT } from '@/utils/savedFacts';
import { getDueLocalSrsItems, loadLocalSrsQueue, SRS_UPDATED_EVENT } from '@/utils/srsQueue';
import {
  getLeagueInfo,
  normalizeCategoryAccuracy,
  saveUserMemory,
  type UserMemoryState,
} from '@/utils/userMemory';
import { useVerifiedOfflineStatus } from '@/utils/networkStatus';
import type { SavedVocabularyEntry } from '@/types/vocabulary';
import { loadSavedVocabNotebook, removeSavedVocabWord } from '@/utils/vocabNotebook';

interface DiplomaProfileModalProps {
  open: boolean;
  lang: Language;
  memory: UserMemoryState;
  allFacts: FactCard[];
  presentation?: 'modal' | 'page';
  notebookFocus?: number;
  settingsFocus?: number;
  onUpdateNickname: (nick: string) => void;
  onToggleNotifications: () => void;
  onSelectCategoryFromConstellation: (category: CategoryId) => void;
  onRemoveFavorite: (factId: string) => void;
  onResetMemory: () => void;
  onRequestPwaInstall?: () => void;
  onClose: () => void;
  onButtonPop: () => void;
  onCelebrateLeague: () => void;
}

function resolvedAppearance(memory: UserMemoryState): AppearanceMode {
  if (memory.appearance === 'light' || memory.appearance === 'dark' || memory.appearance === 'system') {
    return memory.appearance;
  }
  if (memory.themeCustomized && memory.darkMode) return 'dark';
  return 'light';
}

export default function DiplomaProfileModal({
  open,
  lang,
  memory,
  allFacts,
  presentation = 'modal',
  notebookFocus = 0,
  settingsFocus = 0,
  onUpdateNickname,
  onToggleNotifications,
  onSelectCategoryFromConstellation,
  onRemoveFavorite,
  onResetMemory,
  onRequestPwaInstall,
  onClose,
  onButtonPop,
  onCelebrateLeague,
}: DiplomaProfileModalProps) {
  const router = useRouter();
  const reduced = useReducedMotion() === true;
  const isPage = presentation === 'page';
  const [uiLang, setUiLang] = useState<Language>(lang);
  const [pane, setPane] = useState<ProfilePane>(notebookFocus > 0 ? 'saved' : 'ozet');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceMode>(resolvedAppearance(memory));
  const [hapticsOn, setHapticsOn] = useState(true);
  const [cookieChoice, setCookieChoice] = useState<'granted' | 'denied' | 'unknown'>('unknown');
  const [justReset, setJustReset] = useState(false);
  const [exportingDiploma, setExportingDiploma] = useState(false);
  const [toast, setToast] = useState<{ message: string; testId?: string; undo?: () => void } | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [savedVocab, setSavedVocab] = useState<SavedVocabularyEntry[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [weeklyDigestOptIn, setWeeklyDigestOptIn] = useState(false);
  const [weeklyDigestSaving, setWeeklyDigestSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const offline = useVerifiedOfflineStatus();
  const [nickFocus, setNickFocus] = useState(0);
  const [paintedDark, setPaintedDark] = useState(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const appearanceRef = useRef<AppearanceMode | null>(memory.appearance ?? null);
  const t = translations[uiLang];
  const copy = profileCopy(uiLang);
  const league = getLeagueInfo(memory.xp, uiLang);

  useEffect(() => {
    setUiLang(lang);
  }, [lang]);

  useEffect(() => {
    if (notebookFocus <= 0) return;
    setPane('saved');
  }, [notebookFocus]);

  useEffect(() => {
    if (settingsFocus <= 0) return;
    setSettingsOpen(true);
  }, [settingsFocus]);

  useEffect(() => {
    setPaintedDark(document.documentElement.classList.contains('dark'));
  }, [appearance, memory.darkMode, open]);

  useEffect(() => {
    if (memory.appearance) {
      appearanceRef.current = memory.appearance;
      setAppearance(memory.appearance);
    }
  }, [memory.appearance]);

  useEffect(() => {
    setHapticsOn(readHapticsEnabled());
    setCookieChoice(memory.cookieAccepted ? readCookieChoice() : 'unknown');
  }, [memory.cookieAccepted, open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const readAuthEmail = () => {
      try {
        const stored = window.localStorage.getItem('scrolly_auth_user_email');
        setAuthEmail(stored && stored.trim() ? stored.trim() : null);
      } catch {
        setAuthEmail(null);
      }
    };
    readAuthEmail();
    const onAuthChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ user?: { email?: string } | null }>).detail;
      if (detail && 'user' in detail) setAuthEmail(detail.user?.email?.trim() || null);
      else readAuthEmail();
    };
    window.addEventListener('scrolly-auth-changed', onAuthChanged as EventListener);
    window.addEventListener('storage', readAuthEmail);
    return () => {
      window.removeEventListener('scrolly-auth-changed', onAuthChanged as EventListener);
      window.removeEventListener('storage', readAuthEmail);
    };
  }, [open]);

  useEffect(() => {
    if (!open && !settingsOpen) return;
    if (!authEmail) {
      setWeeklyDigestOptIn(false);
      return;
    }
    let cancelled = false;
    void fetchProfileFromApi().then((profile) => {
      if (cancelled || !profile) return;
      if (typeof profile.weeklyDigestOptIn === 'boolean') {
        setWeeklyDigestOptIn(profile.weeklyDigestOptIn);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, settingsOpen, authEmail]);

  useEffect(() => {
    setIsStandalone(checkIsStandalone());
    if (!open) return;
    const resetTop = () => {
      if (scrollBodyRef.current) scrollBodyRef.current.scrollTop = 0;
    };
    resetTop();
    const rafId = requestAnimationFrame(resetTop);
    return () => cancelAnimationFrame(rafId);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const syncVocab = () => setSavedVocab(loadSavedVocabNotebook());
    const syncSaved = () => setSavedIds(loadSavedFactIds());
    const syncLikes = () => setLikedIds(loadLikedFactIds());
    syncVocab();
    syncSaved();
    syncLikes();
    window.addEventListener('scrolly-vocab-updated', syncVocab);
    window.addEventListener(SAVED_FACTS_UPDATED_EVENT, syncSaved);
    window.addEventListener('scrolly-liked-facts-updated', syncLikes);
    return () => {
      window.removeEventListener('scrolly-vocab-updated', syncVocab);
      window.removeEventListener(SAVED_FACTS_UPDATED_EVENT, syncSaved);
      window.removeEventListener('scrolly-liked-facts-updated', syncLikes);
    };
  }, [open]);

  useEscapeClose(open && !isPage && !settingsOpen, onClose);

  const savedIdSet = new Set([...savedIds, ...memory.favoriteIds]);
  const likedIdSet = new Set(likedIds);
  const savedFacts = allFacts.filter((fact) => savedIdSet.has(fact.id));
  const likedFacts = allFacts.filter((fact) => likedIdSet.has(fact.id));

  const withAppearance = (base: UserMemoryState): UserMemoryState => {
    if (!appearanceRef.current) return base;
    return applyAppearance(base, appearanceRef.current, prefersDarkScheme());
  };

  const chooseAppearance = (mode: AppearanceMode) => {
    onButtonPop();
    appearanceRef.current = mode;
    const next = paintAppearance(memory, mode);
    saveUserMemory(next);
    setAppearance(mode);
  };

  const chooseLanguage = (nextLang: Language) => {
    onButtonPop();
    const next = { ...withAppearance(memory), lang: nextLang };
    saveUserMemory(next);
    paintLanguage(nextLang);
    setUiLang(nextLang);
    if (typeof window === 'undefined') return;
    const path = window.location.pathname;
    const onEn = path === '/en' || path === '/en/';
    const onTr = path === '/';
    if (!onEn && !onTr) return;
    if ((nextLang === 'en' && onEn) || (nextLang === 'tr' && onTr)) return;
    const url = new URL(window.location.href);
    url.pathname = nextLang === 'en' ? '/en' : '/';
    url.searchParams.delete('lang');
    router.push(`${url.pathname}${url.search}${url.hash}`);
  };

  const chooseCookie = (choice: 'granted' | 'denied') => {
    onButtonPop();
    applyGoogleConsentChoice(choice);
    setCookieChoice(choice);
    saveUserMemory({ ...withAppearance(memory), cookieAccepted: true });
    window.dispatchEvent(new CustomEvent(COOKIE_CHOICE_EVENT, { detail: choice }));
  };

  const handleToggleWeeklyDigest = async () => {
    if (weeklyDigestSaving || !authEmail) return;
    onButtonPop();
    const prev = weeklyDigestOptIn;
    const next = !prev;
    setWeeklyDigestOptIn(next);
    setWeeklyDigestSaving(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await fetch('/api/profile', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          weeklyDigestOptIn: next,
        }),
      });
      if (!res.ok) {
        throw new Error(`profile_http_${res.status}`);
      }
      const json = (await res.json()) as {
        ok?: boolean;
        profile?: { weeklyDigestOptIn?: boolean } | null;
      };
      if (!json.ok) {
        throw new Error('profile_not_ok');
      }
      const confirmed =
        typeof json.profile?.weeklyDigestOptIn === 'boolean'
          ? json.profile.weeklyDigestOptIn
          : next;
      setWeeklyDigestOptIn(confirmed);
      setToast({
        message: confirmed ? copy.weeklyDigestSavedOn : copy.weeklyDigestSavedOff,
        testId: 'weekly-digest-status-toast',
      });
    } catch {
      setWeeklyDigestOptIn(prev);
      setToast({ message: copy.error, testId: 'weekly-digest-error-toast' });
    } finally {
      setWeeklyDigestSaving(false);
    }
  };

  const handleLogout = async () => {
    if (signingOut) return;
    onButtonPop();
    setSigningOut(true);
    try {
      await logoutSession();
    } finally {
      setAuthEmail(null);
      setSavedIds([]);
      setLikedIds([]);
      setSavedVocab([]);
      setSettingsOpen(false);
      setSigningOut(false);
    }
  };

  const handleCelebrate = () => {
    onButtonPop();
    onCelebrateLeague();
    try {
      confetti({ particleCount: 24, spread: 65, origin: { y: 0.5 } });
    } catch {
      // Ignore confetti failures in headless runs.
    }
  };

  const triggerDiplomaDownload = (dataUrl: string) => {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `scrolly-diploma-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setToast({ message: t.diplomaDownloadedToast, testId: 'diploma-status-toast' });
  };

  const handleDownloadDiploma = async () => {
    if (exportingDiploma) return;
    onButtonPop();
    setExportingDiploma(true);
    try {
      const asset = await generateDiplomaCertificateImage(memory, allFacts, uiLang);
      triggerDiplomaDownload(asset.dataUrl);
    } catch {
      setToast({ message: copy.error });
    } finally {
      setExportingDiploma(false);
    }
  };

  const handleShareDiploma = async () => {
    if (exportingDiploma) return;
    onButtonPop();
    setExportingDiploma(true);
    try {
      const asset = await generateDiplomaCertificateImage(memory, allFacts, uiLang);
      if (
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [asset.file] }) &&
        typeof navigator.share === 'function'
      ) {
        try {
          await navigator.share({
            files: [asset.file],
            title: `${t.brandName} · ${t.diplomaTitle}`,
            text: `${memory.nickname} • ${league.label} (${memory.xp} XP)`,
          });
          return;
        } catch {
          // Fall back to a PNG download when share is dismissed.
        }
      }
      triggerDiplomaDownload(asset.dataUrl);
    } catch {
      setToast({ message: copy.error });
    } finally {
      setExportingDiploma(false);
    }
  };

  const [srsStats, setSrsStats] = useState<{ dueCount: number; totalCount: number }>({
    dueCount: 0,
    totalCount: 0,
  });

  useEffect(() => {
    const refreshSrs = () => {
      try {
        const due = getDueLocalSrsItems();
        const all = loadLocalSrsQueue();
        setSrsStats({ dueCount: due.length, totalCount: all.length });
      } catch {
        setSrsStats({ dueCount: 0, totalCount: 0 });
      }
    };
    refreshSrs();
    window.addEventListener(SRS_UPDATED_EVENT, refreshSrs);
    return () => window.removeEventListener(SRS_UPDATED_EVENT, refreshSrs);
  }, []);

  const { intuitionAttempts, intuitionScore } = useMemo(() => {
    const normalizedAcc = normalizeCategoryAccuracy(memory.categoryAccuracy);
    let weightedSum = 0;
    let totalAttempts = 0;
    for (const stat of Object.values(normalizedAcc)) {
      if (stat.attempts > 0) {
        weightedSum += stat.totalPct;
        totalAttempts += stat.attempts;
      }
    }
    return {
      intuitionAttempts: totalAttempts,
      intuitionScore: totalAttempts > 0 ? Math.round(weightedSum / totalAttempts) : 0,
    };
  }, [memory.categoryAccuracy]);

  if (!open) return null;

  const shell = isPage
    ? 'relative z-20 w-full flex-1 bg-cik-bg text-cik-text outline-none ring-0 focus:outline-none focus:ring-0'
    : 'fixed inset-0 z-modal flex h-full w-full items-end justify-center bg-slate-950/50 p-4 backdrop-blur-sm outline-none ring-0 focus:outline-none focus:ring-0 sm:items-center';

  const tabsAndPanels = (
    <>
      <div>
        <ProfileTabs lang={uiLang} pane={pane} onSelect={setPane} />
      </div>

      <div
        id="profile-panel-ozet"
        role="tabpanel"
        aria-labelledby="profile-tab-ozet"
        className={pane === 'ozet' ? 'space-y-4 pt-2' : 'hidden'}
      >
        <StatsSummary
          lang={uiLang}
          memory={memory}
          allFacts={allFacts}
          compactSummaryOnly={isPage}
          onExploreCategory={(category) => {
            onClose();
            onSelectCategoryFromConstellation(category);
          }}
          onButtonPop={onButtonPop}
        />

        {/* Spaced Repetition Review Queue Card */}
        <section
          data-testid="profile-srs-queue-card"
          className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                <RotateCcw size={18} aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-sm font-bold text-cik-text">
                  {uiLang === 'tr' ? 'Aralıklı Tekrar Kuyruğu (SRS)' : 'Spaced Repetition Queue (SRS)'}
                </h3>
                <p className="text-xs text-cik-text-2">
                  {srsStats.dueCount > 0
                    ? uiLang === 'tr'
                      ? `${srsStats.dueCount} kart bugün tekrar edilmeyi bekliyor.`
                      : `${srsStats.dueCount} card(s) are ready for review today.`
                    : uiLang === 'tr'
                      ? 'Bugün vadesi gelen tekrar kartı kalmadı.'
                      : 'No overdue review cards left for today.'}
                </p>
              </div>
            </div>
            <div className="tabular-nums flex items-center gap-2 text-xs font-bold">
              <span className="rounded-xl bg-amber-50 px-2.5 py-1 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                {srsStats.dueCount} {uiLang === 'tr' ? 'Bekleyen' : 'Due'}
              </span>
              <span className="rounded-xl bg-cik-surface-2 px-2.5 py-1 text-cik-text-2">
                {srsStats.totalCount} {uiLang === 'tr' ? 'Takip' : 'Tracked'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onButtonPop();
              onClose();
            }}
            className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-4 text-xs font-bold text-cik-text transition-colors hover:border-indigo-300 hover:text-cik-cta dark:hover:border-indigo-500/40"
          >
            <span>
              {uiLang === 'tr'
                ? 'Akışa Dön ve Tekrarları Çöz'
                : 'Back to Feed & Review Cards'}
            </span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      </div>

      <div
        id="profile-panel-album"
        role="tabpanel"
        aria-labelledby="profile-tab-album"
        className={pane === 'album' ? 'pt-2' : 'hidden'}
      >
        <StickerAlbum
          lang={uiLang}
          seenIds={memory.seenIds}
          allFacts={allFacts}
          onBackToFeed={() => {
            onButtonPop();
            onClose();
          }}
        />
      </div>

      <div
        id="profile-panel-saved"
        role="tabpanel"
        aria-labelledby="profile-tab-saved"
        className={pane === 'saved' ? 'pt-2' : 'hidden'}
      >
        <SavedList
          lang={uiLang}
          vocabFocus={notebookFocus}
          savedFacts={savedFacts}
          likedFacts={likedFacts}
          vocab={savedVocab}
          offline={offline}
          onButtonPop={onButtonPop}
          onToast={(message, undo) => setToast(message ? { message, undo } : null)}
          onBackToFeed={() => {
            onButtonPop();
            onClose();
          }}
          onRemoveSaved={(factId) => {
            removeSavedFact(factId);
            setSavedIds(loadSavedFactIds());
            if (memory.favoriteIds.includes(factId)) onRemoveFavorite(factId);
          }}
          onRemoveLiked={(factId) => {
            removeLikedFact(factId);
            setLikedIds(loadLikedFactIds());
          }}
          onRemoveVocab={(entry) => setSavedVocab(removeSavedVocabWord(entry.word))}
        />
      </div>

      <div
        id="profile-panel-diploma"
        role="tabpanel"
        aria-labelledby="profile-tab-diploma"
        className={pane === 'diploma' ? 'pt-2' : 'hidden'}
      >
        <DiplomaBadges
          lang={uiLang}
          memory={memory}
          allFacts={allFacts}
          exporting={exportingDiploma}
          onCelebrate={handleCelebrate}
          onDownload={() => void handleDownloadDiploma()}
          onShare={() => void handleShareDiploma()}
        />
      </div>
    </>
  );

  return (
    <div
      role={isPage ? 'region' : 'dialog'}
      aria-modal={isPage ? undefined : true}
      aria-label={t.diplomaTitle}
      data-testid="diploma-modal"
      data-presentation={presentation}
      className={shell}
    >
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? motionTiming.reducedFade : motionSpring.dockTab}
        className={
          isPage
            ? 'relative mx-auto w-full max-w-6xl space-y-6 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-24 outline-none ring-0 focus:outline-none focus:ring-0 sm:px-6 lg:px-10 lg:py-8 lg:pb-12'
            : 'relative flex max-h-[calc(100dvh-64px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cik-line bg-cik-surface text-cik-text shadow-2xl outline-none ring-0 focus:outline-none focus:ring-0'
        }
      >
        {/* Full-Width Top Profile Banner */}
        <div
          className={
            isPage
              ? 'rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm lg:p-6'
              : 'shrink-0 border-b border-cik-line px-4 py-4'
          }
        >
          <div className={`flex items-center justify-between gap-3 ${isPage ? 'border-b border-cik-line pb-4' : ''}`}>
            <h2 className="font-display text-lg font-bold text-cik-text">{t.dockDiploma}</h2>
            <div className="flex items-center gap-2">
              <ProfileHeaderTools
                lang={uiLang}
                dark={paintedDark}
                soundOn={memory.soundEnabled}
                settingsOpen={settingsOpen}
                onOpenSettings={() => {
                  onButtonPop();
                  setSettingsOpen(true);
                }}
                onToggleTheme={() => chooseAppearance(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
                onToggleSound={() => {
                  onButtonPop();
                  window.dispatchEvent(new CustomEvent('scrolly-toggle-sound'));
                }}
              />
              {!isPage ? (
                <IconButton data-testid="diploma-close-btn" label={t.sheetClose} onClick={() => { onButtonPop(); onClose(); }}>
                  <X size={20} strokeWidth={2} aria-hidden="true" />
                </IconButton>
              ) : null}
            </div>
          </div>

          {isPage && (
            <div className="pt-5">
              <ProfileHeader
                lang={uiLang}
                memory={memory}
                focusNonce={nickFocus}
                onUpdateNickname={(nick) => {
                  onButtonPop();
                  onUpdateNickname(nick);
                }}
              />
            </div>
          )}
        </div>

        <div
          ref={scrollBodyRef}
          data-testid="diploma-scroll-body"
          className={
            isPage
              ? 'space-y-6'
              : 'no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 pt-3 pb-8'
          }
        >
          {!isPage && (
            <ProfileHeader
              lang={uiLang}
              memory={memory}
              focusNonce={nickFocus}
              onUpdateNickname={(nick) => {
                onButtonPop();
                onUpdateNickname(nick);
              }}
            />
          )}

          {/* 4-Column Horizontal KPI Strip (Desktop Page Mode) */}
          {isPage && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <img src={UI_ICON_PATHS.xpSparkles} alt="" width={22} height={22} className="h-5 w-5 object-contain" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-cik-text-3">XP</span>
                </div>
                <p className="tabular-nums mt-2 font-display text-2xl font-bold text-cik-text">
                  {memory.xp.toLocaleString()}
                </p>
                <p className="text-xs text-cik-text-2">{uiLang === 'tr' ? 'Toplam XP' : 'Total XP'}</p>
              </div>

              <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <img src={UI_ICON_PATHS.verifiedSeal} alt="" width={22} height={22} className="h-5 w-5 object-contain" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-cik-text-3">
                    {uiLang === 'tr' ? 'Kart' : 'Cards'}
                  </span>
                </div>
                <p className="tabular-nums mt-2 font-display text-2xl font-bold text-cik-text">
                  {memory.seenIds.length.toLocaleString()}
                </p>
                <p className="text-xs text-cik-text-2">{t.drawerDiscovered}</p>
              </div>

              <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <img src={UI_ICON_PATHS.streakFire} alt="" width={22} height={22} className="h-5 w-5 object-contain" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-cik-text-3">
                    {uiLang === 'tr' ? 'Seri' : 'Streak'}
                  </span>
                </div>
                <p className="tabular-nums mt-2 font-display text-2xl font-bold text-cik-text">
                  {memory.streakDays}
                </p>
                <p className="text-xs text-cik-text-2">{t.drawerStreak}</p>
              </div>

              <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <img src={UI_ICON_PATHS.trophy} alt="" width={22} height={22} className="h-5 w-5 object-contain" />
                  <span className="tabular-nums inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <Target size={11} aria-hidden="true" />
                    {intuitionAttempts > 0 ? `%${intuitionScore}` : '--'}
                  </span>
                </div>
                <p className="tabular-nums mt-2 font-display text-2xl font-bold text-cik-text">
                  {memory.weeklyXp.toLocaleString()}
                </p>
                <p className="text-xs text-cik-text-2">
                  {copy.weeklyXp} · {uiLang === 'tr' ? 'Sezgi' : 'Intuition'}
                </p>
              </div>
            </div>
          )}

          {isPage ? (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <TopicRadarChart
                  lang={uiLang}
                  memory={memory}
                  allFacts={allFacts}
                  onExploreCategory={(category) => {
                    onClose();
                    onSelectCategoryFromConstellation(category);
                  }}
                  onButtonPop={onButtonPop}
                />
              </div>
              <div className="space-y-4 lg:col-span-7">{tabsAndPanels}</div>
            </div>
          ) : (
            <div className="space-y-4">{tabsAndPanels}</div>
          )}
        </div>
      </motion.div>

      <SettingsSheet
        open={settingsOpen}
        lang={uiLang}
        memory={memory}
        appearance={appearance}
        hapticsOn={hapticsOn}
        weeklyDigestOptIn={weeklyDigestOptIn}
        weeklyDigestSaving={weeklyDigestSaving}
        cookieChoice={cookieChoice}
        authEmail={authEmail}
        signingOut={signingOut}
        isStandalone={isStandalone}
        showPwa={Boolean(onRequestPwaInstall)}
        justReset={justReset}
        onClose={() => setSettingsOpen(false)}
        onAppearance={chooseAppearance}
        onLanguage={chooseLanguage}
        onToggleSound={() => {
          onButtonPop();
          window.dispatchEvent(new CustomEvent('scrolly-toggle-sound'));
        }}
        onToggleHaptics={() => {
          onButtonPop();
          const next = !hapticsOn;
          setHapticsOn(next);
          writeHapticsEnabled(next);
        }}
        onToggleNotifications={() => {
          onButtonPop();
          void onToggleNotifications();
        }}
        onToggleWeeklyDigest={() => void handleToggleWeeklyDigest()}
        onCookie={chooseCookie}
        onConnect={() => {
          onButtonPop();
          setSettingsOpen(false);
          window.dispatchEvent(new CustomEvent('scrolly-open-auth', { detail: { trigger: 'profile' } }));
        }}
        onLogout={() => void handleLogout()}
        onEditNickname={() => setNickFocus((value) => value + 1)}
        onReset={() => {
          onButtonPop();
          onResetMemory();
          setSavedIds([]);
          setLikedIds([]);
          setSavedVocab([]);
          setJustReset(true);
          appearanceRef.current = null;
          setAppearance('light');
          document.documentElement.classList.remove('dark');
          window.setTimeout(() => setJustReset(false), 3000);
        }}
        onPwa={() => {
          onButtonPop();
          onRequestPwaInstall?.();
        }}
        onNavigate={() => {
          onButtonPop();
          window.setTimeout(() => setSettingsOpen(false), 120);
        }}
      />

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 z-toast flex justify-center px-4"
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 64px)' }}
        >
          <div
            role="status"
            aria-live="polite"
            data-testid={toast.testId}
            className="cik-toast pointer-events-auto flex max-w-full items-center gap-3 rounded-pill bg-cik-surface px-4 py-2 text-cik-text"
          >
            <p className="cik-callout">{toast.message}</p>
            {toast.undo ? (
              <button type="button" onClick={toast.undo} className="cik-headline h-11 px-3 text-cik-cta">
                {copy.undo}
              </button>
            ) : (
              <button type="button" onClick={() => setToast(null)} className="cik-headline h-11 px-3 text-cik-cta">
                {t.sheetClose}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
