'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bookmark,
  BookMarked,
  CheckCircle2,
  Eye,
  EyeOff,
  Heart,
  HelpCircle,
  Share,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import CategoryMotionArt from '@/components/CategoryMotionArt';
import {
  highlightTargetWordInSentence,
  queueVocabSrsItem,
  speakTextBcp47,
} from '@/components/ClilWordDrawer';
import LanguagePickerBar, {
  LANGUAGE_PREFS_CHANGED_EVENT,
  readStoredLanguagePreferences,
  type LanguagePairSelection,
} from '@/components/LanguagePickerBar';
import IconButton from '@/components/cikartma/IconButton';
import { useModalSurface } from '@/components/cikartma/useModalSurface';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  FEED_EXPERIENCE_COPY,
  getCategoryMeta,
  translations,
  type Language,
} from '@/i18n/translations';
import {
  getLanguageMeta,
  getSmartExamTagsForLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getLangDirProps } from '@/lib/locale';
import { motionTiming } from '@/lib/motion';
import { fetchCardMediaFromApi, trackEvent } from '@/lib/telemetry';
import { SHORT_EXAM_BADGE } from '@/lib/uiChromeCopy';
import type { VocabPartOfSpeech, VocabularyCard } from '@/types/vocabulary';
import { motionVideoUrl, staticPosterUrl } from '@/utils/cardMediaUrl';
import { vibrateTap } from '@/utils/haptics';
import { isFactLiked, toggleLikedFact } from '@/utils/likedFacts';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import { fisherYatesShuffle } from '@/utils/recommendation';
import {
  isVocabMastered,
  isVocabWordSaved,
  loadSavedVocabNotebook,
  toggleSaveVocabularyCard,
  toggleVocabMastered,
} from '@/utils/vocabNotebook';

const VOCAB_QUIZ_SESSION_KEY = 'scrolly_vocab_quiz_state_v1';
const CLIENT_VOCAB_MEDIA_CACHE = new Map<
  string,
  { url: string | null; mediaType: string | null; posterUrl: string | null }
>();

interface SavedVocabQuizProgress {
  solved: boolean;
  xpAwarded: boolean;
  wrongOptions?: string[];
  pickedOptionText?: string | null;
  wasCorrect?: boolean | null;
}

function readVocabQuizProgress(cardId: string): SavedVocabQuizProgress | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(VOCAB_QUIZ_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, SavedVocabQuizProgress>;
    return parsed?.[cardId] ?? null;
  } catch {
    return null;
  }
}

function writeVocabQuizProgress(cardId: string, state: SavedVocabQuizProgress): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(VOCAB_QUIZ_SESSION_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, SavedVocabQuizProgress>) : {};
    parsed[cardId] = state;
    window.sessionStorage.setItem(VOCAB_QUIZ_SESSION_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore sessionStorage errors
  }
}

export interface VocabularySlideProps {
  card: VocabularyCard;
  vocabPool?: VocabularyCard[];
  lang: Language;
  darkMode?: boolean;
  isActive?: boolean;
  priority?: boolean;
  cookieBannerVisible?: boolean;
  onButtonPop: () => void;
  onEarnXp?: (xp: number, source?: string) => void;
  onNextSlide?: () => void;
  onOpenShare?: (card: VocabularyCard) => void;
  onSuccessSound?: () => void;
  onWrongSound?: () => void;
  uiLang?: EnabledLanguageCode | string;
  nativeLang?: EnabledLanguageCode | string;
  targetLang?: EnabledLanguageCode | string;
  onChangePair?: (pair: LanguagePairSelection) => void;
}

const PART_OF_SPEECH_LABELS: Record<VocabPartOfSpeech, { tr: string; en: string }> = {
  isim: { tr: 'İsim', en: 'Noun' },
  sıfat: { tr: 'Sıfat', en: 'Adjective' },
  fiil: { tr: 'Fiil', en: 'Verb' },
  zarf: { tr: 'Zarf', en: 'Adverb' },
  edat: { tr: 'Edat', en: 'Preposition' },
};

interface SlideUiCopy {
  normalBtn: string;
  slowBtn: string;
  revealTranslation: string;
  hideTranslation: string;
  testMeBtn: string;
  testedSolvedBtn: string;
  quizPrompt: string;
  correctBanner: string;
  wrongBanner: string;
  correctNote: string;
  nextWordBtn: string;
  solvedBadge: string;
  pairLabel: string;
  masterBtn: string;
  masteredBtn: string;
  listenExample: string;
  closeLabel: string;
}

