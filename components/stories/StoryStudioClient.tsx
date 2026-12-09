'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlignCenter,
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Check,
  Code2,
  Copy,
  CopyPlus,
  ExternalLink,
  FolderKanban,
  Globe,
  HelpCircle,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  LogOut,
  Moon,
  Palette,
  Plus,
  Rocket,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Wand2,
} from 'lucide-react';
import ScrollyStoryPlayer from '@/components/stories/ScrollyStoryPlayer';
import { logoutSession } from '@/lib/authClient';
import { writeLanguageCookie } from '@/lib/locale';
import {
  clearStudioGuestDraft,
  loadStudioGuestDraft,
  saveStudioGuestDraft,
} from '@/lib/studioGuestDraft';
import { loadUserMemory, saveUserMemory } from '@/utils/userMemory';
import {
  DEFAULT_STORY_THEME,
  getStoryGradientCss,
  LANDING_DEMO_CARDS,
  STORY_ACCENT_PRESETS,
  STORY_GRADIENT_PRESETS,
  type StoryBrandTheme,
  type StoryCardItem,
  type StoryCtaConfig,
  type StoryFontStyle,
  type StoryLanguage,
  type StoryMediaChoice,
  type StoryQuotaSummary,
  type StoryRecord,
  type StorySurfaceStyle,
  type StoryTheme,
} from '@/types/story';
import type { AuthUserDto } from '@/types/auth';
import { copyTextToClipboard } from '@/utils/clipboard';

interface StudioGifChoice {
  id: string;
  url: string;
  previewUrl: string;
  title: string;
}

type InspectorTab = 'content' | 'media' | 'design' | 'stories';
type MobilePane = 'cards' | 'preview' | 'inspector' | 'stories';

const INITIAL_QUOTA: StoryQuotaSummary = {
  plan: 'starter',
  aiMonthlyLimit: 2,
  aiMonthlyUsed: 0,
  aiMonthlyRemaining: 2,
  activeStoriesLimit: 3,
  activeStoriesCount: 0,
  dailyGlobalRemaining: 50,
};

const SAMPLE_STORY_URL = 'https://science.nasa.gov/venus/venus-facts/';
const SAMPLE_TEXT_TR =
  'Venüs kendi ekseni etrafında 243 Dünya günü süren bir dönüş yaparken Güneş çevresindeki yörüngesini 225 Dünya gününde tamamlar. Nötron yıldızları saniyede 700 defaya kadar dönebilir. Denizel fitoplanktonlar Dünya oksijeninin yaklaşık %50-80 oranındaki kısmını üretir. Antik Roma betonu sönmemiş kireç sayesinde suyla temas ettiğinde çatlaklarını kendi kendine onarabilir. İnsan korneası damarsız tek şeffaf dokudur ve oksijeni doğrudan havadan alır.';
const SAMPLE_TEXT_EN =
  'Venus takes 243 Earth days to rotate once on its axis, making its day longer than its 225-day orbit around the Sun. Millisecond pulsars can spin up to 700 times per second. Oceanic phytoplankton produce roughly 50 to 80 percent of Earth’s oxygen. Ancient Roman marine concrete self-heals hairline cracks through hot-mixed lime clasts. The human cornea contains no blood vessels and absorbs oxygen directly from air.';