const SLIDE_UI_COPY: Record<EnabledLanguageCode, SlideUiCopy> = {
  tr: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Yavaş',
    revealTranslation: 'Anlamı & Çeviriyi Göster',
    hideTranslation: 'Çeviriyi Gizle',
    testMeBtn: 'Test Et (+15 XP)',
    testedSolvedBtn: 'Çözüldü ✓',
    quizPrompt: 'Doğru anlam hangisi?',
    correctBanner: 'Doğru! +15 XP',
    wrongBanner: 'Yanlış — Tekrar Kuyruğuna eklendi',
    correctNote: 'Harika! Tekrar takvimine işlendi.',
    nextWordBtn: 'Sonraki Kelime →',
    solvedBadge: 'Çözüldü ✓',
    pairLabel: 'Dil Çifti & Seviye',
    masterBtn: 'Öğrendim',
    masteredBtn: 'Öğrendim ✓',
    listenExample: 'Cümleyi dinle',
    closeLabel: 'Kapat',
  },
  en: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Slow',
    revealTranslation: 'Reveal Meaning & Translation',
    hideTranslation: 'Hide Translation',
    testMeBtn: 'Test Me (+15 XP)',
    testedSolvedBtn: 'Solved ✓',
    quizPrompt: 'Which meaning matches?',
    correctBanner: 'Correct! +15 XP',
    wrongBanner: 'Incorrect — Added to Review Queue',
    correctNote: 'Spot on! Scheduled in SRS.',
    nextWordBtn: 'Next Word →',
    solvedBadge: 'Solved ✓',
    pairLabel: 'Language Pair & Level',
    masterBtn: 'Master',
    masteredBtn: 'Mastered ✓',
    listenExample: 'Listen example',
    closeLabel: 'Close',
  },
  es: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Lento',
    revealTranslation: 'Ver significado y traducción',
    hideTranslation: 'Ocultar traducción',
    testMeBtn: 'Ponte a prueba (+15 XP)',
    testedSolvedBtn: 'Resuelto ✓',
    quizPrompt: '¿Qué significado corresponde?',
    correctBanner: '¡Correcto! +15 XP',
    wrongBanner: 'Incorrecto — Añadido a la cola de repaso',
    correctNote: '¡Exacto! Programada en SRS.',
    nextWordBtn: 'Siguiente palabra →',
    solvedBadge: 'Resuelto ✓',
    pairLabel: 'Par de idiomas y nivel',
    masterBtn: 'Dominado',
    masteredBtn: 'Dominado ✓',
    listenExample: 'Escuchar frase',
    closeLabel: 'Cerrar',
  },
  de: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Langsam',
    revealTranslation: 'Bedeutung & Übersetzung zeigen',
    hideTranslation: 'Übersetzung ausblenden',
    testMeBtn: 'Testen (+15 XP)',
    testedSolvedBtn: 'Gelöst ✓',
    quizPrompt: 'Welche Bedeutung passt?',
    correctBanner: 'Richtig! +15 XP',
    wrongBanner: 'Falsch — Zur Wiederholungsliste hinzugefügt',
    correctNote: 'Richtig! Im SRS eingeplant.',
    nextWordBtn: 'Nächstes Wort →',
    solvedBadge: 'Gelöst ✓',
    pairLabel: 'Sprachpaar & Niveau',
    masterBtn: 'Gelernt',
    masteredBtn: 'Gelernt ✓',
    listenExample: 'Satz anhören',
    closeLabel: 'Schließen',
  },
  fr: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Lent',
    revealTranslation: 'Voir le sens et la traduction',
    hideTranslation: 'Masquer la traduction',
    testMeBtn: 'Tester (+15 XP)',
    testedSolvedBtn: 'Résolu ✓',
    quizPrompt: 'Quelle définition correspond ?',
    correctBanner: 'Correct ! +15 XP',
    wrongBanner: 'Incorrect — Ajouté à la file de révision',
    correctNote: 'Bravo ! Planifié dans le SRS.',
    nextWordBtn: 'Mot suivant →',
    solvedBadge: 'Résolu ✓',
    pairLabel: 'Paire de langues et niveau',
    masterBtn: 'Maîtrisé',
    masteredBtn: 'Maîtrisé ✓',
    listenExample: 'Écouter la phrase',
    closeLabel: 'Fermer',
  },
  it: {
    normalBtn: '1.0x Normale',
    slowBtn: '0.7x Lento',
    revealTranslation: 'Mostra significato e traduzione',
    hideTranslation: 'Nascondi traduzione',
    testMeBtn: 'Mettiti alla prova (+15 XP)',
    testedSolvedBtn: 'Risolto ✓',
    quizPrompt: 'Qual è il significato giusto?',
    correctBanner: 'Corretto! +15 XP',
    wrongBanner: 'Sbagliato — Aggiunta alla coda di ripasso',
    correctNote: 'Perfetto! Programmata in SRS.',
    nextWordBtn: 'Prossima parola →',
    solvedBadge: 'Risolto ✓',
    pairLabel: 'Coppia lingue e livello',
    masterBtn: 'Imparata',
    masteredBtn: 'Imparata ✓',
    listenExample: 'Ascolta frase',
    closeLabel: 'Chiudi',
  },
  pt: {
    normalBtn: '1.0x Normal',
    slowBtn: '0.7x Lento',
    revealTranslation: 'Mostrar significado e tradução',
    hideTranslation: 'Ocultar tradução',
    testMeBtn: 'Testar (+15 XP)',
    testedSolvedBtn: 'Resolvido ✓',
    quizPrompt: 'Qual significado está correto?',
    correctBanner: 'Correto! +15 XP',
    wrongBanner: 'Incorreto — Adicionada à fila de revisão',
    correctNote: 'Perfeito! Agendado no SRS.',
    nextWordBtn: 'Próxima palavra →',
    solvedBadge: 'Resolvido ✓',
    pairLabel: 'Par de idiomas e nível',
    masterBtn: 'Aprendi',
    masteredBtn: 'Aprendi ✓',
    listenExample: 'Ouvir frase',
    closeLabel: 'Fechar',
  },
  ja: {
    normalBtn: '1.0x 標準',
    slowBtn: '0.7x ゆっくり',
    revealTranslation: '意味と訳を表示',
    hideTranslation: '訳を隠す',
    testMeBtn: 'テストする (+15 XP)',
    testedSolvedBtn: '解答済み ✓',
    quizPrompt: '正しい意味はどれ？',
    correctBanner: '正解！+15 XP',
    wrongBanner: '不正解 — 復習キューに追加されました',
    correctNote: '正解！SRSに記録しました。',
    nextWordBtn: '次の単語 →',
    solvedBadge: '解答済み ✓',
    pairLabel: '言語ペアとレベル',
    masterBtn: '習得',
    masteredBtn: '習得済み ✓',
    listenExample: '例文を聴く',
    closeLabel: '閉じる',
  },
  ko: {
    normalBtn: '1.0x 보통',
    slowBtn: '0.7x 느리게',
    revealTranslation: '뜻과 번역 보기',
    hideTranslation: '번역 숨기기',
    testMeBtn: '테스트 (+15 XP)',
    testedSolvedBtn: '풀이 완료 ✓',
    quizPrompt: '알맞은 뜻은 무엇인가요?',
    correctBanner: '정답! +15 XP',
    wrongBanner: '오답 — 복습 대기열에 추가됨',
    correctNote: '정답! SRS 일정에 등록됨.',
    nextWordBtn: '다음 단어 →',
    solvedBadge: '풀이 완료 ✓',
    pairLabel: '언어 쌍 및 레벨',
    masterBtn: '완료',
    masteredBtn: '학습 완료 ✓',
    listenExample: '예문 듣기',
    closeLabel: '닫기',
  },
  ar: {
    normalBtn: '1.0x عادي',
    slowBtn: '0.7x بطيء',
    revealTranslation: 'إظهار المعنى والترجمة',
    hideTranslation: 'إخفاء الترجمة',
    testMeBtn: 'اختبر نفسك (+15 XP)',
    testedSolvedBtn: 'تم الحل ✓',
    quizPrompt: 'ما المعنى الصحيح؟',
    correctBanner: 'صحيح! +15 XP',
    wrongBanner: 'خطأ — أُضيفت إلى قائمة المراجعة',
    correctNote: 'أحسنت! تمت الجدولة في SRS.',
    nextWordBtn: 'الكلمة التالية ←',
    solvedBadge: 'تم الحل ✓',
    pairLabel: 'زوج اللغات والمستوى',
    masterBtn: 'أتقنتها',
    masteredBtn: 'تم الإتقان ✓',
    listenExample: 'استمع للجملة',
    closeLabel: 'إغلاق',
  },
  ru: {
    normalBtn: '1.0x Обычн.',
    slowBtn: '0.7x Медл.',
    revealTranslation: 'Показать значение и перевод',
    hideTranslation: 'Скрыть перевод',
    testMeBtn: 'Проверить (+15 XP)',
    testedSolvedBtn: 'Решено ✓',
    quizPrompt: 'Какое значение верное?',
    correctBanner: 'Верно! +15 XP',
    wrongBanner: 'Неверно — добавлено в очередь повторения',
    correctNote: 'Верно! Запланировано в SRS.',
    nextWordBtn: 'Следующее слово →',
    solvedBadge: 'Решено ✓',
    pairLabel: 'Языковая пара и уровень',
    masterBtn: 'Выучил',
    masteredBtn: 'Выучено ✓',
    listenExample: 'Слушать пример',
    closeLabel: 'Закрыть',
  },
  zh: {
    normalBtn: '1.0x 常速',
    slowBtn: '0.7x 慢速',
    revealTranslation: '显示释义与翻译',
    hideTranslation: '隐藏翻译',
    testMeBtn: '测一测 (+15 XP)',
    testedSolvedBtn: '已解答 ✓',
    quizPrompt: '哪个释义最匹配？',
    correctBanner: '答对了！+15 XP',
    wrongBanner: '答错了 — 已加入复习队列',
    correctNote: '答对了！已加入 SRS 复习计划。',
    nextWordBtn: '下一个词 →',
    solvedBadge: '已解答 ✓',
    pairLabel: '语言对与等级',
    masterBtn: '已掌握',
    masteredBtn: '已掌握 ✓',
    listenExample: '听例句',
    closeLabel: '关闭',
  },
};

function buildVocabQuizChoices(
  card: VocabularyCard,
  pool: VocabularyCard[],
  uiLang: EnabledLanguageCode,
  targetLang: EnabledLanguageCode
): {
  options: string[];
  correctIdx: number;
} {
  const cardNative = normalizeEnabledLanguage(card.nativeLang) ?? 'tr';
  const shouldUseEnglishDefs =
    uiLang === 'en' && targetLang === 'en' && cardNative !== 'en' && Boolean(card.definitionEn);

  if (shouldUseEnglishDefs) {
    const targetDef = card.definitionEn.trim();
    const samePos = pool.filter(
      (other) =>
        other.id !== card.id &&
        other.partOfSpeech === card.partOfSpeech &&
        other.definitionEn.trim().toLowerCase() !== targetDef.toLowerCase()
    );
    const diffPos = pool.filter(
      (other) =>
        other.id !== card.id &&
        other.partOfSpeech !== card.partOfSpeech &&
        other.definitionEn.trim().toLowerCase() !== targetDef.toLowerCase()
    );
    const distractors: string[] = [];
    const seen = new Set<string>([targetDef.toLowerCase()]);
    for (const candidate of fisherYatesShuffle([...samePos, ...diffPos], `${card.id}-distractors`)) {
      const def = candidate.definitionEn.trim();
      if (!def || seen.has(def.toLowerCase())) continue;
      seen.add(def.toLowerCase());
      distractors.push(def);
      if (distractors.length >= 2) break;
    }
    const enFallbacks = [
      'Happening rarely and only under unusual conditions.',
      'Relating purely to surface appearance without structure.',
    ];
    while (distractors.length < 2) {
      distractors.push(enFallbacks[distractors.length]);
    }
    const shuffled = fisherYatesShuffle(
      [
        { text: targetDef, isCorrect: true },
        { text: distractors[0], isCorrect: false },
        { text: distractors[1], isCorrect: false },
      ],
      `${card.id}-en-vocab`
    );
    return {
      options: shuffled.map((item) => item.text),
      correctIdx: Math.max(
        0,
        shuffled.findIndex((item) => item.isCorrect)
      ),
    };
  }

  const wordLower = card.word.trim().toLowerCase();
  const fallbackDistractors = ['alternatif anlam', 'ilgisiz kavram', 'zıt anlam', 'nadir kullanım'];
  const rawOptions = card.quizOptions
    .map((opt) => opt?.trim() || '')
    .filter(Boolean)
    .slice(0, 4);
  while (rawOptions.length < 3) {
    const filler =
      fallbackDistractors.find((item) => !rawOptions.some((o) => o.toLowerCase() === item)) ||
      `seçenek ${rawOptions.length + 1}`;
    rawOptions.push(filler);
  }

  const safeCorrectIdx = Math.min(
    Math.max(0, card.correctIndex),
    Math.max(0, rawOptions.length - 1)
  );
  const correctRaw = rawOptions[safeCorrectIdx];
  const resolvedCorrect =
    correctRaw && correctRaw.toLowerCase() !== wordLower ? correctRaw : card.meaningTr.trim();

  const seen = new Set<string>([resolvedCorrect.toLowerCase()]);
  const sanitized = rawOptions.map((opt, idx) => {
    if (idx === safeCorrectIdx) return resolvedCorrect;
    const low = opt.toLowerCase();
    if (opt && low !== wordLower && !seen.has(low)) {
      seen.add(low);
      return opt;
    }
    const candidate =
      fallbackDistractors.find((item) => !seen.has(item.toLowerCase())) || 'farklı anlam';
    seen.add(candidate.toLowerCase());
    return candidate;
  });

  return {
    options: sanitized,
    correctIdx: safeCorrectIdx,
  };
}

function toast(text: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('scrolly-toast', { detail: { text } }));
}