function StudioGifTile({
  item,
  activeMedia,
  onSelect,
}: {
  item: StudioGifChoice;
  activeMedia: boolean;
  onSelect: () => void;
}) {
  const candidates = useMemo(() => {
    const list = [item.previewUrl, item.url].filter((u) => Boolean(u));
    return Array.from(new Set(list));
  }, [item.previewUrl, item.url]);

  const [srcIndex, setSrcIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  const activeSrc = candidates[srcIndex] || item.url;
  const isVideoPreview = /\.(mp4|webm|mov)(?:$|[?#])/i.test(activeSrc);

  useEffect(() => {
    setSrcIndex(0);
    setLoaded(false);
    setFailed(false);
  }, [item.id, item.url, item.previewUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeSrc]);

  const handleMediaError = () => {
    if (srcIndex + 1 < candidates.length) {
      setSrcIndex((prev) => prev + 1);
      setLoaded(false);
      return;
    }
    setFailed(true);
    setLoaded(true);
  };

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative h-24 w-full min-w-0 overflow-hidden rounded-xl border bg-cik-surface-2 text-left transition ${
        activeMedia
          ? 'border-cik-cta ring-2 ring-cik-cta'
          : 'border-cik-line hover:border-cik-cta/60'
      }`}
    >
      {!loaded && !failed ? (
        <span
          aria-hidden="true"
          data-testid="studio-gif-skeleton"
          className="cik-skeleton pointer-events-none absolute inset-0"
        />
      ) : null}

      {failed ? (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-cik-surface-2 to-cik-surface text-cik-text-3">
          <ImagePlus className="h-5 w-5" aria-hidden="true" />
        </div>
      ) : isVideoPreview ? (
        <video
          src={activeSrc}
          muted
          loop
          autoPlay
          playsInline
          onLoadedData={() => setLoaded(true)}
          onError={handleMediaError}
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : (
        <img
          ref={imgRef}
          src={activeSrc}
          alt={item.title}
          loading="eager"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={handleMediaError}
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      <span className="absolute inset-x-0 bottom-0 truncate bg-cik-bg/85 px-2 py-1 text-[10px] font-bold text-cik-text backdrop-blur-sm">
        {item.title}
      </span>
    </button>
  );
}

function makeEmptyCard(lang: StoryLanguage, idx: number): StoryCardItem {
  const uniqueSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `card-${uniqueSuffix}-${idx}`,
    headline: lang === 'tr' ? `Yeni Kart ${idx + 1}` : `New Card ${idx + 1}`,
    body:
      lang === 'tr'
        ? 'Buraya kısa, net ve birincil kaynaklı mikro bilgi özetini yazın.'
        : 'Write a crisp, verified micro-learning takeaway here.',
    question:
      lang === 'tr'
        ? 'Hızlı Tahmin: Okuyucuyu düşündüren bir soru ekleyin?'
        : 'Quick Guess: Add a question that checks comprehension?',
    options:
      lang === 'tr'
        ? ['Doğru Seçenek', 'Çeldirici 1', 'Çeldirici 2']
        : ['Correct Answer', 'Distractor 1', 'Distractor 2'],
    correctIndex: 0,
    sourceLabel: 'Scrolly Studio',
    mediaUrl: '',
    gradientId: STORY_GRADIENT_PRESETS[idx % STORY_GRADIENT_PRESETS.length].id,
    quizEnabled: true,
  };
}

export type StudioAuthTrigger = 'studio_publish' | 'studio_ai' | 'studio_gif';

interface StoryStudioClientProps {
  user: AuthUserDto | null;
  initialLanguage?: StoryLanguage;
  onLanguageChange?: (nextLang: StoryLanguage) => void;
  onRequireAuth?: (trigger: StudioAuthTrigger) => void;
  onSignedOut?: () => void;
}

function getDefaultStarterTitle(lang: StoryLanguage): string {
  return lang === 'tr'
    ? 'Demo: Kozmik Zaman & İnteraktif Medya'
    : 'Demo: Cosmic Time & Interactive Media';
}

export default function StoryStudioClient({
  user,
  initialLanguage = 'tr',
  onLanguageChange,
  onRequireAuth,
  onSignedOut,
}: StoryStudioClientProps) {
  const isGuest = !user;
  const [language, setLanguage] = useState<StoryLanguage>(initialLanguage);
  const [editingStoryId, setEditingStoryId] = useState<string | null>(null);
  const [inputType, setInputType] = useState<'url' | 'text'>('text');
  const [textInputContent, setTextInputContent] = useState('');
  const [urlInputContent, setUrlInputContent] = useState('');
  const [cardCount, setCardCount] = useState<number>(5);
  const [title, setTitle] = useState<string>(() => getDefaultStarterTitle(initialLanguage));
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [theme, setTheme] = useState<StoryTheme>({ ...DEFAULT_STORY_THEME });
  const [ctaConfig, setCtaConfig] = useState<StoryCtaConfig>({
    enabled: false,
    type: 'link',
    label: initialLanguage === 'tr' ? 'Bültene Katıl' : 'Join Newsletter',
    url: '',
    placeholder: initialLanguage === 'tr' ? 'ornek@eposta.com' : 'you@example.com',
    successMessage: initialLanguage === 'tr' ? 'Kaydın alındı!' : 'Thanks for subscribing!',
  });
  const [brandTheme, setBrandTheme] = useState<StoryBrandTheme>({
    brandName: '',
    logoUrl: '',
    hideBranding: false,
  });
  const [isPublic, setIsPublic] = useState<boolean>(true);
  const [allowEmbed, setAllowEmbed] = useState<boolean>(true);
  const [allowedDomainsInput, setAllowedDomainsInput] = useState<string>('');
  const [cards, setCards] = useState<StoryCardItem[]>(() =>
    LANDING_DEMO_CARDS[initialLanguage].map((card) => ({
      ...card,
      options: [...card.options],
    }))
  );
  const [selectedCardId, setSelectedCardId] = useState<string>(
    () => LANDING_DEMO_CARDS[initialLanguage][0]?.id ?? ''
  );
  const guestDraftDirtyRef = useRef<boolean>(false);
  const draftHydratedRef = useRef<boolean>(false);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('content');
  const [mobilePane, setMobilePane] = useState<MobilePane>('cards');
  const [aiPanelOpen, setAiPanelOpen] = useState<boolean>(true);

  const [quota, setQuota] = useState<StoryQuotaSummary>(INITIAL_QUOTA);
  const [myStories, setMyStories] = useState<StoryRecord[]>([]);
  const [loadingDashboard, setLoadingDashboard] = useState<boolean>(Boolean(user));

  const [gifQuery, setGifQuery] = useState<string>('space planet');
  const [gifResults, setGifResults] = useState<StudioGifChoice[]>([]);
  const [gifLoading, setGifLoading] = useState<boolean>(false);
  const [matchingAlternatives, setMatchingAlternatives] = useState<boolean>(false);

  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [publishedResult, setPublishedResult] = useState<{
    id: string;
    embedUrl: string;
    iframeCode: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isTr = language === 'tr';
  const activePreviewIndex = useMemo(() => {
    if (cards.length === 0) return 0;
    const idx = cards.findIndex((c) => c.id === selectedCardId);
    return idx >= 0 ? idx : 0;
  }, [cards, selectedCardId]);
  const activeCard = cards[activePreviewIndex] ?? cards[0] ?? null;

  const loadDashboard = useCallback(async () => {
    setLoadingDashboard(true);
    try {
      const res = await fetch('/api/stories', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        stories?: StoryRecord[];
        quota?: StoryQuotaSummary;
      };
      if (data.ok) {
        if (Array.isArray(data.stories)) setMyStories(data.stories);
        if (data.quota) setQuota(data.quota);
      }
    } catch {
      // Keep optimistic fallback UI
    } finally {
      setLoadingDashboard(false);
    }
  }, []);

  useEffect(() => {
    setLanguage((prev) => (prev === initialLanguage ? prev : initialLanguage));
  }, [initialLanguage]);

  useEffect(() => {
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    const saved = loadStudioGuestDraft();
    if (!saved) return;
    guestDraftDirtyRef.current = true;
    setTitle(saved.title || getDefaultStarterTitle(initialLanguage));
    setSourceUrl(saved.sourceUrl || '');
    setTheme({ ...DEFAULT_STORY_THEME, ...saved.theme });
    setCards(saved.cards);
    setSelectedCardId(saved.selectedCardId || saved.cards[0]?.id || '');
  }, [initialLanguage]);

  useEffect(() => {
    if (!draftHydratedRef.current || !isGuest || !guestDraftDirtyRef.current) return;
    saveStudioGuestDraft({
      title,
      sourceUrl,
      language,
      theme,
      cards,
      selectedCardId,
    });
  }, [cards, isGuest, language, selectedCardId, sourceUrl, theme, title]);

  const persistDraftAndRequireAuth = useCallback(
    (trigger: StudioAuthTrigger) => {
      guestDraftDirtyRef.current = true;
      saveStudioGuestDraft({
        title,
        sourceUrl,
        language,
        theme,
        cards,
        selectedCardId,
      });
      onRequireAuth?.(trigger);
    },
    [cards, language, onRequireAuth, selectedCardId, sourceUrl, theme, title]
  );

  const searchStudioGifChoices = useCallback(
    async (queryText: string) => {
      if (isGuest) {
        persistDraftAndRequireAuth('studio_gif');
        return;
      }
      setGifLoading(true);
      try {
        const params = new URLSearchParams({
          mode: 'studio',
          query: queryText.trim(),
          limit: '8',
        });
        const res = await fetch(`/api/gif?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; gifs?: StudioGifChoice[] };
        if (data.ok && Array.isArray(data.gifs)) {
          setGifResults(data.gifs);
        }
      } catch {
        // Ignore network hiccup
      } finally {
        setGifLoading(false);
      }
    },
    [isGuest, persistDraftAndRequireAuth]
  );

  useEffect(() => {
    if (!user) {
      setLoadingDashboard(false);
      return;
    }
    void loadDashboard();
    void searchStudioGifChoices('cosmos science');
  }, [user, loadDashboard, searchStudioGifChoices]);

  const handleLanguageSwitch = (nextLang: StoryLanguage) => {
    setLanguage(nextLang);
    writeLanguageCookie(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
    }
    const mem = loadUserMemory();
    if (mem.lang !== nextLang) {
      saveUserMemory({ ...mem, lang: nextLang });
    }
    onLanguageChange?.(nextLang);
    if (!editingStoryId && !guestDraftDirtyRef.current && cards[0]?.id === 'demo-1') {
      const nextCards = LANDING_DEMO_CARDS[nextLang].map((card) => ({
        ...card,
        options: [...card.options],
      }));
      setCards(nextCards);
      setTitle(getDefaultStarterTitle(nextLang));
      setSelectedCardId((curr) =>
        nextCards.some((c) => c.id === curr) ? curr : (nextCards[0]?.id ?? '')
      );
    }
  };

  const handleFillSample = () => {
    if (inputType === 'url') {
      setUrlInputContent(SAMPLE_STORY_URL);
    } else {
      setTextInputContent(isTr ? SAMPLE_TEXT_TR : SAMPLE_TEXT_EN);
    }
    setErrorMsg(null);
  };

  const handleGenerate = async () => {
    if (isGuest) {
      persistDraftAndRequireAuth('studio_ai');
      return;
    }
    const cleanInput = (inputType === 'url' ? urlInputContent : textInputContent).trim();
    if (!cleanInput) {
      setErrorMsg(
        isTr
          ? 'Lütfen bir makale URL’si veya ham metin girin.'
          : 'Please enter a public article URL or paste raw text.'
      );
      return;
    }

    setGenerating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/stories/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputType,
          content: cleanInput,
          language,
          cardCount,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        messageTr?: string;
        messageEn?: string;
        mode?: 'llm' | 'structured_fallback';
        quota?: StoryQuotaSummary;
        draft?: {
          title: string;
          sourceUrl: string | null;
          cards: StoryCardItem[];
          ctaConfig?: StoryCtaConfig;
        };
      };

      if (data.quota) {
        setQuota(data.quota);
      }

      if (!res.ok || !data.ok || !data.draft) {
        const friendly = isTr ? data.messageTr : data.messageEn;
        setErrorMsg(
          friendly ||
            (isTr
              ? `Kartlar üretilemedi (${data.error || res.status}).`
              : `Failed to generate cards (${data.error || res.status}).`)
        );
        return;
      }

      setEditingStoryId(null);
      setTitle(data.draft.title);
      setSourceUrl(data.draft.sourceUrl || '');
      setCards(data.draft.cards);
      if (data.draft.ctaConfig) {
        setCtaConfig((prev) => ({ ...prev, ...data.draft!.ctaConfig }));
      }
      setSelectedCardId(data.draft.cards[0]?.id ?? '');
      setPublishedResult(null);
      setStatusMsg(
        isTr
          ? `${data.draft.cards.length} GIF destekli kart oluşturuldu (${data.mode === 'llm' ? 'AI' : 'Akıllı Çıkarım'}).`
          : `Generated ${data.draft.cards.length} GIF-backed cards (${data.mode === 'llm' ? 'AI' : 'Smart Extract'}).`
      );
    } catch {
      setErrorMsg(
        isTr
          ? 'Bağlantı hatası: kartlar oluşturulamadı.'
          : 'Network error while generating story cards.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handlePublish = async () => {
    if (isGuest) {
      persistDraftAndRequireAuth('studio_publish');
      return;
    }
    if (!title.trim() || cards.length === 0) {
      setErrorMsg(
        isTr
          ? 'Yayınlamak için başlık ve en az 1 geçerli kart gereklidir.'
          : 'Title and at least 1 valid card are required to publish.'
      );
      return;
    }

    setPublishing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const targetUrl = editingStoryId
        ? `/api/stories/${encodeURIComponent(editingStoryId)}`
        : '/api/stories';
      const method = editingStoryId ? 'PUT' : 'POST';

      const allowedEmbedDomains = allowedDomainsInput
        .split(/[\s,;]+/)
        .map((d) => d.trim())
        .filter(Boolean);

      const res = await fetch(targetUrl, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          sourceUrl: sourceUrl.trim() || null,
          language,
          theme,
          ctaConfig,
          brandTheme,
          cards,
          isPublic,
          allowEmbed,
          allowedEmbedDomains,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        id?: string;
        embedUrl?: string;
        iframeCode?: string;
        quota?: StoryQuotaSummary;
      };

      if (data.quota) {
        setQuota(data.quota);
      }

      if (!res.ok || !data.ok || !data.id || !data.embedUrl || !data.iframeCode) {
        if (data.error === 'story_limit_reached') {
          setErrorMsg(
            isTr
              ? 'Başlangıç planında maksimum 3 yayında hikâye sınırına ulaştın. Hikâyelerim sekmesinden birini silebilir veya mevcut hikâyeni güncelleyebilirsin.'
              : 'Starter limit of 3 active stories reached. Delete an older story in My Stories or edit an existing one.'
          );
          setInspectorTab('stories');
          return;
        }
        setErrorMsg(
          isTr
            ? `Yayınlama başarısız (${data.error || res.status}).`
            : `Publish failed (${data.error || res.status}).`
        );
        return;
      }

      setEditingStoryId(data.id);
      clearStudioGuestDraft();
      guestDraftDirtyRef.current = false;
      setPublishedResult({
        id: data.id,
        embedUrl: data.embedUrl,
        iframeCode: data.iframeCode,
      });
      setStatusMsg(
        isTr
          ? 'Hikâye yayında! Embed URL ve <iframe> kodu güncellendi.'
          : 'Story saved! Embed URL and <iframe> code are ready.'
      );
      void loadDashboard();
    } catch {
      setErrorMsg(
        isTr ? 'Yayınlama sırasında ağ hatası.' : 'Network error while publishing.'
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleLoadExistingStory = (story: StoryRecord) => {
    setEditingStoryId(story.id);
    setLanguage(story.language);
    setTitle(story.title);
    setSourceUrl(story.sourceUrl || '');
    setTheme({ ...DEFAULT_STORY_THEME, ...story.theme });
    setCtaConfig({
      enabled: false,
      type: 'link',
      label: story.language === 'tr' ? 'Bültene Katıl' : 'Join Newsletter',
      url: '',
      placeholder: story.language === 'tr' ? 'ornek@eposta.com' : 'you@example.com',
      successMessage: story.language === 'tr' ? 'Kaydın alındı!' : 'Thanks for subscribing!',
      ...(story.ctaConfig || {}),
    });
    setBrandTheme({
      brandName: '',
      logoUrl: '',
      hideBranding: false,
      ...(story.brandTheme || {}),
    });
    setIsPublic(story.isPublic !== false);
    setAllowEmbed(story.allowEmbed !== false);
    setAllowedDomainsInput((story.allowedEmbedDomains || []).join(', '));
    setCards(story.cards);
    setSelectedCardId(story.cards[0]?.id ?? '');
    setInspectorTab('content');
    setMobilePane('preview');

    const origin =
      typeof window !== 'undefined' && window.location.hostname === 'localhost'
        ? window.location.origin
        : 'https://scrolly.live';
    const embedUrl = `${origin}/embed/${encodeURIComponent(story.id)}`;
    const safeTitle = story.title.replace(/"/g, '&quot;');
    setPublishedResult({
      id: story.id,
      embedUrl,
      iframeCode: `<iframe src="${embedUrl}" title="${safeTitle}" width="100%" height="640" style="border:0;border-radius:20px;overflow:hidden;max-width:460px;" loading="lazy" allow="clipboard-write" allowfullscreen></iframe>`,
    });
    setErrorMsg(null);
    setStatusMsg(
      isTr
        ? `"${story.title}" düzenleme moduna yüklendi.`
        : `Loaded "${story.title}" for editing.`
    );
  };

  const handleDeleteExistingStory = async (storyId: string) => {
    setDeletingId(storyId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { ok?: boolean; quota?: StoryQuotaSummary };
      if (data.quota) setQuota(data.quota);
      if (res.ok && data.ok) {
        setMyStories((prev) => prev.filter((s) => s.id !== storyId));
        if (editingStoryId === storyId) {
          setEditingStoryId(null);
          setPublishedResult(null);
        }
        setStatusMsg(isTr ? 'Hikâye silindi.' : 'Story deleted.');
      }
    } catch {
      setErrorMsg(isTr ? 'Silme işlemi başarısız oldu.' : 'Failed to delete story.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleResetNewDraft = () => {
    setEditingStoryId(null);
    setPublishedResult(null);
    setTitle(isTr ? 'Yeni Etkileşimli Hikâye' : 'New Interactive Story');
    setSourceUrl('');
    setCtaConfig({
      enabled: false,
      type: 'link',
      label: isTr ? 'Bültene Katıl' : 'Join Newsletter',
      url: '',
      placeholder: isTr ? 'ornek@eposta.com' : 'you@example.com',
      successMessage: isTr ? 'Kaydın alındı!' : 'Thanks for subscribing!',
    });
    setBrandTheme({ brandName: '', logoUrl: '', hideBranding: false });
    setIsPublic(true);
    setAllowEmbed(true);
    setAllowedDomainsInput('');
    const nextCard = makeEmptyCard(language, 0);
    setCards([nextCard]);
    setSelectedCardId(nextCard.id);
    setInspectorTab('content');
  };

  const handleSelectAlternativeMedia = async () => {
    if (isGuest) {
      persistDraftAndRequireAuth('studio_gif');
      return;
    }
    if (!activeCard || matchingAlternatives) return;
    const targetCardId = activeCard.id;
    setMatchingAlternatives(true);
    setErrorMsg(null);
    const searchQuery =
      gifQuery.trim() ||
      activeCard.headline.split(/\s+/).slice(0, 4).join(' ') ||
      'science discovery';

    const choices: StudioGifChoice[] = [];
    const pushChoice = (url?: string, previewUrl?: string, titleText?: string) => {
      if (!url || !/^https:\/\//i.test(url)) return;
      if (choices.some((c) => c.url === url)) return;
      choices.push({
        id: `alt-${choices.length + 1}`,
        url,
        previewUrl: previewUrl || url,
        title: titleText || `Alt #${choices.length + 1}`,
      });
    };

    try {
      const matchRes = await fetch('/api/media/match', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQuery,
          title: activeCard.headline,
          body: activeCard.body,
          language,
        }),
      }).catch(() => null);

      if (matchRes && matchRes.ok) {
        const matchData = (await matchRes.json()) as {
          primary?: StoryMediaChoice | null;
          alternatives?: StoryMediaChoice[];
          candidates?: StoryMediaChoice[];
        };
        if (matchData.primary?.url) {
          pushChoice(
            matchData.primary.url,
            matchData.primary.posterUrl,
            matchData.primary.provider || 'Primary'
          );
        }
        for (const alt of matchData.alternatives || matchData.candidates || []) {
          pushChoice(alt.url, alt.posterUrl, alt.provider || 'Alternative');
        }
      }

      if (choices.length === 0 && Array.isArray(activeCard.mediaAlternatives)) {
        for (const alt of activeCard.mediaAlternatives) {
          pushChoice(alt.url, alt.posterUrl, alt.provider || 'Preset');
        }
      }

      if (choices.length < 2) {
        const params = new URLSearchParams({
          mode: 'studio',
          query: searchQuery,
          limit: '8',
        });
        const gifRes = await fetch(`/api/gif?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
        }).catch(() => null);
        if (gifRes && gifRes.ok) {
          const gifData = (await gifRes.json()) as { ok?: boolean; gifs?: StudioGifChoice[] };
          if (gifData.ok && Array.isArray(gifData.gifs)) {
            for (const g of gifData.gifs) {
              pushChoice(g.url, g.previewUrl, g.title);
            }
          }
        }
      }

      if (choices.length > 0) {
        setGifResults(choices);
        const currentIdx = choices.findIndex((c) => c.url === activeCard.mediaUrl);
        const nextChoice = choices[(currentIdx + 1) % choices.length];
        if (nextChoice) {
          updateCardById(targetCardId, {
            mediaUrl: nextChoice.url,
            mediaAlternatives: choices.map((c) => ({
              url: c.url,
              posterUrl: c.previewUrl,
            })),
          });
          setStatusMsg(
            isTr
              ? `${choices.length} alternatif medya bulundu — sıradaki uygulandı.`
              : `Loaded ${choices.length} alternative media choices — applied next.`
          );
        }
      } else {
        setStatusMsg(
          isTr
            ? 'Alternatif medya bulunamadı; aşağıdan premium degrade seçebilirsin.'
            : 'No extra media found; choose a gradient preset below.'
        );
      }
      setInspectorTab('media');
    } finally {
      setMatchingAlternatives(false);
    }
  };

  const updateCardById = (cardId: string, patch: Partial<StoryCardItem>) => {
    guestDraftDirtyRef.current = true;
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)));
  };

  const updateOptionById = (cardId: string, optIndex: number, value: string) => {
    guestDraftDirtyRef.current = true;
    setCards((prev) =>
      prev.map((card) => {
        if (card.id !== cardId) return card;
        const nextOptions = [...card.options];
        nextOptions[optIndex] = value;
        return { ...card, options: nextOptions };
      })
    );
  };

  const addOptionToCardById = (cardId: string) => {
    guestDraftDirtyRef.current = true;
    setCards((prev) =>
      prev.map((card) => {
        if (card.id !== cardId || card.options.length >= 4) return card;
        return {
          ...card,
          options: [
            ...card.options,
            isTr ? `Seçenek ${card.options.length + 1}` : `Option ${card.options.length + 1}`,
          ],
        };
      })
    );
  };

  const removeOptionFromCardById = (cardId: string, optIndex: number) => {
    guestDraftDirtyRef.current = true;
    setCards((prev) =>
      prev.map((card) => {
        if (card.id !== cardId || card.options.length <= 2) return card;
        const nextOptions = card.options.filter((_, idx) => idx !== optIndex);
        const nextCorrect = Math.min(card.correctIndex, nextOptions.length - 1);
        return { ...card, options: nextOptions, correctIndex: nextCorrect };
      })
    );
  };

  const moveCard = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    const movingCard = cards[index];
    if (!movingCard || nextIndex < 0 || nextIndex >= cards.length) return;
    guestDraftDirtyRef.current = true;
    setCards((prev) => {
      const copy = [...prev];
      [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
      return copy;
    });
    setSelectedCardId(movingCard.id);
  };

  const duplicateCard = (index: number) => {
    if (cards.length >= 12) return;
    const source = cards[index];
    if (!source) return;
    guestDraftDirtyRef.current = true;
    const uniqueSuffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 8)
        : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copy: StoryCardItem = {
      ...source,
      id: `card-${uniqueSuffix}-copy`,
      options: [...source.options],
    };
    setCards((prev) => [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)]);
    setSelectedCardId(copy.id);
  };

  const deleteCard = (index: number) => {
    if (cards.length <= 1) return;
    guestDraftDirtyRef.current = true;
    const removedCard = cards[index];
    const nextCards = cards.filter((_, i) => i !== index);
    setCards(nextCards);
    if (removedCard && selectedCardId === removedCard.id) {
      const fallback = nextCards[Math.min(index, nextCards.length - 1)];
      if (fallback) setSelectedCardId(fallback.id);
    }
  };

  const addBlankCard = () => {
    if (cards.length >= 12) return;
    guestDraftDirtyRef.current = true;
    const newCard = makeEmptyCard(language, cards.length);
    setCards((prev) => [...prev, newCard]);
    setSelectedCardId(newCard.id);
    setInspectorTab('content');
  };

  const handleCopy = async (key: string, value: string) => {
    const copied = await copyTextToClipboard(value);
    if (copied) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    await logoutSession();
    setSigningOut(false);
    onSignedOut?.();
  };

  const backToFeedHref = isTr ? '/' : '/en';

  if (isGuest) {
    return (
      <div
        data-testid="studio-guest-sandbox"
        className="min-h-[100dvh] w-full min-w-0 overflow-x-hidden bg-cik-bg text-cik-text"
      >
        {/* Guest Studio Top Bar */}
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex w-full min-w-0 max-w-[1220px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3.5">
              <Link
                href={backToFeedHref}
                data-testid="studio-back-to-feed"
                className="scrolly-glass-pill scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-cik-surface px-3.5 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
              >
                <ArrowLeft className="h-4 w-4 text-cik-text-2" aria-hidden="true" />
                <span>{isTr ? 'Akışa Dön' : 'Back to Feed'}</span>
              </Link>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-cta/20 bg-cik-cta/10 text-cik-cta">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h1 className="cik-headline truncate leading-tight text-cik-text">
                    {isTr ? 'Scrolly Hikâye Stüdyosu' : 'Scrolly Creator Studio'}
                  </h1>
                  <p className="cik-caption-2 truncate text-cik-text-2">
                    {isTr
                      ? 'Misafir Taslağı · Yerel olarak kaydedilir'
                      : 'Guest Draft · Auto-saved locally'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div
                role="group"
                aria-label={isTr ? 'Dil seçimi' : 'Language switcher'}
                className="scrolly-glass-pill inline-flex rounded-pill bg-cik-surface p-0.5"
              >
                <button
                  type="button"
                  data-testid="studio-lang-tr"
                  onClick={() => handleLanguageSwitch('tr')}
                  className={`rounded-pill px-2.5 py-1 text-xs font-extrabold transition ${
                    isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                  }`}
                >
                  TR
                </button>
                <button
                  type="button"
                  data-testid="studio-lang-en"
                  onClick={() => handleLanguageSwitch('en')}
                  className={`rounded-pill px-3 py-1 text-xs font-extrabold transition ${
                    !isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                  }`}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                data-testid="studio-publish-btn"
                onClick={() => persistDraftAndRequireAuth('studio_publish')}
                className="scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-cta px-4 text-xs font-extrabold text-cik-on-cta shadow-sticker"
              >
                <span>{isTr ? 'Yayınlamak için Giriş Yap' : 'Sign in to Publish'}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Focused 2-Column Consumer Story Editor + Live Preview */}
        <main className="mx-auto grid w-full max-w-[1160px] grid-cols-1 items-start gap-7 px-4 py-6 sm:px-6 lg:grid-cols-12">
          {/* Left: Inline Card Editor Panel */}
          <section
            data-testid="studio-guest-editor"
            className="rounded-3xl border border-cik-line bg-cik-surface p-5 shadow-sm sm:p-6 lg:col-span-7"
          >
            {/* Card Strip Navigation */}
            <div
              role="tablist"
              aria-label={isTr ? 'Hikâye Kartları' : 'Story Cards'}
              className="mb-5 flex items-center gap-2 overflow-x-auto border-b border-cik-line pb-4"
            >
              {cards.map((card, idx) => {
                const selected = card.id === activeCard?.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    data-testid={`studio-guest-card-tab-${idx}`}
                    onClick={() => setSelectedCardId(card.id)}
                    className={`whitespace-nowrap rounded-pill border px-3.5 py-1.5 text-xs font-extrabold transition ${
                      selected
                        ? 'border-cik-cta bg-cik-cta/10 text-cik-cta shadow-sm'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text-2 hover:bg-cik-bg-elevated hover:text-cik-text'
                    }`}
                  >
                    {isTr ? `Kart ${idx + 1}` : `Card ${idx + 1}`}
                  </button>
                );
              })}

              <button
                type="button"
                data-testid="studio-add-card-btn"
                disabled={cards.length >= 12}
                onClick={addBlankCard}
                className="whitespace-nowrap rounded-pill border border-dashed border-cik-line bg-cik-bg-elevated px-3.5 py-1.5 text-xs font-bold text-cik-text-2 transition hover:border-cik-cta hover:text-cik-cta disabled:opacity-40"
              >
                {isTr ? '+ Kart Ekle' : '+ Add Card'}
              </button>

              {cards.length > 1 && activeCard ? (
                <button
                  type="button"
                  aria-label={isTr ? 'Seçili kartı sil' : 'Delete selected card'}
                  onClick={() => deleteCard(activePreviewIndex)}
                  className="ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border border-cik-line bg-cik-rose text-cik-rose-text transition hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {activeCard ? (
              <div className="space-y-5">
                {/* Headline */}
                <div>
                  <label
                    htmlFor="guest-card-headline"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-cik-text-2"
                  >
                    {isTr ? 'Başlık' : 'Headline'}
                  </label>
                  <input
                    id="guest-card-headline"
                    type="text"
                    data-testid="studio-card-headline-input"
                    value={activeCard.headline}
                    maxLength={140}
                    onChange={(e) => updateCardById(activeCard.id, { headline: e.target.value })}
                    placeholder={isTr ? 'Kart başlığı yazın...' : 'Enter card headline...'}
                    className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-bold text-cik-text transition focus:border-cik-cta focus:bg-cik-bg-elevated focus:outline-none focus:ring-2 focus:ring-cik-cta/20"
                  />
                </div>

                {/* Story Note */}
                <div>
                  <label
                    htmlFor="guest-card-note"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-cik-text-2"
                  >
                    {isTr ? 'Hikâye Notu' : 'Story Note'}
                  </label>
                  <textarea
                    id="guest-card-note"
                    rows={3}
                    data-testid="studio-card-body-input"
                    value={activeCard.body}
                    maxLength={520}
                    onChange={(e) => updateCardById(activeCard.id, { body: e.target.value })}
                    placeholder={
                      isTr ? 'Kısa ve net bir bilgi notu yazın...' : 'Write a concise story takeaway...'
                    }
                    className="w-full resize-none rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-medium leading-relaxed text-cik-text-2 transition focus:border-cik-cta focus:bg-cik-bg-elevated focus:text-cik-text focus:outline-none focus:ring-2 focus:ring-cik-cta/20"
                  />
                </div>

                {/* Quick Guess Question & Editable Answer Option Chips */}
                <div>
                  <label
                    htmlFor="guest-card-question"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-cik-text-2"
                  >
                    {isTr ? 'Hızlı Tahmin Sorusu' : 'Quick Guess Question'}
                  </label>
                  <input
                    id="guest-card-question"
                    type="text"
                    data-testid="studio-card-question-input"
                    value={activeCard.question}
                    maxLength={220}
                    onChange={(e) => updateCardById(activeCard.id, { question: e.target.value })}
                    placeholder={isTr ? 'Tahmin sorusunu yazın...' : 'Ask a quick guess question...'}
                    className="mb-2.5 w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text transition focus:border-cik-cta focus:bg-cik-bg-elevated focus:outline-none focus:ring-2 focus:ring-cik-cta/20"
                  />

                  <div
                    role="group"
                    aria-label={isTr ? 'Cevap seçenekleri' : 'Answer options'}
                    className="flex flex-wrap items-center gap-2"
                  >
                    {activeCard.options.map((opt, optIdx) => {
                      const isCorrect = activeCard.correctIndex === optIdx;
                      return (
                        <div
                          key={`${activeCard.id}-guest-opt-${optIdx}`}
                          className={`inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-semibold transition ${
                            isCorrect
                              ? 'border-cik-mint-text/30 bg-cik-mint text-cik-mint-text shadow-sm'
                              : 'border-cik-line bg-cik-surface-2 text-cik-text-2'
                          }`}
                        >
                          <button
                            type="button"
                            data-testid={`studio-option-correct-${optIdx}`}
                            aria-pressed={isCorrect}
                            aria-label={
                              isTr
                                ? `Seçenek ${optIdx + 1} doğru cevap olarak işaretle`
                                : `Mark option ${optIdx + 1} as correct`
                            }
                            onClick={() =>
                              updateCardById(activeCard.id, { correctIndex: optIdx })
                            }
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                              isCorrect
                                ? 'bg-cik-mint-text/15 text-cik-mint-text'
                                : 'border border-cik-line bg-cik-bg-elevated text-cik-text-3 hover:border-cik-cta hover:text-cik-cta'
                            }`}
                          >
                            {isCorrect ? (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-40" />
                            )}
                          </button>
                          <input
                            type="text"
                            data-testid={`studio-option-input-${optIdx}`}
                            aria-label={
                              isTr ? `Seçenek ${optIdx + 1}` : `Option ${optIdx + 1}`
                            }
                            value={opt}
                            maxLength={120}
                            size={Math.max(10, Math.min(24, opt.length + 2))}
                            onChange={(e) =>
                              updateOptionById(activeCard.id, optIdx, e.target.value)
                            }
                            className="min-w-[80px] max-w-[190px] bg-transparent text-xs font-semibold text-current focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Bottom Bar: Card Style Gradient Swatches & Sign-In Gated AI / GIF Actions */}
                <div className="mt-6 flex flex-col justify-between gap-4 border-t border-cik-line pt-5 sm:flex-row sm:items-center">
                  <div>
                    <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-cik-text-2">
                      {isTr ? 'Kart Stili' : 'Card Style'}
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={isTr ? 'Kart degrade stili' : 'Card gradient style'}
                      className="flex items-center gap-2.5"
                    >
                      {STORY_GRADIENT_PRESETS.map((preset) => {
                        const activeGrad = activeCard.gradientId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            role="radio"
                            aria-checked={activeGrad}
                            aria-label={isTr ? preset.labelTr : preset.labelEn}
                            title={isTr ? preset.labelTr : preset.labelEn}
                            data-testid={`studio-gradient-${preset.id}`}
                            onClick={() =>
                              updateCardById(activeCard.id, {
                                gradientId: preset.id,
                                mediaUrl: '',
                              })
                            }
                            style={{ background: preset.css }}
                            className={`h-7 w-7 rounded-full transition-transform ${
                              activeGrad
                                ? 'scale-105 ring-2 ring-cik-cta ring-offset-2 ring-offset-cik-surface'
                                : 'opacity-90 hover:scale-110 hover:opacity-100'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 sm:items-end">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="studio-gif-search-btn"
                        onClick={() => persistDraftAndRequireAuth('studio_gif')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3 py-2 text-xs font-bold text-cik-text-2 transition hover:border-cik-cta/40 hover:text-cik-text"
                      >
                        <ImagePlus className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                        <span>{isTr ? 'GIF Ara (Giriş)' : 'GIF Search (Sign in)'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="studio-generate-btn"
                        onClick={() => persistDraftAndRequireAuth('studio_ai')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2 text-xs font-extrabold text-cik-text transition hover:border-cik-cta/40 hover:bg-cik-bg-elevated"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                        <span>{isTr ? 'AI ile Üret (Giriş)' : 'AI Generate (Sign in)'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] font-medium text-cik-text-3">
                      {isTr
                        ? 'Özgürce düzenle. Yalnızca yayınlamaya hazır olduğunda giriş yap.'
                        : 'Try editing freely. Sign in only when ready to publish.'}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* Right: Live Preview Phone Card */}
          <aside className="flex justify-center lg:col-span-5 lg:justify-end">
            <div className="w-full max-w-[380px] rounded-[28px] border border-cik-line bg-cik-surface p-3.5 shadow-sm">
              <div className="mb-3 flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-cik-text">
                  <LayoutTemplate className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                  <span>{isTr ? 'Canlı Önizleme' : 'Live Preview'}</span>
                </div>
                <span className="rounded-pill bg-cik-cta/10 px-2.5 py-0.5 text-[11px] font-extrabold text-cik-cta">
                  {isTr
                    ? `${cards.length} Kart · Görsel + Tahmin`
                    : `${cards.length} Cards · Visual + Guess`}
                </span>
              </div>

              <div data-testid="studio-live-preview" className="h-[540px] w-full">
                <ScrollyStoryPlayer
                  storyId="preview"
                  title={title}
                  sourceUrl={sourceUrl || null}
                  language={language}
                  theme={theme}
                  cards={cards}
                  activeCardIndex={activePreviewIndex}
                  onActiveCardChange={(idx) => {
                    const nextCard = cards[idx];
                    if (nextCard && nextCard.id !== selectedCardId) {
                      setSelectedCardId(nextCard.id);
                    }
                  }}
                />
              </div>
            </div>
          </aside>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full min-w-0 overflow-x-hidden bg-cik-bg text-cik-text">
      {/* Studio Top Bar */}
      <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
        <div className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
          <div className="flex items-center gap-3">
            <Link
              href={backToFeedHref}
              data-testid="studio-back-to-feed"
              className="scrolly-glass-pill scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-surface px-3.5 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{isTr ? 'Akışa Dön' : 'Back to Feed'}</span>
            </Link>
            <div>
              <h1 className="cik-title-3 flex items-center gap-2 text-cik-text">
                <Sparkles className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                <span>{isTr ? 'Scrolly Hikâye Stüdyosu' : 'Scrolly Creator Studio'}</span>
              </h1>
              <p className="cik-caption-2 text-cik-text-2">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              data-testid="studio-quota-pill"
              className="scrolly-glass-pill inline-flex items-center gap-2 rounded-pill bg-cik-surface px-3 py-1.5 text-xs font-extrabold text-cik-text"
            >
              <span className="text-cik-cta">
                {quota.aiMonthlyRemaining}/{quota.aiMonthlyLimit}{' '}
                {isTr ? 'AI Hakkı' : 'AI Left'}
              </span>
              <span className="text-cik-text-3">·</span>
              <span className="text-cik-text-2">
                {quota.activeStoriesCount}/{quota.activeStoriesLimit}{' '}
                {isTr ? 'Yayında' : 'Live'}
              </span>
            </div>

            <div className="scrolly-glass-pill inline-flex rounded-pill bg-cik-surface p-0.5">
              <button
                type="button"
                onClick={() => handleLanguageSwitch('tr')}
                className={`rounded-pill px-2.5 py-1 text-xs font-extrabold transition ${
                  isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                }`}
              >
                TR
              </button>
              <button
                type="button"
                onClick={() => handleLanguageSwitch('en')}
                className={`rounded-pill px-2.5 py-1 text-xs font-extrabold transition ${
                  !isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              data-testid="studio-publish-btn"
              disabled={publishing || cards.length === 0}
              onClick={handlePublish}
              className="scrolly-tactile inline-flex min-h-10 items-center gap-2 rounded-pill bg-cik-cta px-4 text-xs font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-50"
            >
              {publishing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Rocket className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {editingStoryId
                  ? isTr
                    ? 'Değişiklikleri Kaydet'
                    : 'Save Changes'
                  : isTr
                    ? 'Yayınla & Embed Al'
                    : 'Publish & Get Embed'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              title={isTr ? 'Çıkış yap' : 'Sign out'}
              aria-label={isTr ? 'Çıkış yap' : 'Sign out'}
              className="scrolly-glass-pill scrolly-tactile flex h-10 w-10 items-center justify-center rounded-pill bg-cik-surface text-cik-text-2 hover:text-cik-text"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Mobile Segmented Switcher */}
        <div className="mx-auto flex max-w-[1440px] gap-1 px-4 pb-2.5 lg:hidden">
          {(
            [
              { id: 'cards', label: isTr ? 'Kartlar' : 'Cards' },
              { id: 'preview', label: isTr ? 'Önizleme' : 'Preview' },
              { id: 'inspector', label: isTr ? 'Tasarım' : 'Design' },
              { id: 'stories', label: isTr ? `Hikâyelerim (${myStories.length})` : `Stories (${myStories.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'stories') {
                  setInspectorTab('stories');
                  setMobilePane('inspector');
                } else {
                  if (tab.id === 'inspector' && inspectorTab === 'stories') {
                    setInspectorTab('content');
                  }
                  setMobilePane(tab.id);
                }
              }}
              className={`flex-1 rounded-pill py-1.5 text-[11px] font-extrabold transition ${
                (tab.id === 'stories' && mobilePane === 'inspector' && inspectorTab === 'stories') ||
                (tab.id !== 'stories' && mobilePane === tab.id && !(mobilePane === 'inspector' && inspectorTab === 'stories'))
                  ? 'bg-cik-cta text-cik-on-cta'
                  : 'border border-cik-line bg-cik-surface text-cik-text-2'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <div className="mx-auto w-full min-w-0 max-w-[1440px] px-3 pt-4 sm:px-5">
        {errorMsg ? (
          <div
            role="alert"
            className="mb-3 rounded-2xl border border-cik-rose-text/20 bg-cik-rose px-4 py-3 text-xs font-bold text-cik-rose-text"
          >
            {errorMsg}
          </div>
        ) : null}
        {statusMsg ? (
          <div
            role="status"
            className="mb-3 rounded-2xl border border-cik-mint-text/20 bg-cik-mint px-4 py-3 text-xs font-bold text-cik-mint-text"
          >
            {statusMsg}
          </div>
        ) : null}
      </div>

      {/* Canva-Style 3-Panel Studio Workspace */}
      <div className="mx-auto grid w-full max-w-[1440px] gap-4 px-3 pb-10 sm:px-5 lg:grid-cols-[minmax(250px,295px)_minmax(320px,375px)_minmax(0,1fr)] xl:grid-cols-[minmax(280px,315px)_minmax(345px,395px)_minmax(0,1fr)] 2xl:grid-cols-[320px_400px_minmax(0,1fr)] xl:gap-5">
        {/* LEFT PANEL: AI Generator + Card Deck List */}
        <section
          className={`min-w-0 space-y-4 ${
            mobilePane === 'cards' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Compact AI Source Generator */}
          <div className="scrolly-glass-surface rounded-3xl p-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAiPanelOpen((v) => !v)}
                className="flex items-center gap-2 text-left text-xs font-extrabold text-cik-text"
              >
                <Wand2 className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                <span>{isTr ? 'AI İçerik Oluşturucu' : 'AI Deck Generator'}</span>
              </button>
              <span className="rounded-pill bg-cik-cta/10 px-2 py-0.5 text-[11px] font-extrabold text-cik-cta">
                {quota.aiMonthlyRemaining}/{quota.aiMonthlyLimit}
              </span>
            </div>

            {aiPanelOpen ? (
              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-pill border border-cik-line bg-cik-surface-2 p-0.5">
                    <button
                      type="button"
                      data-testid="studio-tab-text"
                      onClick={() => setInputType('text')}
                      className={`rounded-pill px-2.5 py-1 text-[11px] font-extrabold transition ${
                        inputType === 'text'
                          ? 'bg-cik-cta text-cik-on-cta'
                          : 'text-cik-text-2 hover:text-cik-text'
                      }`}
                    >
                      {isTr ? 'Metin' : 'Text'}
                    </button>
                    <button
                      type="button"
                      data-testid="studio-tab-url"
                      onClick={() => setInputType('url')}
                      className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11px] font-extrabold transition ${
                        inputType === 'url'
                          ? 'bg-cik-cta text-cik-on-cta'
                          : 'text-cik-text-2 hover:text-cik-text'
                      }`}
                    >
                      <Globe className="h-3 w-3" aria-hidden="true" />
                      <span>URL</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="studio-sample-btn"
                      onClick={handleFillSample}
                      className="text-[11px] font-extrabold text-cik-cta underline"
                    >
                      {isTr ? 'Örnek' : 'Sample'}
                    </button>
                    <select
                      aria-label={isTr ? 'Kart sayısı' : 'Card count'}
                      value={cardCount}
                      onChange={(e) => setCardCount(Number(e.target.value))}
                      className="rounded-lg border border-cik-line bg-cik-surface px-1.5 py-1 text-[11px] font-bold text-cik-text"
                    >
                      <option value={5}>5</option>
                      <option value={6}>6</option>
                      <option value={7}>7</option>
                    </select>
                  </div>
                </div>

                {inputType === 'url' ? (
                  <input
                    type="url"
                    data-testid="studio-url-input"
                    value={urlInputContent}
                    onChange={(e) => setUrlInputContent(e.target.value)}
                    placeholder="https://science.nasa.gov/..."
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text placeholder:text-cik-text-3"
                  />
                ) : (
                  <textarea
                    rows={3}
                    data-testid="studio-text-input"
                    value={textInputContent}
                    onChange={(e) => setTextInputContent(e.target.value)}
                    placeholder={
                      isTr
                        ? 'Makale veya bülten metnini buraya yapıştırın...'
                        : 'Paste article or newsletter text...'
                    }
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text placeholder:text-cik-text-3"
                  />
                )}

                <button
                  type="button"
                  data-testid="studio-generate-btn"
                  disabled={generating || quota.aiMonthlyRemaining <= 0}
                  onClick={handleGenerate}
                  className="scrolly-tactile inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-pill bg-cik-text px-4 text-xs font-extrabold text-cik-bg-elevated disabled:opacity-45"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {quota.aiMonthlyRemaining <= 0
                      ? isTr
                        ? 'Aylık AI Hakkı Doldu (Manuel Devam Et)'
                        : 'Monthly AI Limit Reached'
                      : isTr
                        ? 'AI ile GIF’li Kart Üret (1 Hak)'
                        : 'Generate GIF Deck (1 Credit)'}
                  </span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Card Stack Header + Add Blank Card (0 AI cost) */}
          <div className="scrolly-glass-surface space-y-3 rounded-3xl p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="cik-headline text-cik-text">
                  {isTr ? `Kartlar (${cards.length})` : `Cards (${cards.length})`}
                </h2>
                <p className="cik-caption-2 text-cik-text-2">
                  {isTr ? 'Manuel ekleme ücretsizdir (0 AI)' : 'Manual cards cost 0 AI credits'}
                </p>
              </div>
              <button
                type="button"
                data-testid="studio-add-card-btn"
                disabled={cards.length >= 12}
                onClick={addBlankCard}
                className="scrolly-tactile inline-flex min-h-9 items-center gap-1 rounded-pill border border-cik-line bg-cik-cta/10 px-3 text-xs font-extrabold text-cik-cta disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isTr ? 'Boş Kart' : 'Blank Card'}</span>
              </button>
            </div>

            <div className="scrollbar-thin max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
              {cards.map((card, idx) => {
                const selected = card.id === activeCard?.id;
                return (
                  <div
                    key={card.id}
                    data-testid={`studio-card-row-${idx}`}
                    data-selected={selected ? 'true' : 'false'}
                    onClick={() => setSelectedCardId(card.id)}
                    className={`group flex cursor-pointer items-center gap-2.5 rounded-2xl border p-2.5 transition ${
                      selected
                        ? 'border-cik-cta bg-cik-cta/10'
                        : 'border-cik-line bg-cik-surface-2 hover:bg-cik-surface'
                    }`}
                  >
                    <div
                      style={{ background: getStoryGradientCss(card.gradientId, idx) }}
                      className="relative h-12 w-10 shrink-0 overflow-hidden rounded-xl border border-cik-line"
                    >
                      {card.mediaUrl ? (
                        <img
                          src={card.mediaUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                      <span className="absolute left-1 top-1 rounded bg-cik-bg/85 px-1 text-[9px] font-extrabold text-cik-text">
                        {idx + 1}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-extrabold text-cik-text">
                        {card.headline}
                      </p>
                      <p className="truncate text-[11px] font-semibold text-cik-text-2">
                        {card.mediaUrl
                          ? isTr
                            ? 'GIF / Medya'
                            : 'GIF / Media'
                          : isTr
                            ? 'Degrade'
                            : 'Gradient'}
                        {card.quizEnabled !== false
                          ? isTr
                            ? ' · Hızlı Tahmin'
                            : ' · Quick Guess'
                          : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={isTr ? 'Yukarı taşı' : 'Move up'}
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveCard(idx, -1);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-cik-line bg-cik-surface text-cik-text disabled:opacity-35"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={isTr ? 'Aşağı taşı' : 'Move down'}
                        disabled={idx >= cards.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveCard(idx, 1);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-cik-line bg-cik-surface text-cik-text disabled:opacity-35"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={isTr ? 'Kopyala' : 'Duplicate'}
                        disabled={cards.length >= 12}
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateCard(idx);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-cik-line bg-cik-surface text-cik-text disabled:opacity-35"
                      >
                        <CopyPlus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={isTr ? 'Kartı sil' : 'Delete card'}
                        disabled={cards.length <= 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCard(idx);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-cik-line bg-cik-rose text-cik-rose-text disabled:opacity-35"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* CENTER PANEL: Live Interactive Phone Stage + Embed Box */}
        <section
          className={`min-w-0 space-y-4 ${
            mobilePane === 'preview' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="scrolly-glass-surface rounded-[30px] p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="cik-caption-1 text-cik-text-2">
                {isTr ? 'Canlı Embed Önizleme' : 'Live Embed Stage'}
              </span>
              {editingStoryId ? (
                <button
                  type="button"
                  onClick={handleResetNewDraft}
                  className="text-[11px] font-extrabold text-cik-cta underline"
                >
                  {isTr ? '+ Yeni Taslak' : '+ New Draft'}
                </button>
              ) : (
                <span className="cik-caption-2 text-cik-text-3">
                  #{activePreviewIndex + 1} / {cards.length}
                </span>
              )}
            </div>
            <div className="h-[620px] w-full">
              <ScrollyStoryPlayer
                storyId={editingStoryId || undefined}
                title={title}
                sourceUrl={sourceUrl || null}
                language={language}
                theme={theme}
                ctaConfig={ctaConfig}
                brandTheme={brandTheme}
                cards={cards}
                activeCardIndex={activePreviewIndex}
                onActiveCardChange={(idx) => {
                  const nextCard = cards[idx];
                  if (nextCard && nextCard.id !== selectedCardId) {
                    setSelectedCardId(nextCard.id);
                  }
                }}
              />
            </div>
          </div>

          {publishedResult ? (
            <div
              data-testid="studio-embed-output"
              className="scrolly-glass-surface space-y-2.5 rounded-3xl p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="cik-headline flex items-center gap-1.5 text-cik-text">
                  <Code2 className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                  <span>{isTr ? 'Hazır <iframe> Kodu' : 'Ready <iframe> Code'}</span>
                </h3>
                <a
                  href={publishedResult.embedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta underline"
                >
                  <span>{isTr ? 'Önizle' : 'Open'}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <textarea
                readOnly
                rows={3}
                value={publishedResult.iframeCode}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated p-2.5 font-mono text-[11px] text-cik-text"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="studio-copy-iframe-btn"
                  onClick={() => handleCopy('iframe', publishedResult.iframeCode)}
                  className="scrolly-tactile inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-pill bg-cik-cta px-3 text-xs font-extrabold text-cik-on-cta"
                >
                  {copiedKey === 'iframe' ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {copiedKey === 'iframe'
                      ? isTr
                        ? 'Kopyalandı'
                        : 'Copied'
                      : isTr
                        ? '<iframe> Kopyala'
                        : 'Copy <iframe>'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('url', publishedResult.embedUrl)}
                  className="scrolly-tactile inline-flex min-h-9 items-center justify-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-3 text-xs font-extrabold text-cik-text"
                >
                  {copiedKey === 'url' ? (
                    <Check className="h-3.5 w-3.5 text-cik-mint-text" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>URL</span>
                </button>
              </div>
            </div>
          ) : null}
        </section>

        {/* RIGHT PANEL: Canva-Style Inspector + My Stories */}
        <aside
          className={`min-w-0 space-y-4 ${
            mobilePane === 'inspector' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="scrolly-glass-surface min-w-0 rounded-3xl p-4">
            {/* Inspector Tabs */}
            <div className="mb-4 flex items-center gap-1 rounded-2xl border border-cik-line bg-cik-surface-2 p-1">
              {(
                [
                  { id: 'content', icon: Type, label: isTr ? 'İçerik' : 'Content' },
                  { id: 'media', icon: ImagePlus, label: isTr ? 'Medya' : 'Media' },
                  { id: 'design', icon: Palette, label: isTr ? 'Tasarım' : 'Style' },
                  {
                    id: 'stories',
                    icon: FolderKanban,
                    label: isTr ? `Hikâyeler (${myStories.length})` : `Mine (${myStories.length})`,
                  },
                ] as const
              ).map((tab) => {
                const TabIcon = tab.icon;
                const active = inspectorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`studio-inspector-tab-${tab.id}`}
                    title={tab.label}
                    onClick={() => setInspectorTab(tab.id)}
                    className={`flex min-w-0 items-center justify-center gap-1 rounded-xl px-2 py-2 text-[11px] font-extrabold transition ${
                      tab.id === 'stories' ? 'flex-[1.35]' : 'flex-1'
                    } ${
                      active
                        ? 'bg-cik-cta text-cik-on-cta shadow-e1'
                        : 'text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    <TabIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: CONTENT & QUIZ */}
            {inspectorTab === 'content' && activeCard ? (
              <div className="min-w-0 space-y-4">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="min-w-0 space-y-1">
                    <span className="cik-caption-1 block text-cik-text-2">
                      {isTr ? 'Hikâye Başlığı' : 'Deck Title'}
                    </span>
                    <input
                      type="text"
                      data-testid="studio-title-input"
                      value={title}
                      maxLength={140}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-bold text-cik-text"
                    />
                  </label>
                  <label className="min-w-0 space-y-1">
                    <span className="cik-caption-1 block text-cik-text-2">
                      {isTr ? 'Kaynak Linki' : 'Source URL'}
                    </span>
                    <div className="flex min-w-0 gap-1.5">
                      <input
                        type="url"
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                        placeholder="https://..."
                        className="min-w-0 flex-1 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                      />
                      {/^https?:\/\//i.test(sourceUrl.trim()) ? (
                        <button
                          type="button"
                          disabled={generating || quota.aiMonthlyRemaining <= 0}
                          onClick={async () => {
                            setInputType('url');
                            setUrlInputContent(sourceUrl.trim());
                            setGenerating(true);
                            setErrorMsg(null);
                            try {
                              const res = await fetch('/api/stories/generate', {
                                method: 'POST',
                                credentials: 'same-origin',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  inputType: 'url',
                                  sourceUrl: sourceUrl.trim(),
                                  content: sourceUrl.trim(),
                                  language,
                                  cardCount,
                                }),
                              });
                              const data = (await res.json()) as {
                                ok?: boolean;
                                error?: string;
                                mode?: 'llm' | 'structured_fallback';
                                quota?: StoryQuotaSummary;
                                draft?: {
                                  title: string;
                                  sourceUrl: string | null;
                                  cards: StoryCardItem[];
                                  ctaConfig?: StoryCtaConfig;
                                };
                              };
                              if (data.quota) setQuota(data.quota);
                              if (res.ok && data.ok && data.draft) {
                                setEditingStoryId(null);
                                setTitle(data.draft.title);
                                setSourceUrl(data.draft.sourceUrl || sourceUrl.trim());
                                setCards(data.draft.cards);
                                if (data.draft.ctaConfig) {
                                  setCtaConfig((prev) => ({ ...prev, ...data.draft!.ctaConfig }));
                                }
                                setSelectedCardId(data.draft.cards[0]?.id ?? '');
                                setStatusMsg(
                                  isTr
                                    ? `${data.draft.cards.length} kart URL’den üretildi.`
                                    : `Generated ${data.draft.cards.length} cards from URL.`
                                );
                              } else {
                                setErrorMsg(data.error || 'generation_failed');
                              }
                            } finally {
                              setGenerating(false);
                            }
                          }}
                          className="shrink-0 rounded-xl bg-cik-cta/10 px-2.5 py-2 text-[11px] font-extrabold text-cik-cta disabled:opacity-50"
                        >
                          {isTr ? '5–7 Kart' : '5–7 Cards'}
                        </button>
                      ) : null}
                    </div>
                  </label>
                </div>

                <div className="min-w-0 space-y-2.5 border-t border-cik-line pt-3">
                  <p className="cik-caption-1 text-cik-cta">
                    {isTr
                      ? `Seçili Kart #${activePreviewIndex + 1}`
                      : `Selected Card #${activePreviewIndex + 1}`}
                  </p>
                  <input
                    type="text"
                    data-testid="studio-card-headline-input"
                    value={activeCard.headline}
                    maxLength={140}
                    placeholder={isTr ? 'Kart başlığı' : 'Card headline'}
                    onChange={(e) =>
                      updateCardById(activeCard.id, { headline: e.target.value })
                    }
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-sm font-bold text-cik-text"
                  />
                  <textarea
                    rows={3}
                    data-testid="studio-card-body-input"
                    value={activeCard.body}
                    maxLength={520}
                    placeholder={isTr ? 'Kısa açıklama metni' : 'Takeaway body copy'}
                    onChange={(e) =>
                      updateCardById(activeCard.id, { body: e.target.value })
                    }
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text-2"
                  />
                  <input
                    type="text"
                    value={activeCard.sourceLabel}
                    maxLength={100}
                    placeholder={isTr ? 'Kaynak etiketi' : 'Source badge label'}
                    onChange={(e) =>
                      updateCardById(activeCard.id, { sourceLabel: e.target.value })
                    }
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text-2"
                  />
                </div>

                {/* Quick Guess Toggle + Editor */}
                <div className="min-w-0 space-y-2.5 rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cik-text">
                      <HelpCircle className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                      <span>{isTr ? 'Hızlı Tahmin' : 'Quick Guess'}</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeCard.quizEnabled !== false}
                      onClick={() =>
                        updateCardById(activeCard.id, {
                          quizEnabled: activeCard.quizEnabled === false,
                        })
                      }
                      className={`rounded-pill px-3 py-1 text-[11px] font-extrabold transition ${
                        activeCard.quizEnabled !== false
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'border border-cik-line bg-cik-surface text-cik-text-2'
                      }`}
                    >
                      {activeCard.quizEnabled !== false
                        ? isTr
                          ? 'Açık'
                          : 'Enabled'
                        : isTr
                          ? 'Kapalı'
                          : 'Hidden'}
                    </button>
                  </div>

                  {activeCard.quizEnabled !== false ? (
                    <div className="min-w-0 space-y-2">
                      <input
                        type="text"
                        value={activeCard.question}
                        maxLength={220}
                        placeholder={isTr ? 'Soru metni' : 'Question text'}
                        onChange={(e) =>
                          updateCardById(activeCard.id, { question: e.target.value })
                        }
                        className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-bold text-cik-text"
                      />
                      {activeCard.options.map((opt, optIdx) => (
                        <div key={`${activeCard.id}-opt-${optIdx}`} className="flex min-w-0 items-center gap-1.5">
                          <input
                            type="radio"
                            name={`correct-${activeCard.id}`}
                            aria-label={`${isTr ? 'Doğru şık' : 'Correct'} ${optIdx + 1}`}
                            checked={activeCard.correctIndex === optIdx}
                            onChange={() =>
                              updateCardById(activeCard.id, { correctIndex: optIdx })
                            }
                            className="h-4 w-4 shrink-0 accent-cik-cta"
                          />
                          <input
                            type="text"
                            value={opt}
                            maxLength={120}
                            onChange={(e) =>
                              updateOptionById(activeCard.id, optIdx, e.target.value)
                            }
                            className="min-w-0 flex-1 rounded-xl border border-cik-line bg-cik-bg-elevated px-2.5 py-1.5 text-xs font-semibold text-cik-text"
                          />
                          {activeCard.options.length > 2 ? (
                            <button
                              type="button"
                              aria-label={isTr ? 'Şıkkı sil' : 'Remove option'}
                              onClick={() =>
                                removeOptionFromCardById(activeCard.id, optIdx)
                              }
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-cik-rose-text hover:bg-cik-rose"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                      {activeCard.options.length < 4 ? (
                        <button
                          type="button"
                          onClick={() => addOptionToCardById(activeCard.id)}
                          className="text-[11px] font-extrabold text-cik-cta underline"
                        >
                          {isTr ? '+ Şık Ekle' : '+ Add Option'}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Optional CTA Button */}
                <div className="min-w-0 space-y-2 rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <p className="cik-caption-1 text-cik-text-2">
                    {isTr ? 'Kart Altı CTA Butonu (Opsiyonel)' : 'Card CTA Button (Optional)'}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={activeCard.ctaLabel || ''}
                      onChange={(e) =>
                        updateCardById(activeCard.id, { ctaLabel: e.target.value })
                      }
                      placeholder={isTr ? 'Örn: Makaleyi Oku' : 'e.g. Read Full Guide'}
                      className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-2.5 py-2 text-xs font-semibold text-cik-text"
                    />
                    <input
                      type="url"
                      value={activeCard.ctaUrl || ''}
                      onChange={(e) =>
                        updateCardById(activeCard.id, { ctaUrl: e.target.value })
                      }
                      placeholder="https://..."
                      className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-2.5 py-2 text-xs font-semibold text-cik-text"
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {/* TAB 2: MEDIA & GIF PICKER */}
            {inspectorTab === 'media' && activeCard ? (
              <div className="min-w-0 space-y-4">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="cik-caption-1 text-cik-text-2">
                      {isTr ? 'GIF / Video Ara & Değiştir' : 'Search & Swap GIF / Video'}
                    </p>
                    <button
                      type="button"
                      data-testid="studio-alt-media-btn"
                      disabled={matchingAlternatives}
                      onClick={() => void handleSelectAlternativeMedia()}
                      className="scrolly-tactile inline-flex shrink-0 items-center gap-1 rounded-pill border border-cik-line bg-cik-pink px-2.5 py-1 text-[11px] font-extrabold text-cik-cta disabled:opacity-50"
                    >
                      {matchingAlternatives ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {isTr ? 'Alternatif GIF/Video Seç' : 'Pick Alternative GIF/Video'}
                      </span>
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void searchStudioGifChoices(gifQuery);
                    }}
                    className="flex min-w-0 gap-2"
                  >
                    <input
                      type="text"
                      data-testid="studio-gif-search-input"
                      value={gifQuery}
                      onChange={(e) => setGifQuery(e.target.value)}
                      placeholder={isTr ? 'Örn: space nebula, brain, ocean...' : 'e.g. space, ocean, science'}
                      className="min-w-0 flex-1 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                    />
                    <button
                      type="submit"
                      disabled={gifLoading}
                      className="scrolly-tactile inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl bg-cik-cta px-3 text-xs font-extrabold text-cik-on-cta"
                    >
                      {gifLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isTr ? 'Ara' : 'Search'}</span>
                    </button>
                  </form>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {gifLoading
                      ? Array.from({ length: 6 }, (_, skeletonIdx) => (
                          <div
                            key={`gif-skeleton-${skeletonIdx}`}
                            data-testid="studio-gif-loading-skeleton"
                            aria-hidden="true"
                            className="cik-skeleton h-24 w-full rounded-xl border border-cik-line"
                          />
                        ))
                      : gifResults.map((item) => (
                          <StudioGifTile
                            key={item.id}
                            item={item}
                            activeMedia={activeCard.mediaUrl === item.url}
                            onSelect={() => updateCardById(activeCard.id, { mediaUrl: item.url })}
                          />
                        ))}
                  </div>
                </div>

                <div className="min-w-0 space-y-2 border-t border-cik-line pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="cik-caption-1 text-cik-text-2">
                      {isTr ? 'Özel Görsel / GIF URL' : 'Custom Media URL (https)'}
                    </span>
                    {activeCard.mediaUrl ? (
                      <button
                        type="button"
                        onClick={() => updateCardById(activeCard.id, { mediaUrl: '' })}
                        className="shrink-0 text-[11px] font-extrabold text-cik-rose-text underline"
                      >
                        {isTr ? 'Görseli Kaldır' : 'Remove Media'}
                      </button>
                    ) : null}
                  </div>
                  <input
                    type="url"
                    value={activeCard.mediaUrl}
                    onChange={(e) =>
                      updateCardById(activeCard.id, { mediaUrl: e.target.value })
                    }
                    placeholder="https://media.giphy.com/..."
                    className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                  />
                </div>

                <div className="min-w-0 space-y-2 border-t border-cik-line pt-3">
                  <p className="cik-caption-1 text-cik-text-2">
                    {isTr ? 'Premium Arka Plan Degradeleri' : 'Premium Gradient Presets'}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {STORY_GRADIENT_PRESETS.map((preset) => {
                      const activeGrad = activeCard.gradientId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateCardById(activeCard.id, { gradientId: preset.id })
                          }
                          style={{ background: preset.css }}
                          className={`relative h-14 min-w-0 rounded-xl border transition ${
                            activeGrad
                              ? 'border-cik-cta ring-2 ring-cik-cta'
                              : 'border-cik-line opacity-90 hover:opacity-100'
                          }`}
                        >
                          <span className="absolute inset-x-1 bottom-1 truncate rounded bg-cik-bg/85 px-1.5 py-0.5 text-[10px] font-extrabold text-cik-text">
                            {isTr ? preset.labelTr : preset.labelEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* TAB 3: CANVA-STYLE DESIGN & THEME */}
            {inspectorTab === 'design' ? (
              <div className="min-w-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="cik-caption-1 text-cik-text-2">
                    {isTr ? 'Tema Modu' : 'Color Mode'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTheme((prev) => ({ ...prev, mode: 'dark' }))}
                      className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-bold transition ${
                        theme.mode === 'dark'
                          ? 'border-cik-cta bg-cik-pink text-cik-cta'
                          : 'border-cik-line bg-cik-surface text-cik-text-2'
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Dark</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTheme((prev) => ({ ...prev, mode: 'light' }))}
                      className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-bold transition ${
                        theme.mode === 'light'
                          ? 'border-cik-cta bg-cik-pink text-cik-cta'
                          : 'border-cik-line bg-cik-surface text-cik-text-2'
                      }`}
                    >
                      <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Light</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-cik-text-2">
                    <span>{isTr ? 'Arka Plan Karartma (Overlay)' : 'Background Overlay'}</span>
                    <span className="font-mono text-cik-cta">
                      %{theme.overlayOpacity ?? 58}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={85}
                    value={theme.overlayOpacity ?? 58}
                    onChange={(e) =>
                      setTheme((prev) => ({
                        ...prev,
                        overlayOpacity: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-cik-cta"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="cik-caption-1 block text-cik-text-2">
                    {isTr ? 'Kart Yüzeyi' : 'Card Surface'}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'glass', label: isTr ? 'Cam (Glass)' : 'Glass' },
                        { id: 'solid', label: isTr ? 'Opak' : 'Solid' },
                        { id: 'editorial', label: isTr ? 'Editöryal' : 'Editorial' },
                      ] as ReadonlyArray<{ id: StorySurfaceStyle; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setTheme((prev) => ({ ...prev, surfaceStyle: opt.id }))
                        }
                        className={`min-w-0 truncate rounded-xl border px-2 py-2 text-xs font-extrabold transition ${
                          (theme.surfaceStyle ?? 'glass') === opt.id
                            ? 'border-cik-cta bg-cik-pink text-cik-cta'
                            : 'border-cik-line bg-cik-surface text-cik-text-2'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 xl:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <span className="cik-caption-1 block text-cik-text-2">
                      {isTr ? 'Metin Hizalama' : 'Alignment'}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setTheme((prev) => ({ ...prev, textAlign: 'left' }))
                        }
                        className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold ${
                          (theme.textAlign ?? 'left') === 'left'
                            ? 'border-cik-cta bg-cik-pink text-cik-cta'
                            : 'border-cik-line bg-cik-surface text-cik-text-2'
                        }`}
                      >
                        <AlignLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isTr ? 'Sol' : 'Left'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTheme((prev) => ({ ...prev, textAlign: 'center' }))
                        }
                        className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold ${
                          theme.textAlign === 'center'
                            ? 'border-cik-cta bg-cik-pink text-cik-cta'
                            : 'border-cik-line bg-cik-surface text-cik-text-2'
                        }`}
                      >
                        <AlignCenter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isTr ? 'Orta' : 'Center'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <span className="cik-caption-1 block text-cik-text-2">
                      {isTr ? 'Yazı Tipi' : 'Typography'}
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'modern', label: 'Modern' },
                          { id: 'editorial', label: 'Serif' },
                          { id: 'rounded', label: 'Round' },
                        ] as ReadonlyArray<{ id: StoryFontStyle; label: string }>
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setTheme((prev) => ({ ...prev, fontStyle: f.id }))
                          }
                          className={`min-w-0 truncate rounded-xl border px-1.5 py-2 text-[11px] font-bold ${
                            (theme.fontStyle ?? 'modern') === f.id
                              ? 'border-cik-cta bg-cik-pink text-cik-cta'
                              : 'border-cik-line bg-cik-surface text-cik-text-2'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 border-t border-cik-line pt-3">
                  <span className="cik-caption-1 block text-cik-text-2">
                    {isTr ? 'Vurgu Rengi' : 'Accent Color'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {STORY_ACCENT_PRESETS.map((preset) => {
                      const selected =
                        (brandTheme.accent || theme.accent).toUpperCase() === preset.hex.toUpperCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-label={preset.label}
                          title={preset.label}
                          onClick={() => {
                            setTheme((prev) => ({ ...prev, accent: preset.hex }));
                            setBrandTheme((prev) => ({ ...prev, accent: preset.hex }));
                          }}
                          style={{ backgroundColor: preset.hex }}
                          className={`h-8 w-8 rounded-pill border-2 transition ${
                            selected
                              ? 'scale-110 border-cik-text ring-2 ring-cik-focus'
                              : 'border-cik-bg-elevated opacity-85 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Studio Pro: Final Slide CTA Config */}
                <div className="space-y-3 border-t border-cik-line pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="cik-caption-1 text-cik-text-2">
                      {isTr ? 'Son Slayt CTA (Studio Pro)' : 'Final Slide CTA (Studio Pro)'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(ctaConfig.enabled)}
                      data-testid="studio-pro-cta-toggle"
                      onClick={() =>
                        setCtaConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
                      }
                      className={`rounded-pill px-3 py-1 text-[11px] font-extrabold transition ${
                        ctaConfig.enabled
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'border border-cik-line bg-cik-surface text-cik-text-2'
                      }`}
                    >
                      {ctaConfig.enabled
                        ? isTr
                          ? 'Açık'
                          : 'Enabled'
                        : isTr
                          ? 'Kapalı'
                          : 'Off'}
                    </button>
                  </div>

                  {ctaConfig.enabled ? (
                    <div className="space-y-2 rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCtaConfig((prev) => ({ ...prev, type: 'link' }))}
                          className={`rounded-xl border py-1.5 text-xs font-extrabold ${
                            (ctaConfig.type ?? 'link') === 'link'
                              ? 'border-cik-cta bg-cik-pink text-cik-cta'
                              : 'border-cik-line bg-cik-surface text-cik-text-2'
                          }`}
                        >
                          {isTr ? 'Link Butonu' : 'Link Button'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCtaConfig((prev) => ({ ...prev, type: 'newsletter' }))
                          }
                          className={`rounded-xl border py-1.5 text-xs font-extrabold ${
                            ctaConfig.type === 'newsletter'
                              ? 'border-cik-cta bg-cik-pink text-cik-cta'
                              : 'border-cik-line bg-cik-surface text-cik-text-2'
                          }`}
                        >
                          {isTr ? 'Bülten Kaydı' : 'Newsletter'}
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={80}
                        value={ctaConfig.label || ''}
                        onChange={(e) =>
                          setCtaConfig((prev) => ({ ...prev, label: e.target.value }))
                        }
                        placeholder={
                          ctaConfig.type === 'newsletter'
                            ? isTr
                              ? 'Abone Ol'
                              : 'Subscribe'
                            : isTr
                              ? 'Kaynağı İncele'
                              : 'Read Full Article'
                        }
                        className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                      />
                      {ctaConfig.type === 'newsletter' ? (
                        <input
                          type="text"
                          maxLength={80}
                          value={ctaConfig.placeholder || ''}
                          onChange={(e) =>
                            setCtaConfig((prev) => ({ ...prev, placeholder: e.target.value }))
                          }
                          placeholder={isTr ? 'E-posta ipucu' : 'Email placeholder'}
                          className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                        />
                      ) : (
                        <input
                          type="url"
                          value={ctaConfig.url || ''}
                          onChange={(e) =>
                            setCtaConfig((prev) => ({ ...prev, url: e.target.value }))
                          }
                          placeholder="https://..."
                          className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                        />
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Studio Pro: Special Brand Theme */}
                <div className="space-y-2.5 border-t border-cik-line pt-3">
                  <span className="cik-caption-1 block text-cik-text-2">
                    {isTr ? 'Marka & Özel Markalı Oynatıcı' : 'Brand & White-Label Theme'}
                  </span>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={brandTheme.brandName || ''}
                      onChange={(e) =>
                        setBrandTheme((prev) => ({ ...prev, brandName: e.target.value }))
                      }
                      placeholder={isTr ? 'Marka / Yayın Adı' : 'Brand / Publisher Name'}
                      className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                    />
                    <input
                      type="url"
                      value={brandTheme.logoUrl || ''}
                      onChange={(e) =>
                        setBrandTheme((prev) => ({ ...prev, logoUrl: e.target.value }))
                      }
                      placeholder={isTr ? 'Logo URL (https://...)' : 'Logo URL (https://...)'}
                      className="w-full min-w-0 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-cik-line bg-cik-surface-2 px-3 py-2">
                    <span className="text-xs font-bold text-cik-text">
                      {isTr ? 'Scrolly.live alt bilgisini gizle' : 'Hide Scrolly.live footer'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(brandTheme.hideBranding)}
                      data-testid="studio-hide-branding-toggle"
                      onClick={() =>
                        setBrandTheme((prev) => ({
                          ...prev,
                          hideBranding: !prev.hideBranding,
                        }))
                      }
                      className={`shrink-0 rounded-pill px-3 py-1 text-[11px] font-extrabold transition ${
                        brandTheme.hideBranding
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'border border-cik-line bg-cik-surface text-cik-text-2'
                      }`}
                    >
                      {brandTheme.hideBranding
                        ? isTr
                          ? 'Özel Marka'
                          : 'Hidden'
                        : isTr
                          ? 'Görünür'
                          : 'Visible'}
                    </button>
                  </div>
                </div>

                {/* Publish Visibility & Iframe Embed Access Control */}
                <div className="space-y-3 border-t border-cik-line pt-3">
                  <span className="cik-caption-1 block text-cik-text-2">
                    {isTr ? 'Yayın & Embed Güvenliği' : 'Publish & Embed Access'}
                  </span>

                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-cik-line bg-cik-surface-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-cik-text">
                        {isTr ? 'Yayın Durumu' : 'Visibility'}
                      </p>
                      <p className="text-[11px] font-semibold text-cik-text-2">
                        {isPublic
                          ? isTr
                            ? 'Herkese açık (/embed erişilebilir)'
                            : 'Public (/embed reachable)'
                          : isTr
                            ? 'Taslak (/embed 404 döner)'
                            : 'Draft (/embed returns 404)'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isPublic}
                      data-testid="studio-public-toggle"
                      onClick={() => setIsPublic((v) => !v)}
                      className={`shrink-0 rounded-pill px-3 py-1 text-[11px] font-extrabold transition ${
                        isPublic
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'bg-cik-butter text-cik-butter-text'
                      }`}
                    >
                      {isPublic
                        ? isTr
                          ? 'Yayında'
                          : 'Public'
                        : isTr
                          ? 'Taslak'
                          : 'Draft'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-cik-line bg-cik-surface-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-cik-text">
                        {isTr ? 'Harici Sitelerde Embed' : 'External Iframe Embed'}
                      </p>
                      <p className="text-[11px] font-semibold text-cik-text-2">
                        {allowEmbed
                          ? isTr
                            ? 'İzin verilen domainlerde çalışır'
                            : 'Allowed for external frames'
                          : isTr
                            ? 'Yalnızca Scrolly içinde (frame-ancestors self)'
                            : 'Restricted to self only'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowEmbed}
                      data-testid="studio-allow-embed-toggle"
                      onClick={() => setAllowEmbed((v) => !v)}
                      className={`shrink-0 rounded-pill px-3 py-1 text-[11px] font-extrabold transition ${
                        allowEmbed
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'bg-cik-rose text-cik-rose-text'
                      }`}
                    >
                      {allowEmbed
                        ? isTr
                          ? 'Açık'
                          : 'Allowed'
                        : isTr
                          ? 'Kapalı'
                          : 'Blocked'}
                    </button>
                  </div>

                  {allowEmbed ? (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-cik-text-2">
                        {isTr
                          ? 'İzinli Embed Domainleri (opsiyonel)'
                          : 'Allowed Embed Domains (optional)'}
                      </span>
                      <input
                        type="text"
                        data-testid="studio-allowed-domains-input"
                        value={allowedDomainsInput}
                        onChange={(e) => setAllowedDomainsInput(e.target.value)}
                        placeholder="ornek.com, blog.ornek.com"
                        className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2 text-xs font-semibold text-cik-text placeholder:text-cik-text-3"
                      />
                      <span className="block text-[10px] font-semibold text-cik-text-3">
                        {isTr
                          ? 'Boş bırakılırsa tüm domainlere (*), doldurulursa yalnızca self ve yazılı domainlere izin verilir.'
                          : 'Leave empty for any site (*), or comma-separate domains to restrict frame-ancestors.'}
                      </span>
                    </label>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* TAB 4: MY STORIES DASHBOARD */}
            {inspectorTab === 'stories' ? (
              <div className="min-w-0 space-y-3" data-testid="studio-my-stories-list">
                <div className="flex items-center justify-between">
                  <p className="cik-caption-1 text-cik-text-2">
                    {isTr
                      ? `Yayınlanan Hikâyeler (${myStories.length}/${quota.activeStoriesLimit})`
                      : `Published Stories (${myStories.length}/${quota.activeStoriesLimit})`}
                  </p>
                  <button
                    type="button"
                    onClick={handleResetNewDraft}
                    className="text-xs font-extrabold text-cik-cta underline"
                  >
                    {isTr ? '+ Yeni Oluştur' : '+ Create New'}
                  </button>
                </div>

                {loadingDashboard ? (
                  <div className="flex items-center justify-center py-8 text-xs font-bold text-cik-text-2">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{isTr ? 'Yükleniyor...' : 'Loading stories...'}</span>
                  </div>
                ) : myStories.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-cik-line bg-cik-surface-2 p-5 text-center text-xs font-semibold text-cik-text-2">
                    {isTr
                      ? 'Henüz yayınlanmış hikâyen yok. Sağ üstteki “Yayınla & Embed Al” butonuyla ilk hikâyeni oluştur.'
                      : 'No published stories yet. Hit “Publish & Get Embed” to save your first deck.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {myStories.map((story) => {
                      const origin =
                        typeof window !== 'undefined' ? window.location.origin : 'https://scrolly.live';
                      const iframeSnippet = `<iframe src="${origin}/embed/${encodeURIComponent(
                        story.id
                      )}" title="${story.title.replace(/"/g, '&quot;')}" width="100%" height="640" style="border:0;border-radius:20px;overflow:hidden;max-width:460px;" loading="lazy" allow="clipboard-write" allowfullscreen></iframe>`;
                      return (
                        <article
                          key={story.id}
                          className="min-w-0 space-y-2.5 overflow-hidden rounded-2xl border border-cik-line bg-cik-surface-2 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-extrabold text-cik-text">
                                {story.title}
                              </p>
                              <p className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-cik-text-2">
                                <span className="inline-flex items-center gap-1">
                                  <BarChart3 className="h-3 w-3 text-cik-cta" aria-hidden="true" />
                                  {story.viewsCount} {isTr ? 'görüntülenme' : 'views'}
                                </span>
                                <span>·</span>
                                <span>
                                  {story.completionsCount} {isTr ? 'tamamlama' : 'completed'}
                                </span>
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                              {story.isPublic === false ? (
                                <span className="rounded-pill bg-cik-butter px-2 py-0.5 text-[10px] font-extrabold text-cik-butter-text">
                                  {isTr ? 'Taslak' : 'Draft'}
                                </span>
                              ) : null}
                              {story.allowEmbed === false ? (
                                <span className="rounded-pill bg-cik-rose px-2 py-0.5 text-[10px] font-extrabold text-cik-rose-text">
                                  {isTr ? 'Embed Kapalı' : 'No Embed'}
                                </span>
                              ) : story.allowedEmbedDomains && story.allowedEmbedDomains.length > 0 ? (
                                <span className="rounded-pill bg-cik-pink px-2 py-0.5 text-[10px] font-extrabold text-cik-cta">
                                  {story.allowedEmbedDomains.length} domain
                                </span>
                              ) : null}
                              <span className="rounded-pill bg-cik-surface px-2 py-0.5 font-mono text-[10px] font-bold text-cik-text-2">
                                {story.cards.length} {isTr ? 'kart' : 'cards'}
                              </span>
                            </div>
                          </div>

                          {story.analytics ? (
                            <div
                              data-testid={`studio-analytics-${story.id}`}
                              className="min-w-0 space-y-2 rounded-xl border border-cik-line bg-cik-surface p-2.5"
                            >
                              <div className="grid grid-cols-3 gap-1.5 text-center">
                                <div className="min-w-0 rounded-lg bg-cik-surface-2 px-1.5 py-1">
                                  <p className="truncate text-[10px] font-bold text-cik-text-3">
                                    {isTr ? 'Tahmin Katılım' : 'Guess Rate'}
                                  </p>
                                  <p className="font-mono text-xs font-black text-cik-cta">
                                    %{story.analytics.guessParticipationRate}
                                  </p>
                                </div>
                                <div className="min-w-0 rounded-lg bg-cik-surface-2 px-1.5 py-1">
                                  <p className="truncate text-[10px] font-bold text-cik-text-3">
                                    {isTr ? 'CTA Tıklama' : 'CTA Click'}
                                  </p>
                                  <p className="font-mono text-xs font-black text-cik-mint-text">
                                    %{story.analytics.ctaClickRate}
                                  </p>
                                </div>
                                <div className="min-w-0 rounded-lg bg-cik-surface-2 px-1.5 py-1">
                                  <p className="truncate text-[10px] font-bold text-cik-text-3">
                                    {isTr ? 'Abone / Tık' : 'Signups / Clicks'}
                                  </p>
                                  <p className="font-mono text-xs font-black text-cik-text">
                                    {story.analytics.newsletterSignups}/{story.analytics.ctaClicks}
                                  </p>
                                </div>
                              </div>

                              {story.analytics.slideDropoff.length > 0 ? (
                                <div className="space-y-1">
                                  <p className="text-[10px] font-extrabold text-cik-text-2">
                                    {isTr ? 'Slayt Bazlı İlgi / Drop-off' : 'Per-Slide Drop-off'}
                                  </p>
                                  <div className="flex items-end gap-1">
                                    {(() => {
                                      const maxViews = Math.max(
                                        1,
                                        ...story.analytics.slideDropoff.map((s) => s.views)
                                      );
                                      return story.analytics.slideDropoff.map((slide) => {
                                        const pct = Math.max(
                                          12,
                                          Math.round((slide.views / maxViews) * 100)
                                        );
                                        return (
                                          <div
                                            key={slide.slideIndex}
                                            title={`#${slide.slideIndex + 1}: ${slide.views} views, ${slide.guesses} guesses`}
                                            className="flex flex-1 flex-col items-center gap-0.5"
                                          >
                                            <div className="flex h-8 w-full items-end rounded bg-cik-surface-2 p-0.5">
                                              <div
                                                className="w-full rounded-sm bg-cik-cta"
                                                style={{ height: `${pct}%` }}
                                              />
                                            </div>
                                            <span className="font-mono text-[9px] font-bold text-cik-text-3">
                                              {slide.slideIndex + 1}
                                            </span>
                                          </div>
                                        );
                                      });
                                    })()}
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleLoadExistingStory(story)}
                              className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-[11px] font-extrabold text-cik-text hover:bg-cik-cta/10"
                            >
                              <span>{isTr ? 'Düzenle' : 'Edit'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(`story-${story.id}`, iframeSnippet)}
                              className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-[11px] font-extrabold text-cik-cta"
                            >
                              {copiedKey === `story-${story.id}` ? (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{isTr ? 'Embed Kopyala' : 'Copy Embed'}</span>
                            </button>
                            <a
                              href={`/embed/${encodeURIComponent(story.id)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-[11px] font-extrabold text-cik-text-2"
                            >
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              disabled={deletingId === story.id}
                              onClick={() => handleDeleteExistingStory(story.id)}
                              className="ml-auto inline-flex items-center gap-1 rounded-pill bg-cik-rose px-2.5 py-1 text-[11px] font-extrabold text-cik-rose-text disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>{isTr ? 'Sil' : 'Delete'}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