export default function VocabularySlide({
  card,
  vocabPool,
  lang,
  isActive = true,
  priority = false,
  cookieBannerVisible = false,
  onButtonPop,
  onEarnXp,
  onNextSlide,
  onOpenShare,
  onSuccessSound,
  onWrongSound,
  uiLang: propUiLang,
  nativeLang: propNativeLang,
  targetLang: propTargetLang,
  onChangePair,
}: VocabularySlideProps) {
  const reduced = useReducedMotion() === true;
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [storedPrefs, setStoredPrefs] = useState<LanguagePairSelection>(() =>
    readStoredLanguagePreferences(propUiLang ?? lang)
  );

  useEffect(() => {
    const onPrefsChanged = (event: Event) => {
      const detail = (event as CustomEvent<LanguagePairSelection>).detail;
      if (detail) setStoredPrefs(detail);
    };
    window.addEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onPrefsChanged as EventListener);
    return () =>
      window.removeEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onPrefsChanged as EventListener);
  }, []);

  const effectiveUiLang =
    normalizeEnabledLanguage(propUiLang) ?? storedPrefs.uiLang ?? lang;
  const cardTargetLang: EnabledLanguageCode =
    normalizeEnabledLanguage(card.targetLang) ?? 'en';
  const cardNativeLang: EnabledLanguageCode =
    normalizeEnabledLanguage(card.nativeLang) ?? 'tr';
  const filterTargetLang: EnabledLanguageCode =
    normalizeEnabledLanguage(propTargetLang) ?? storedPrefs.targetLang ?? cardTargetLang;
  const filterNativeLang: EnabledLanguageCode =
    normalizeEnabledLanguage(propNativeLang) ?? storedPrefs.nativeLang ?? effectiveUiLang;

  const copy = FEED_EXPERIENCE_COPY[lang];
  const slideCopy = SLIDE_UI_COPY[effectiveUiLang] ?? SLIDE_UI_COPY.en;
  const t = translations[lang];

  const targetMeta = useMemo(
    () => getLanguageMeta(cardTargetLang),
    [cardTargetLang]
  );
  const targetLangProps = useMemo(
    () => getLangDirProps(card.targetLang, cardTargetLang),
    [card.targetLang, cardTargetLang]
  );
  const nativeLangProps = useMemo(
    () => getLangDirProps(card.nativeLang, cardNativeLang),
    [card.nativeLang, cardNativeLang]
  );
  const englishLangProps = useMemo(() => getLangDirProps('en'), []);

  const quizTitleId = useId();
  const pairTitleId = useId();
  const [mounted, setMounted] = useState(false);
  const [saved, setSaved] = useState(false);
  const [liked, setLiked] = useState(false);
  const [mastered, setMastered] = useState(false);
  const [isVisibleInViewport, setIsVisibleInViewport] = useState(isActive);
  const [showTranslation, setShowTranslation] = useState(false);
  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const [isPairSwitcherOpen, setIsPairSwitcherOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const quizSurface = useModalSurface(mounted && isQuizOpen, () => setIsQuizOpen(false));
  const pairSurface = useModalSurface(mounted && isPairSwitcherOpen, () => setIsPairSwitcherOpen(false));
  const [wrongOptions, setWrongOptions] = useState<string[]>([]);
  const [pickedOptionText, setPickedOptionText] = useState<string | null>(null);
  const [wasCorrect, setWasCorrect] = useState<boolean | null>(null);
  const [solved, setSolved] = useState(false);
  const [xpAwarded, setXpAwarded] = useState(false);
  const [playingTarget, setPlayingTarget] = useState<'word' | 'slow' | 'example' | null>(null);

  // Media state + lazy media fetch when card has no media URL yet
  const cachedMedia = CLIENT_VOCAB_MEDIA_CACHE.get(card.id);
  const [fetchedMedia, setFetchedMedia] = useState<{
    url: string | null;
    mediaType: string | null;
    posterUrl: string | null;
  } | null>(() => cachedMedia ?? null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const poolForQuiz = useMemo(() => {
    const source = vocabPool && vocabPool.length > 0 ? vocabPool : getVocabularyFacts();
    const matched = source.filter(
      (item) => (normalizeEnabledLanguage(item.targetLang) ?? 'en') === cardTargetLang
    );
    return matched.length > 0 ? matched : source;
  }, [vocabPool, cardTargetLang]);

  useEffect(() => {
    setSaved(isVocabWordSaved(card.word));
    setLiked(isFactLiked(card.id));
    setMastered(isVocabMastered(card.id) || isVocabMastered(card.word));
    const persisted = readVocabQuizProgress(card.id);
    const restoredWrong = Array.isArray(persisted?.wrongOptions) ? persisted.wrongOptions : [];
    const restoredPicked =
      typeof persisted?.pickedOptionText === 'string' && persisted.pickedOptionText.length > 0
        ? persisted.pickedOptionText
        : restoredWrong.length > 0
          ? restoredWrong[restoredWrong.length - 1]
          : null;
    const restoredWasCorrect =
      typeof persisted?.wasCorrect === 'boolean'
        ? persisted.wasCorrect
        : persisted?.solved
          ? true
          : restoredPicked
            ? false
            : null;
    setSolved(Boolean(persisted?.solved));
    setXpAwarded(Boolean(persisted?.xpAwarded));
    setWrongOptions(restoredWrong);
    setPickedOptionText(restoredPicked);
    setWasCorrect(restoredWasCorrect);
    setPlayingTarget(null);
    setIsQuizOpen(false);
    setIsPairSwitcherOpen(false);
    setShowTranslation(Boolean(persisted?.solved || restoredPicked));
    setVideoFailed(false);
    setImgFailed(false);
    setFetchedMedia(CLIENT_VOCAB_MEDIA_CACHE.get(card.id) ?? null);
  }, [card.id, card.word]);

  useEffect(() => {
    if (card.mediaMp4Url || card.gifUrl || CLIENT_VOCAB_MEDIA_CACHE.has(card.id)) return;
    if (!isActive) return;
    let cancelled = false;
    const query = card.gifQuery?.trim() || `${card.word} concept`;
    void fetchCardMediaFromApi(query, card.id, true).then((media) => {
      if (cancelled) return;
      const entry = {
        url: media?.url ?? null,
        mediaType: media?.mediaType ?? null,
        posterUrl: media?.posterUrl ?? null,
      };
      CLIENT_VOCAB_MEDIA_CACHE.set(card.id, entry);
      setFetchedMedia(entry);
    });
    return () => {
      cancelled = true;
    };
  }, [card.id, card.gifQuery, card.gifUrl, card.mediaMp4Url, card.word, isActive]);

  // Pause video and abort active speech when scrolled offscreen or inactive
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisibleInViewport(isActive);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisibleInViewport(Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.35));
      },
      { threshold: [0, 0.35, 0.65] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isActive]);

  const shouldPlayVideo = isActive && isVisibleInViewport;

  useEffect(() => {
    const node = videoRef.current;
    if (!node) return;
    if (shouldPlayVideo) {
      void node.play().catch(() => undefined);
    } else {
      node.pause();
    }
  }, [shouldPlayVideo, videoFailed]);

  useEffect(() => {
    if (!isActive) {
      setIsQuizOpen(false);
      setIsPairSwitcherOpen(false);
      setPlayingTarget(null);
    }
  }, [isActive]);

  useEffect(() => {
    const onCloseOverlays = () => {
      setIsQuizOpen(false);
      setIsPairSwitcherOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsQuizOpen(false);
        setIsPairSwitcherOpen(false);
      }
    };
    window.addEventListener('scrolly-close-card-overlays', onCloseOverlays);
    window.addEventListener('scrolly-collapse-active-drawer', onCloseOverlays);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scrolly-close-card-overlays', onCloseOverlays);
      window.removeEventListener('scrolly-collapse-active-drawer', onCloseOverlays);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      setSaved(isVocabWordSaved(card.word));
      setMastered(isVocabMastered(card.id) || isVocabMastered(card.word));
    };
    const syncLiked = () => setLiked(isFactLiked(card.id));
    window.addEventListener('scrolly-vocab-updated', sync);
    window.addEventListener('scrolly-liked-facts-updated', syncLiked);
    return () => {
      window.removeEventListener('scrolly-vocab-updated', sync);
      window.removeEventListener('scrolly-liked-facts-updated', syncLiked);
    };
  }, [card.word, card.id]);

  const quiz = useMemo(
    () => buildVocabQuizChoices(card, poolForQuiz, effectiveUiLang, cardTargetLang),
    [card, poolForQuiz, effectiveUiLang, cardTargetLang]
  );

  const posLabel = PART_OF_SPEECH_LABELS[card.partOfSpeech]?.[lang] || card.partOfSpeech;
  const cefrLabel = (card.cefrLevel || 'B2').trim().toUpperCase();
  const examTag = useMemo(
    () =>
      card.examTags?.[0] ||
      SHORT_EXAM_BADGE[cardTargetLang] ||
      getSmartExamTagsForLang(cardTargetLang)[0] ||
      'Vocab',
    [card.examTags, cardTargetLang]
  );
  const synonyms = useMemo(
    () => (card.synonyms || []).map((item) => item.trim()).filter(Boolean).slice(0, 2),
    [card.synonyms]
  );
  const phonetic = formatPhoneticForDisplay(card.phonetic);
  const etymologyAccentColor = useMemo(
    () => getCategoryMeta('etymology').accentColor,
    []
  );

  const primaryUrl = card.gifUrl || fetchedMedia?.url || null;
  const effectiveMediaType = card.mediaType || fetchedMedia?.mediaType || null;
  const mp4Url = useMemo(() => {
    if (videoFailed) return null;
    if (card.mediaMp4Url?.startsWith('https://')) return card.mediaMp4Url;
    if (primaryUrl && /\.(?:mp4|webm)(?:$|[?#])/i.test(primaryUrl)) return primaryUrl;
    return motionVideoUrl(primaryUrl, effectiveMediaType);
  }, [card.mediaMp4Url, effectiveMediaType, primaryUrl, videoFailed]);

  const posterUrl = useMemo(
    () =>
      card.mediaPosterUrl ||
      card.posterUrl ||
      fetchedMedia?.posterUrl ||
      staticPosterUrl(primaryUrl, card.posterUrl) ||
      undefined,
    [card.mediaPosterUrl, card.posterUrl, fetchedMedia?.posterUrl, primaryUrl]
  );

  const imgUrl = useMemo(() => {
    if (imgFailed) return null;
    if (primaryUrl && !/\.(?:mp4|webm)(?:$|[?#])/i.test(primaryUrl)) return primaryUrl;
    return posterUrl || null;
  }, [imgFailed, posterUrl, primaryUrl]);

  const handleSpeak = (
    target: 'word' | 'slow' | 'example',
    text: string,
    rate = 1
  ) => {
    vibrateTap(12);
    onButtonPop();
    const bcp47 = targetMeta?.bcp47 ?? 'en-US';
    let notifiedUnavailable = false;
    const notifyUnavailableOnce = () => {
      if (notifiedUnavailable) return;
      notifiedUnavailable = true;
      toast(copy.noAudioNotice);
    };
    const ok = speakTextBcp47(text, bcp47, rate, {
      onStart: () => {
        setPlayingTarget(target);
      },
      onEnd: () => {
        setPlayingTarget((curr) => (curr === target ? null : curr));
      },
      onError: () => {
        setPlayingTarget(null);
        notifyUnavailableOnce();
      },
    });
    if (!ok) {
      setPlayingTarget(null);
      notifyUnavailableOnce();
    }
  };

  const handleToggleLike = useCallback(() => {
    vibrateTap(18);
    onButtonPop();
    const nextLiked = toggleLikedFact(card.id);
    setLiked(nextLiked);
    void trackEvent(card.id, 'vocabulary', nextLiked ? 'like' : 'unlike', {
      item_type: 'vocabulary',
      word: card.word,
    });
    toast(
      nextLiked
        ? lang === 'tr'
          ? 'Kelime beğenildi'
          : 'Word liked'
        : lang === 'tr'
          ? 'Beğeni kaldırıldı'
          : 'Like removed'
    );
  }, [card.id, card.word, lang, onButtonPop]);

  const handleMobileSave = () => {
    vibrateTap(18);
    onButtonPop();
    const res = toggleSaveVocabularyCard(card);
    setSaved(res.saved);
    if (res.saved) {
      queueVocabSrsItem(card.id, 3);
    }
    void trackEvent(card.id, 'vocabulary', res.saved ? 'save' : 'unsave', {
      item_type: 'vocabulary',
      word: card.word,
      srs_queued: res.saved,
    });
    void loadSavedVocabNotebook();
    toast(
      res.saved
        ? lang === 'tr'
          ? 'Kelime defterine & SRS kuyruğuna eklendi'
          : 'Saved & queued for SRS review'
        : lang === 'tr'
          ? 'Kelime defterinden çıkarıldı'
          : 'Removed from Word Notebook'
    );
  };

  const handleShare = useCallback(async () => {
    vibrateTap(12);
    onButtonPop();
    void trackEvent(card.id, 'vocabulary', 'share', {
      item_type: 'vocabulary',
      word: card.word,
    });
    if (onOpenShare) {
      onOpenShare(card);
      return;
    }
    const text =
      effectiveUiLang === 'en' && cardTargetLang === 'en'
        ? `${card.word} ${phonetic} — ${card.definitionEn}`
        : `${card.word} ${phonetic} — ${card.meaningTr}`;
    const shareUrlObj = new URL(window.location.href);
    shareUrlObj.searchParams.set('category', 'vocabulary');
    shareUrlObj.searchParams.set('vocab', card.id);
    const url = shareUrlObj.toString();
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: card.word, text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast(t.copiedLink);
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        toast(t.copiedLink);
      } catch {
        // Ignore dismissed share sheet
      }
    }
  }, [card, cardTargetLang, effectiveUiLang, onButtonPop, onOpenShare, phonetic, t.copiedLink]);

  useEffect(() => {
    const onCardAction = (event: Event) => {
      const detail = (event as CustomEvent<{ vocabId?: string; action?: string }>).detail;
      if (!detail || detail.vocabId !== card.id) return;
      if (detail.action === 'detail' || detail.action === 'flip') {
        setIsQuizOpen((prev) => !prev);
      } else if (detail.action === 'like') {
        handleToggleLike();
      } else if (detail.action === 'share') {
        void handleShare();
      }
    };
    window.addEventListener('scrolly-card-action', onCardAction as EventListener);
    return () => window.removeEventListener('scrolly-card-action', onCardAction as EventListener);
  }, [card.id, handleToggleLike, handleShare]);

  const handleNotebook = () => {
    vibrateTap(12);
    onButtonPop();
    if (!isVocabWordSaved(card.word)) {
      const res = toggleSaveVocabularyCard(card);
      setSaved(res.saved);
      if (res.saved) queueVocabSrsItem(card.id, 3);
      void trackEvent(card.id, 'vocabulary', res.saved ? 'save' : 'unsave', {
        item_type: 'vocabulary',
        word: card.word,
      });
    }
    window.dispatchEvent(
      new CustomEvent('scrolly-open-tab', { detail: { tab: 'diploma', section: 'vocab' } })
    );
    toast(copy.vocabNotebookTitle);
  };

  const isQuizAnswered = solved || pickedOptionText !== null;

  const shortMeaning =
    effectiveUiLang === 'en' && cardTargetLang === 'en' && cardNativeLang !== 'en'
      ? card.definitionEn || card.meaningTr
      : card.meaningTr || card.definitionEn;

  const handleQuizPick = (idx: number) => {
    if (isQuizAnswered) return;
    const isCorrect = idx === quiz.correctIdx;
    const pickedText = quiz.options[idx] ?? '';
    const willAwardXp = isCorrect && !xpAwarded;
    setPickedOptionText(pickedText);
    setWasCorrect(isCorrect);
    setShowTranslation(true);
    void trackEvent(card.id, 'vocabulary', 'quiz_answer', {
      correct: isCorrect,
      category: 'vocabulary',
      surface: 'vocabulary_slide',
      award_xp: willAwardXp,
      word: card.word,
    });
    if (isCorrect) {
      setSolved(true);
      vibrateTap(30);
      onSuccessSound?.();
      queueVocabSrsItem(card.id, 4);
      const nextXpAwarded = xpAwarded || true;
      if (!xpAwarded) {
        setXpAwarded(true);
        onEarnXp?.(15, 'vocabulary_quiz');
      }
      writeVocabQuizProgress(card.id, {
        solved: true,
        xpAwarded: nextXpAwarded,
        wrongOptions,
        pickedOptionText: pickedText,
        wasCorrect: true,
      });
    } else {
      const nextWrong =
        pickedText && !wrongOptions.includes(pickedText)
          ? [...wrongOptions, pickedText]
          : wrongOptions;
      setWrongOptions(nextWrong);
      queueVocabSrsItem(card.id, 1);
      writeVocabQuizProgress(card.id, {
        solved: false,
        xpAwarded,
        wrongOptions: nextWrong,
        pickedOptionText: pickedText,
        wasCorrect: false,
      });
      vibrateTap(14);
      onWrongSound?.();
    }
  };

  const bottomPad = cookieBannerVisible
    ? 'pb-[calc(5rem+env(safe-area-inset-bottom)+64px)] md:pb-6'
    : 'pb-[calc(5rem+env(safe-area-inset-bottom)+8px)] md:pb-6';

  const nuanceText = card.nuanceNative?.trim() || '';

  return (
    <div
      ref={rootRef}
      data-testid="vocabulary-slide"
      data-vocab-id={card.id}
      data-active={isActive ? 'true' : 'false'}
      className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
    >
      {/* Layer 1: Fullscreen 9:16 Immersive Media + CategoryMotionArt dark gradient fallback */}
      <div
        data-testid="vocab-media-stage"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-black"
      >
        <CategoryMotionArt
          category="etymology"
          accentColor={etymologyAccentColor}
          iconName="Compass"
          emoji="📜"
          variant="hero"
          isActive={shouldPlayVideo}
          lang={effectiveUiLang}
          topicText={card.word}
          tag={examTag}
        />

        {mp4Url ? (
          <video
            ref={videoRef}
            src={mp4Url}
            poster={posterUrl}
            autoPlay={shouldPlayVideo}
            muted
            loop
            playsInline
            onError={() => setVideoFailed(true)}
            className="absolute inset-0 z-[1] h-full w-full object-cover"
          />
        ) : imgUrl ? (
          <img
            src={imgUrl}
            alt={card.word}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 z-[1] h-full w-full object-cover"
          />
        ) : null}
      </div>

      {/* Layer 2: WCAG-compliant multi-stop cinematic scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[2] bg-black/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-[30%] bg-gradient-to-b from-black/85 via-black/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-[60%] bg-gradient-to-t from-black/95 via-black/75 to-transparent"
      />

      {/* Layer 3: Foreground Reels Layout */}
      <div
        className={`relative z-content mx-auto flex h-full w-full max-w-md flex-col justify-between px-4 pt-[calc(max(env(safe-area-inset-top),12px)+92px)] lg:pt-5 ${bottomPad}`}
      >
        {/* Compact Glassmorphism Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="vocab-pair-pill"
              onClick={(event) => {
                event.stopPropagation();
                onButtonPop();
                setIsPairSwitcherOpen((prev) => !prev);
                window.dispatchEvent(
                  new CustomEvent('scrolly-open-language-picker', {
                    detail: {
                      nativeLang: filterNativeLang,
                      targetLang: filterTargetLang,
                    },
                  })
                );
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-pill border border-zinc-100/25 bg-black/55 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-white backdrop-blur-md transition hover:bg-black/75"
            >
              <span>{cardNativeLang.toUpperCase()}</span>
              <span aria-hidden="true" className="text-cik-berry">
                →
              </span>
              <span>{cardTargetLang.toUpperCase()}</span>
            </button>

            <span
              data-testid="vocab-badge"
              className="inline-flex min-h-8 items-center rounded-pill border border-zinc-100/20 bg-black/55 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur-md"
            >
              {cefrLabel}
            </span>

            <span className="inline-flex min-h-8 items-center gap-1 rounded-pill bg-cik-cta/90 px-2.5 py-1 text-[11px] font-extrabold text-cik-on-cta shadow-e1 backdrop-blur-md">
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[110px]">{examTag}</span>
            </span>

            {isQuizAnswered ? (
              <span
                data-testid="vocab-solved-badge"
                className="inline-flex min-h-8 items-center gap-1 rounded-pill bg-cik-mint px-2.5 py-1 text-[11px] font-extrabold text-cik-mint-text shadow-e1 backdrop-blur-md"
              >
                {slideCopy.solvedBadge}
              </span>
            ) : null}
          </div>
        </div>

        {/* Center Hero Typography & Voice Controls */}
        <div className="my-auto flex min-h-0 flex-col items-center py-2 text-center">
          <div className="mb-1 flex flex-wrap items-center justify-center gap-1.5">
            <span className="rounded-pill border border-zinc-100/20 bg-black/50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-zinc-200 backdrop-blur-md">
              {posLabel}
            </span>
            {synonyms.map((syn) => (
              <span
                key={syn}
                {...targetLangProps}
                className="rounded-pill border border-zinc-100/15 bg-black/45 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-200 backdrop-blur-md"
              >
                ≈ {syn}
              </span>
            ))}
          </div>

          <h2
            data-testid="vocab-word"
            {...targetLangProps}
            className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)] sm:text-5xl"
          >
            {card.word}
          </h2>

          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-sm text-zinc-200">
            {phonetic ? (
              <span
                data-testid="vocab-phonetic"
                data-phonetic="true"
                aria-label={phonetic}
                className="rounded-pill bg-black/45 px-2.5 py-0.5 font-mono text-xs text-zinc-100 backdrop-blur-sm"
              >
                {phonetic}
              </span>
            ) : null}
            {card.romanization ? (
              <span className="rounded-pill bg-black/45 px-2.5 py-0.5 text-xs font-semibold text-cik-butter backdrop-blur-sm">
                {card.romanization}
              </span>
            ) : null}
          </div>

          {/* 1.0x Normal & 0.7x Slow */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              aria-busy={playingTarget === 'word'}
              data-testid="vocab-listen-word-btn"
              onClick={(event) => {
                event.stopPropagation();
                handleSpeak('word', card.word, 1.0);
              }}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill px-4 py-1.5 text-xs font-extrabold transition ${
                playingTarget === 'word'
                  ? 'animate-pulse bg-cik-cta text-cik-on-cta ring-2 ring-cik-focus'
                  : 'bg-cik-cta text-cik-on-cta shadow-e1 hover:brightness-105'
              }`}
            >
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{slideCopy.normalBtn}</span>
            </button>

            <button
              type="button"
              aria-busy={playingTarget === 'slow'}
              data-testid="vocab-listen-slow-btn"
              onClick={(event) => {
                event.stopPropagation();
                handleSpeak('slow', card.word, 0.7);
              }}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill border px-4 py-1.5 text-xs font-extrabold backdrop-blur-md transition ${
                playingTarget === 'slow'
                  ? 'animate-pulse border-cik-berry bg-black/75 text-white ring-2 ring-cik-focus'
                  : 'border-zinc-100/25 bg-black/55 text-white hover:bg-black/75'
              }`}
            >
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{slideCopy.slowBtn}</span>
            </button>
          </div>
        </div>

        {/* Bottom Cinema Subtitle Block + Right Mobile Action Rail */}
        <div className="flex items-end gap-2.5">
          <div className="min-w-0 flex-1 space-y-2">
            {/* Cinema Subtitle Block */}
            <div className="rounded-cik-lg border border-zinc-100/15 bg-black/65 p-3.5 backdrop-blur-md">
              <div className="flex items-start justify-between gap-2">
                <p
                  data-testid="vocab-context-sentence"
                  {...targetLangProps}
                  className="text-sm font-semibold leading-snug text-white sm:text-base"
                >
                  {highlightTargetWordInSentence(card.exampleEn, card.word)}
                </p>
                <button
                  type="button"
                  aria-label={slideCopy.listenExample}
                  aria-busy={playingTarget === 'example'}
                  data-testid="vocab-listen-example-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleSpeak('example', card.exampleEn, 0.92);
                  }}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ${
                    playingTarget === 'example'
                      ? 'animate-pulse border-cik-berry bg-cik-cta text-cik-on-cta'
                      : 'border-zinc-100/20 bg-black/50 text-white hover:bg-black/80'
                  }`}
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* 1-tap Reveal Native Translation */}
              <button
                type="button"
                data-testid="vocab-reveal-translation-btn"
                aria-expanded={showTranslation}
                onClick={(event) => {
                  event.stopPropagation();
                  vibrateTap(10);
                  onButtonPop();
                  setShowTranslation((prev) => !prev);
                }}
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-cik-sm border border-zinc-100/15 bg-black/45 px-2.5 py-1.5 text-left text-xs font-bold text-zinc-200 transition hover:bg-black/70"
              >
                <span className="truncate">
                  {showTranslation ? slideCopy.hideTranslation : slideCopy.revealTranslation}
                </span>
                {showTranslation ? (
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-zinc-300" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5 shrink-0 text-cik-butter" aria-hidden="true" />
                )}
              </button>

              {showTranslation ? (
                <div
                  data-testid="vocab-native-translation"
                  className="mt-2 space-y-0.5 border-t border-zinc-100/15 pt-2 text-xs"
                >
                  <p {...nativeLangProps} className="text-sm font-extrabold text-cik-butter">{shortMeaning}</p>
                  {card.exampleTr ? <p {...nativeLangProps} className="text-zinc-200">{card.exampleTr}</p> : null}
                  {card.definitionEn && card.definitionEn !== shortMeaning ? (
                    <p {...englishLangProps} className="text-zinc-300">{card.definitionEn}</p>
                  ) : null}
                  {nuanceText ? (
                    <p
                      {...nativeLangProps}
                      className="pt-1 line-clamp-2 text-[11px] font-medium leading-snug text-zinc-300"
                    >
                      {nuanceText}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Bottom Action Buttons: Micro-Quiz Trigger + Mastery */}
            <div
              className={`flex items-center gap-2 transition-opacity ${
                isQuizOpen || isPairSwitcherOpen ? 'pointer-events-none opacity-0' : ''
              }`}
            >
              <button
                type="button"
                data-testid="vocab-open-quiz-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  vibrateTap(12);
                  onButtonPop();
                  setIsQuizOpen(true);
                }}
                className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-pill px-4 py-2 text-xs font-extrabold shadow-e1 transition ${
                  isQuizAnswered
                    ? 'bg-cik-mint text-cik-mint-text'
                    : 'bg-cik-cta text-cik-on-cta hover:brightness-105'
                }`}
              >
                <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isQuizAnswered ? slideCopy.solvedBadge : slideCopy.testMeBtn}</span>
              </button>

              <button
                type="button"
                aria-pressed={mastered}
                data-testid="vocab-mastery-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  vibrateTap(14);
                  onButtonPop();
                  const next = toggleVocabMastered(card.id);
                  setMastered(next);
                  toast(
                    next
                      ? lang === 'tr'
                        ? `"${card.word}" öğrenildi olarak işaretlendi ✓`
                        : `"${card.word}" marked as mastered ✓`
                      : lang === 'tr'
                        ? 'Öğrenildi işareti kaldırıldı'
                        : 'Mastered mark removed'
                  );
                }}
                className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-pill border px-3.5 py-2 text-xs font-extrabold backdrop-blur-md transition ${
                  mastered
                    ? 'border-cik-mint bg-cik-mint text-cik-mint-text'
                    : 'border-zinc-100/25 bg-black/60 text-white hover:bg-black/80'
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{mastered ? slideCopy.masteredBtn : slideCopy.masterBtn}</span>
              </button>
            </div>
          </div>

          {/* Mobile Right Rail */}
          <div
            className={`flex shrink-0 flex-col gap-2 transition-opacity lg:hidden ${
              isQuizOpen || isPairSwitcherOpen ? 'pointer-events-none opacity-0' : ''
            }`}
          >
            <IconButton
              label={
                liked
                  ? lang === 'tr'
                    ? 'Beğeniyi kaldır'
                    : 'Unlike'
                  : lang === 'tr'
                    ? 'Beğen'
                    : 'Like'
              }
              aria-pressed={liked}
              data-testid="vocab-like-btn"
              onClick={(event) => {
                event.stopPropagation();
                handleToggleLike();
              }}
              className={
                liked
                  ? 'bg-cik-cta text-cik-on-cta'
                  : 'border border-zinc-100/20 bg-black/60 text-white backdrop-blur-md'
              }
            >
              <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={saved ? copy.savedWordBtn : copy.saveWordBtn}
              data-testid="vocab-mobile-save-btn"
              onClick={(event) => {
                event.stopPropagation();
                handleMobileSave();
              }}
              className={
                saved
                  ? 'bg-cik-butter text-cik-butter-text'
                  : 'border border-zinc-100/20 bg-black/60 text-white backdrop-blur-md'
              }
            >
              <Bookmark className="h-5 w-5" aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
            </IconButton>
            <IconButton
              label={t.shareFact}
              data-testid="vocab-share-btn"
              onClick={(event) => {
                event.stopPropagation();
                void handleShare();
              }}
              className="border border-zinc-100/20 bg-black/60 text-white backdrop-blur-md"
            >
              <Share className="h-5 w-5" aria-hidden="true" />
            </IconButton>
            <IconButton
              label={copy.vocabNotebookTitle}
              data-testid="vocab-notebook-btn"
              onClick={(event) => {
                event.stopPropagation();
                handleNotebook();
              }}
              className="border border-zinc-100/20 bg-black/60 text-white backdrop-blur-md"
            >
              <BookMarked className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>

      {/* In-Card 1-Tap Micro-Quiz Bottom Sheet (portaled to body for inert & focus trap) */}
      {mounted
        ? createPortal(
            <AnimatePresence>
              {isQuizOpen ? (
                <motion.div
                  ref={quizSurface.layerRef}
                  key={`vocab-quiz-sheet-${card.id}`}
                  role="presentation"
                  data-cik-layer="vocab-quiz-sheet"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={reduced ? motionTiming.reducedFade : motionTiming.cardFade}
                  className="fixed inset-0 z-sheet flex items-end justify-center bg-black/60 backdrop-blur-sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    setIsQuizOpen(false);
                  }}
                >
                  <motion.div
                    ref={quizSurface.panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={quizTitleId}
                    tabIndex={-1}
                    initial={reduced ? { opacity: 0 } : { y: '100%' }}
                    animate={reduced ? { opacity: 1 } : { y: 0 }}
                    exit={reduced ? { opacity: 0 } : { y: '100%' }}
                    transition={reduced ? motionTiming.reducedFade : { type: 'spring', damping: 28, stiffness: 320 }}
                    data-testid="vocab-quick-guess"
                    data-scroll-contain="true"
                    onClick={(event) => event.stopPropagation()}
                    className="max-h-[75dvh] w-full max-w-md overflow-y-auto overscroll-y-contain rounded-t-sheet border-t border-cik-line bg-cik-bg-elevated p-4 pb-[calc(env(safe-area-inset-bottom)+84px)] text-cik-text shadow-e3 outline-none md:pb-6"
                  >
                    <div className="mx-auto mb-3 h-1.5 w-10 rounded-pill bg-cik-line" aria-hidden="true" />
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="rounded-pill bg-cik-butter px-2 py-0.5 text-[11px] font-extrabold text-cik-butter-text">
                            +15 XP
                          </span>
                          <span {...targetLangProps} className="text-xs font-extrabold text-cik-text-2">{card.word}</span>
                        </div>
                        <h2 id={quizTitleId} className="mt-1 text-sm font-extrabold text-cik-text">
                          {slideCopy.quizPrompt}
                        </h2>
                      </div>
                      <button
                        type="button"
                        aria-label={slideCopy.closeLabel}
                        onClick={() => setIsQuizOpen(false)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-cik-line bg-cik-surface text-cik-text hover:bg-cik-pink"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="grid gap-2">
                      {quiz.options.map((opt, idx) => {
                        const isCorrect = idx === quiz.correctIdx;
                        const isPickedWrong =
                          (pickedOptionText === opt && !isCorrect) ||
                          (wrongOptions.includes(opt) && !isCorrect);
                        let style = 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-pink';
                        if (isQuizAnswered && isCorrect) {
                          style = 'border-cik-mint bg-cik-mint text-cik-mint-text';
                        } else if (isQuizAnswered && isPickedWrong) {
                          style = 'border-cik-rose bg-cik-rose text-cik-rose-text';
                        } else if (isQuizAnswered) {
                          style = 'border-cik-line bg-cik-surface text-cik-text-2 opacity-60';
                        }
                        return (
                          <button
                            key={`${card.id}-${effectiveUiLang}-q-${idx}`}
                            type="button"
                            disabled={isQuizAnswered}
                            onClick={() => handleQuizPick(idx)}
                            data-testid={`vocab-quiz-option-${idx}`}
                            data-option-text={opt}
                            {...nativeLangProps}
                            className={`flex min-h-11 w-full items-center justify-center rounded-cik-md border px-3 py-2 text-center text-xs font-bold transition sm:text-sm ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {isQuizAnswered ? (
                      <div className="mt-3 space-y-2.5">
                        <div
                          data-testid="vocab-meaning-reveal"
                          className={`rounded-cik-md p-3 ${
                            wasCorrect === false
                              ? 'border border-cik-rose bg-cik-rose text-cik-rose-text'
                              : 'border border-cik-mint bg-cik-mint text-cik-mint-text'
                          }`}
                        >
                          <p
                            data-testid={wasCorrect === false ? 'vocab-wrong-feedback' : 'vocab-xp-badge'}
                            className="text-xs font-extrabold uppercase tracking-wide"
                          >
                            {wasCorrect === false ? slideCopy.wrongBanner : slideCopy.correctBanner}
                          </p>
                          <p {...nativeLangProps} className="mt-1 text-sm font-extrabold">{shortMeaning}</p>
                          {wasCorrect !== false ? (
                            <p className="mt-0.5 text-xs font-semibold opacity-90">
                              {slideCopy.correctNote}
                            </p>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          data-testid="vocab-next-word-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            vibrateTap(10);
                            onButtonPop();
                            setIsQuizOpen(false);
                            onNextSlide?.();
                          }}
                          className="inline-flex min-h-11 w-full items-center justify-center rounded-pill bg-cik-cta px-4 py-2 text-xs font-extrabold text-cik-on-cta shadow-e1 transition hover:brightness-105"
                        >
                          {slideCopy.nextWordBtn}
                        </button>
                      </div>
                    ) : null}
                  </motion.div>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Lightweight In-Slide Language Pair Switcher Overlay (portaled to body for inert & focus trap) */}
      {mounted
        ? createPortal(
            <AnimatePresence>
              {isPairSwitcherOpen ? (
                <motion.div
                  ref={pairSurface.layerRef}
                  key={`vocab-pair-sheet-${card.id}`}
                  role="presentation"
                  data-cik-layer="vocab-pair-sheet"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={reduced ? motionTiming.reducedFade : motionTiming.cardFade}
                  className="fixed inset-0 z-sheet flex items-end justify-center bg-black/65 p-3 pb-[calc(env(safe-area-inset-bottom)+84px)] backdrop-blur-sm md:items-center md:pb-3"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    setIsPairSwitcherOpen(false);
                  }}
                >
                  <div
                    ref={pairSurface.panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={pairTitleId}
                    tabIndex={-1}
                    data-testid="vocab-pair-switcher-sheet"
                    data-scroll-contain="true"
                    onClick={(event) => event.stopPropagation()}
                    className="max-h-[75dvh] w-full max-w-md overflow-y-auto overscroll-y-contain rounded-cik-lg border border-cik-line bg-cik-bg-elevated p-3 shadow-e3 outline-none"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2 px-1">
                      <h2
                        id={pairTitleId}
                        className="text-xs font-extrabold uppercase tracking-wider text-cik-text-2"
                      >
                        {slideCopy.pairLabel}
                      </h2>
                      <button
                        type="button"
                        aria-label={slideCopy.closeLabel}
                        onClick={() => setIsPairSwitcherOpen(false)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-cik-line bg-cik-surface text-cik-text hover:bg-cik-pink"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <LanguagePickerBar
                      variant="compact"
                      uiLang={effectiveUiLang}
                      nativeLang={filterNativeLang}
                      targetLang={filterTargetLang}
                      onChangePair={(pair) => {
                        setStoredPrefs(pair);
                        onChangePair?.(pair);
                      }}
                    />
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </div>
  );
}
