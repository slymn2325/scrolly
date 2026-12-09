'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  Flame,
  Loader2,
  MessageCircle,
  Share2,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import GuessBellCurve from '@/components/GuessBellCurve';
import SpoilerRevealText from '@/components/SpoilerRevealText';
import { getCategoryMeta, type CategoryId, type Language } from '@/i18n/translations';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { formatValueWithUnit } from '@/lib/formatUnit';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { motionSpring, pressTransition } from '@/lib/motion';
import { getOrCreateDeviceId, trackEvent } from '@/lib/telemetry';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import type { FactCard, LocalizedContent } from '@/types/fact';
import {
  getFactPrimarySlug,
  getFactUrl,
} from '@/utils/factsData';
import { vibrateSuccess, vibrateTap } from '@/utils/haptics';
import {
  USER_MEMORY_UPDATED_EVENT,
  addUserXp,
  applyActivityStreak,
  loadUserMemory,
  recordCategoryGuessAccuracy,
  type UserMemoryUpdatedDetail,
} from '@/utils/userMemory';
import { buildOgImagePath, shareOrDownloadOgStoryImage } from '@/utils/viralShare';

interface DailyTripleStepRecord {
  factId: string;
  slug: string;
  guess: number;
  correctValue: number;
  accuracyPct: number;
  emoji: '🟩' | '🟨' | '🟥';
}

interface StoredDailyTripleState {
  lastCompletedDate: string;
  streak: number;
  history: Record<
    string,
    {
      date: string;
      puzzleNumber: number;
      intuitionScore: number;
      emojis: Array<'🟩' | '🟨' | '🟥'>;
      steps: DailyTripleStepRecord[];
      completedAt: string;
    }
  >;
}

interface DailyTripleGameProps {
  initialDate: string;
  puzzleNumber: number;
  facts: FactCard[];
  initialLang?: string;
  uiLang?: EnabledLanguageCode | string;
  factTranslations?: Record<string, Partial<LocalizedContent>>;
  translatingFactKeys?: Record<string, boolean>;
  embedded?: boolean;
  onStepReward?: (
    xpAwarded: number,
    isAccurate: boolean,
    category: CategoryId,
    accuracyPct: number
  ) => void;
  onCompleteBonusXp?: (xpDelta: number) => void;
}

const STORAGE_KEY = 'scrolly_daily_triple_v1';

interface DailyTripleCopy {
  badge: string;
  title: string;
  subtitle: string;
  stepOf: (cur: number, total: number) => string;
  lockGuess: string;
  nextStep: string;
  seeSummary: string;
  actualLabel: string;
  yourGuessLabel: string;
  accuracyLabel: (pct: number) => string;
  intuitionLabel: string;
  streakLabel: (days: number) => string;
  participantsLabel: (n: number) => string;
  communityAvgLabel: (pct: number) => string;
  copyBtn: string;
  copiedBtn: string;
  shareBtn: string;
  nextPuzzleIn: string;
  backToFeed: string;
  readFact: string;
  shareLine: (puzzle: number, score: number, grid: string) => string;
}

const DAILY_TRIPLE_COPY: Record<EnabledLanguageCode, DailyTripleCopy> = {
  tr: {
    badge: 'GÜNLÜK 3’LÜ KALİBRASYON',
    title: "Günün 3'lü Tahmini",
    subtitle: 'Dünya genelinde herkesle aynı 3 sayısal soru. Kaydırıcıyla tahmin et ve sezgi skorunu paylaş.',
    stepOf: (cur, total) => `Tahmin ${cur} / ${total}`,
    lockGuess: 'Tahmini Kilitle',
    nextStep: 'Sonraki Tahmin',
    seeSummary: 'Sezgi Skorunu Gör',
    actualLabel: 'Gerçek Cevap',
    yourGuessLabel: 'Senin Tahminin',
    accuracyLabel: (pct) => `%${pct} İsabet`,
    intuitionLabel: 'Günlük Sezgi Skoru',
    streakLabel: (days) => `${days} Günlük Seri`,
    participantsLabel: (n) => `${n} kaşif oynadı`,
    communityAvgLabel: (pct) => `Topluluk ort. %${pct}`,
    copyBtn: 'Sonucu Kopyala',
    copiedBtn: 'Kopyalandı ✓',
    shareBtn: 'Paylaş',
    nextPuzzleIn: 'Yeni 3’lü bulmacaya kalan',
    backToFeed: 'Ana Akışa Dön',
    readFact: 'Kartı İncele',
    shareLine: (p, s, g) => `Scrolly #${p} · Sezgi %${s} ${g} — scrolly.live/daily`,
  },
  en: {
    badge: 'GLOBAL DAILY TRIPLE',
    title: 'Daily Triple Guess',
    subtitle: 'The same 3 numerical estimation challenges worldwide each UTC day. Lock your guesses and share your intuition score.',
    stepOf: (cur, total) => `Guess ${cur} / ${total}`,
    lockGuess: 'Lock Guess',
    nextStep: 'Next Challenge',
    seeSummary: 'See Intuition Score',
    actualLabel: 'Actual Answer',
    yourGuessLabel: 'Your Guess',
    accuracyLabel: (pct) => `${pct}% Accuracy`,
    intuitionLabel: 'Daily Intuition Score',
    streakLabel: (days) => `${days} Day Streak`,
    participantsLabel: (n) => `${n} players today`,
    communityAvgLabel: (pct) => `Community avg ${pct}%`,
    copyBtn: 'Copy Result',
    copiedBtn: 'Copied ✓',
    shareBtn: 'Share',
    nextPuzzleIn: 'Next puzzle in',
    backToFeed: 'Back to Feed',
    readFact: 'Read Full Fact',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuition ${s}% ${g} — scrolly.live/daily`,
  },
  es: {
    badge: 'TRIPLE DIARIO GLOBAL',
    title: 'Triple Estimación Diaria',
    subtitle: 'Los mismos 3 retos numéricos cada día en todo el mundo.',
    stepOf: (cur, total) => `Reto ${cur} / ${total}`,
    lockGuess: 'Fijar Estimación',
    nextStep: 'Siguiente Reto',
    seeSummary: 'Ver Puntuación',
    actualLabel: 'Respuesta Real',
    yourGuessLabel: 'Tu Estimación',
    accuracyLabel: (pct) => `${pct}% Precisión`,
    intuitionLabel: 'Intuición Diaria',
    streakLabel: (days) => `Racha de ${days} días`,
    participantsLabel: (n) => `${n} jugadores`,
    communityAvgLabel: (pct) => `Media ${pct}%`,
    copyBtn: 'Copiar',
    copiedBtn: 'Copiado ✓',
    shareBtn: 'Compartir',
    nextPuzzleIn: 'Próximo reto en',
    backToFeed: 'Volver al Feed',
    readFact: 'Ver Tarjeta',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuición ${s}% ${g} — scrolly.live/daily`,
  },
  de: {
    badge: 'GLOBALES TAGES-TRIPLE',
    title: 'Tägliches 3er-Schätzen',
    subtitle: 'Weltweit dieselben 3 Schätzfragen jeden Tag.',
    stepOf: (cur, total) => `Frage ${cur} / ${total}`,
    lockGuess: 'Tipp festlegen',
    nextStep: 'Nächste Frage',
    seeSummary: 'Ergebnis ansehen',
    actualLabel: 'Richtige Antwort',
    yourGuessLabel: 'Dein Tipp',
    accuracyLabel: (pct) => `${pct}% Genauigkeit`,
    intuitionLabel: 'Intuitions-Score',
    streakLabel: (days) => `${days} Tage Serie`,
    participantsLabel: (n) => `${n} Spieler`,
    communityAvgLabel: (pct) => `Ø Community ${pct}%`,
    copyBtn: 'Kopieren',
    copiedBtn: 'Kopiert ✓',
    shareBtn: 'Teilen',
    nextPuzzleIn: 'Nächstes Rätsel in',
    backToFeed: 'Zum Feed',
    readFact: 'Fakt ansehen',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuition ${s}% ${g} — scrolly.live/daily`,
  },
  fr: {
    badge: 'TRIPLE QUOTIDIEN MONDIAL',
    title: 'Triple Estimation du Jour',
    subtitle: 'Les mêmes 3 défis numériques partout dans le monde chaque jour.',
    stepOf: (cur, total) => `Défi ${cur} / ${total}`,
    lockGuess: 'Valider',
    nextStep: 'Défi Suivant',
    seeSummary: 'Voir le Score',
    actualLabel: 'Réponse Réelle',
    yourGuessLabel: 'Votre Estimation',
    accuracyLabel: (pct) => `${pct}% Précision`,
    intuitionLabel: "Score d'Intuition",
    streakLabel: (days) => `Série ${days} jours`,
    participantsLabel: (n) => `${n} joueurs`,
    communityAvgLabel: (pct) => `Moy. ${pct}%`,
    copyBtn: 'Copier',
    copiedBtn: 'Copié ✓',
    shareBtn: 'Partager',
    nextPuzzleIn: 'Prochain défi dans',
    backToFeed: 'Retour au Flux',
    readFact: 'Lire la Fiche',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuition ${s}% ${g} — scrolly.live/daily`,
  },
  it: {
    badge: 'TRIPLA SFIDA GLOBALE',
    title: 'Tripla Stima del Giorno',
    subtitle: 'Le stesse 3 sfide numeriche in tutto il mondo ogni giorno.',
    stepOf: (cur, total) => `Sfida ${cur} / ${total}`,
    lockGuess: 'Blocca Stima',
    nextStep: 'Prossima Sfida',
    seeSummary: 'Vedi Punteggio',
    actualLabel: 'Risposta Reale',
    yourGuessLabel: 'La tua Stima',
    accuracyLabel: (pct) => `${pct}% Precisione`,
    intuitionLabel: 'Punteggio Intuizione',
    streakLabel: (days) => `Serie ${days} giorni`,
    participantsLabel: (n) => `${n} giocatori`,
    communityAvgLabel: (pct) => `Media ${pct}%`,
    copyBtn: 'Copia',
    copiedBtn: 'Copiato ✓',
    shareBtn: 'Condividi',
    nextPuzzleIn: 'Prossima sfida tra',
    backToFeed: 'Torna al Feed',
    readFact: 'Leggi Scheda',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuizione ${s}% ${g} — scrolly.live/daily`,
  },
  pt: {
    badge: 'TRIPLO DIÁRIO GLOBAL',
    title: 'Tripla Estimativa do Dia',
    subtitle: 'Os mesmos 3 desafios numéricos em todo o mundo todos os dias.',
    stepOf: (cur, total) => `Desafio ${cur} / ${total}`,
    lockGuess: 'Confirmar Palpite',
    nextStep: 'Próximo Desafio',
    seeSummary: 'Ver Pontuação',
    actualLabel: 'Resposta Real',
    yourGuessLabel: 'Seu Palpite',
    accuracyLabel: (pct) => `${pct}% Precisão`,
    intuitionLabel: 'Pontuação de Intuição',
    streakLabel: (days) => `Sequência ${days} dias`,
    participantsLabel: (n) => `${n} jogadores`,
    communityAvgLabel: (pct) => `Média ${pct}%`,
    copyBtn: 'Copiar',
    copiedBtn: 'Copiado ✓',
    shareBtn: 'Compartilhar',
    nextPuzzleIn: 'Próximo desafio em',
    backToFeed: 'Voltar ao Feed',
    readFact: 'Ver Fato',
    shareLine: (p, s, g) => `Scrolly #${p} · Intuição ${s}% ${g} — scrolly.live/daily`,
  },
  ja: {
    badge: '世界のデイリー3問',
    title: '今日の3問チャレンジ',
    subtitle: '毎日世界中で同じ3つの数値予測に挑戦しよう。',
    stepOf: (cur, total) => `問題 ${cur} / ${total}`,
    lockGuess: '予測を確定',
    nextStep: '次の問題',
    seeSummary: '結果を見る',
    actualLabel: '正解',
    yourGuessLabel: 'あなたの予測',
    accuracyLabel: (pct) => `精度 ${pct}%`,
    intuitionLabel: '直感スコア',
    streakLabel: (days) => `${days}日連続`,
    participantsLabel: (n) => `${n}人参加`,
    communityAvgLabel: (pct) => `平均 ${pct}%`,
    copyBtn: '結果をコピー',
    copiedBtn: 'コピー完了 ✓',
    shareBtn: 'シェア',
    nextPuzzleIn: '次の問題まで',
    backToFeed: 'フィードへ戻る',
    readFact: '詳細を見る',
    shareLine: (p, s, g) => `Scrolly #${p} · 直感 ${s}% ${g} — scrolly.live/daily`,
  },
  ko: {
    badge: '글로벌 데일리 3문제',
    title: '오늘의 3연속 추측',
    subtitle: '매일 전 세계가 같은 3개의 숫자 퀴즈에 도전합니다.',
    stepOf: (cur, total) => `문제 ${cur} / ${total}`,
    lockGuess: '추측 확정',
    nextStep: '다음 문제',
    seeSummary: '결과 보기',
    actualLabel: '실제 정답',
    yourGuessLabel: '내 추측',
    accuracyLabel: (pct) => `정확도 ${pct}%`,
    intuitionLabel: '직감 점수',
    streakLabel: (days) => `${days}일 연속`,
    participantsLabel: (n) => `${n}명 참여`,
    communityAvgLabel: (pct) => `평균 ${pct}%`,
    copyBtn: '결과 복사',
    copiedBtn: '복사됨 ✓',
    shareBtn: '공유',
    nextPuzzleIn: '다음 문제까지',
    backToFeed: '피드로 돌아가기',
    readFact: '자세히 보기',
    shareLine: (p, s, g) => `Scrolly #${p} · 직감 ${s}% ${g} — scrolly.live/daily`,
  },
  ar: {
    badge: 'تحدي الثلاثة اليومي',
    title: 'تخمين اليوم الثلاثي',
    subtitle: 'نفس التحديات الرقمية الثلاثة للجميع حول العالم كل يوم.',
    stepOf: (cur, total) => `التحدي ${cur} / ${total}`,
    lockGuess: 'تثبيت التخمين',
    nextStep: 'التالي',
    seeSummary: 'عرض النتيجة',
    actualLabel: 'الإجابة الحقيقية',
    yourGuessLabel: 'تخمينك',
    accuracyLabel: (pct) => `دقة ${pct}%`,
    intuitionLabel: 'نتيجة الحدس اليومية',
    streakLabel: (days) => `سلسلة ${days} أيام`,
    participantsLabel: (n) => `${n} مشارك`,
    communityAvgLabel: (pct) => `المتوسط ${pct}%`,
    copyBtn: 'نسخ النتيجة',
    copiedBtn: 'تم النسخ ✓',
    shareBtn: 'مشاركة',
    nextPuzzleIn: 'التحدي القادم خلال',
    backToFeed: 'العودة للخلاصة',
    readFact: 'اقرأ البطاقة',
    shareLine: (p, s, g) => `Scrolly #${p} · الحدس ${s}% ${g} — scrolly.live/daily`,
  },
  ru: {
    badge: 'ЕЖЕДНЕВНАЯ ТРОЙКА',
    title: '3 Оценки Дня',
    subtitle: 'Одинаковые 3 числовых вопроса по всему миру каждый день.',
    stepOf: (cur, total) => `Вопрос ${cur} / ${total}`,
    lockGuess: 'Зафиксировать',
    nextStep: 'Следующий',
    seeSummary: 'Показать итог',
    actualLabel: 'Точный ответ',
    yourGuessLabel: 'Ваш ответ',
    accuracyLabel: (pct) => `Точность ${pct}%`,
    intuitionLabel: 'Индекс интуиции',
    streakLabel: (days) => `Серия ${days} дн.`,
    participantsLabel: (n) => `${n} игроков`,
    communityAvgLabel: (pct) => `Среднее ${pct}%`,
    copyBtn: 'Копировать',
    copiedBtn: 'Скопировано ✓',
    shareBtn: 'Поделиться',
    nextPuzzleIn: 'Новый раунд через',
    backToFeed: 'В ленту',
    readFact: 'Подробнее',
    shareLine: (p, s, g) => `Scrolly #${p} · Интуиция ${s}% ${g} — scrolly.live/daily`,
  },
  zh: {
    badge: '全球每日三猜',
    title: '每日三连猜',
    subtitle: '每天全球同步的 3 道数字估算挑战。',
    stepOf: (cur, total) => `第 ${cur} / ${total} 题`,
    lockGuess: '锁定猜测',
    nextStep: '下一题',
    seeSummary: '查看直觉分',
    actualLabel: '正确答案',
    yourGuessLabel: '你的猜测',
    accuracyLabel: (pct) => `准确度 ${pct}%`,
    intuitionLabel: '每日直觉分',
    streakLabel: (days) => `连续 ${days} 天`,
    participantsLabel: (n) => `${n} 人参与`,
    communityAvgLabel: (pct) => `社区均值 ${pct}%`,
    copyBtn: '复制结果',
    copiedBtn: '已复制 ✓',
    shareBtn: '分享',
    nextPuzzleIn: '距下期挑战',
    backToFeed: '返回信息流',
    readFact: '查看详情',
    shareLine: (p, s, g) => `Scrolly #${p} · 直觉 ${s}% ${g} — scrolly.live/daily`,
  },
};

function clampStep(value: number, min: number, max: number, step: number): number {
  const snapped = Math.round(value / step) * step;
  const rounded = Number(snapped.toFixed(4));
  return Math.min(max, Math.max(min, rounded));
}

function accuracyToEmoji(accuracyPct: number): '🟩' | '🟨' | '🟥' {
  if (accuracyPct >= 82) return '🟩';
  if (accuracyPct >= 55) return '🟨';
  return '🟥';
}

function readLocalState(): StoredDailyTripleState {
  if (typeof window === 'undefined') {
    return { lastCompletedDate: '', streak: 0, history: {} };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { lastCompletedDate: '', streak: 0, history: {} };
    const parsed = JSON.parse(raw) as Partial<StoredDailyTripleState>;
    return {
      lastCompletedDate: typeof parsed?.lastCompletedDate === 'string' ? parsed.lastCompletedDate : '',
      streak: typeof parsed?.streak === 'number' && Number.isFinite(parsed.streak) ? parsed.streak : 0,
      history: parsed?.history && typeof parsed.history === 'object' ? parsed.history : {},
    };
  } catch {
    return { lastCompletedDate: '', streak: 0, history: {} };
  }
}

function writeLocalState(next: StoredDailyTripleState): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(next.history).sort().slice(-30);
    const trimmedHistory: StoredDailyTripleState['history'] = {};
    for (const k of keys) {
      trimmedHistory[k] = next.history[k];
    }
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...next, history: trimmedHistory })
    );
  } catch {
    // Ignore storage quota issues
  }
}

function resolveFactContent(
  fact: FactCard,
  code: EnabledLanguageCode,
  factTranslations?: Record<string, Partial<LocalizedContent>>
): LocalizedContent {
  const cached = factTranslations?.[`${fact.id}::${code}`] ?? null;
  return resolveClientFactContent(fact, code, cached);
}

function formatUtcCountdown(): string {
  const now = new Date();
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const sec = Math.max(0, Math.floor((nextMidnight - now.getTime()) / 1000));
  const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export default function DailyTripleGame({
  initialDate,
  puzzleNumber,
  facts,
  initialLang = 'tr',
  uiLang,
  factTranslations,
  translatingFactKeys,
  embedded = false,
  onStepReward,
  onCompleteBonusXp,
}: DailyTripleGameProps) {
  const langCode = normalizeEnabledLanguage(uiLang ?? initialLang) ?? 'tr';
  const baseLang: Language = langCode === 'tr' ? 'tr' : 'en';
  const chrome = getUiChromeCopy(langCode);
  const copy = DAILY_TRIPLE_COPY[langCode] ?? DAILY_TRIPLE_COPY.en;
  const dir = getLanguageMeta(langCode)?.dir ?? 'ltr';
  const reduced = useReducedMotion() === true;

  const [stepIdx, setStepIdx] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<DailyTripleStepRecord[]>([]);
  const [currentLocked, setCurrentLocked] = useState<DailyTripleStepRecord | null>(null);
  const [finished, setFinished] = useState(false);
  const [streak, setStreak] = useState(0);
  const [totalParticipants, setTotalParticipants] = useState(0);
  const [avgIntuition, setAvgIntuition] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState('00:00:00');
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyMsg, setStoryMsg] = useState<string | null>(null);
  const [sidebarMem, setSidebarMem] = useState<{
    xp: number;
    streakDays: number;
    streakFreezes: number;
    nickname: string | null;
    darkMode: boolean;
  }>({ xp: 0, streakDays: 0, streakFreezes: 0, nickname: null, darkMode: false });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromMemory = () => {
      const mem = loadUserMemory();
      setStreak(mem.streakDays);
      if (!embedded) {
        setSidebarMem({
          xp: mem.xp,
          streakDays: mem.streakDays,
          streakFreezes: mem.streakFreezes,
          nickname: mem.nickname || null,
          darkMode: document.documentElement.classList.contains('dark'),
        });
      }
    };
    syncFromMemory();

    const handleMemoryUpdated = (event: Event) => {
      const detail = (event as CustomEvent<UserMemoryUpdatedDetail>).detail;
      if (!detail) return;
      setStreak(detail.streakDays);
      if (!embedded) {
        setSidebarMem((prev) => ({
          ...prev,
          xp: detail.xp,
          streakDays: detail.streakDays,
          streakFreezes:
            typeof detail.streakFreezes === 'number' ? detail.streakFreezes : prev.streakFreezes,
          nickname: detail.nickname || prev.nickname,
        }));
      }
    };

    window.addEventListener(USER_MEMORY_UPDATED_EVENT, handleMemoryUpdated as EventListener);
    return () =>
      window.removeEventListener(USER_MEMORY_UPDATED_EVENT, handleMemoryUpdated as EventListener);
  }, [embedded]);

  const activeFact = facts[stepIdx] ?? facts[0];
  const activeContent = activeFact
    ? resolveFactContent(activeFact, langCode, factTranslations)
    : null;
  const isActiveTranslating = Boolean(
    activeFact && translatingFactKeys?.[`${activeFact.id}::${langCode}`]
  );
  const activeChallenge = activeContent?.guessChallenge;
  const minVal = activeChallenge?.min ?? 0;
  const maxVal = activeChallenge?.max ?? 100;
  const stepVal = activeChallenge?.step ?? 1;
  const initialMid = useMemo(
    () => clampStep((minVal + maxVal) / 2, minVal, maxVal, stepVal),
    [minVal, maxVal, stepVal]
  );

  const [sliderValue, setSliderValue] = useState<number>(initialMid);
  const [syncFailed, setSyncFailed] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);

  useEffect(() => {
    setSliderValue(initialMid);
  }, [initialMid, stepIdx]);

  useEffect(() => {
    setCountdown(formatUtcCountdown());
    const timer = window.setInterval(() => {
      setCountdown(formatUtcCountdown());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unifiedMem = loadUserMemory();
    const local = readLocalState();
    const todaySaved = local.history[initialDate];
    if (todaySaved && todaySaved.steps.length === facts.length) {
      setCompletedSteps(todaySaved.steps);
      setStreak(Math.max(1, unifiedMem.streakDays));
      setFinished(true);
    } else {
      setStreak(unifiedMem.streakDays);
    }

    let cancelled = false;
    const deviceId = getOrCreateDeviceId();
    fetch(
      `/api/daily-triple?date=${encodeURIComponent(initialDate)}&deviceId=${encodeURIComponent(deviceId)}`,
      { cache: 'no-store', credentials: 'same-origin' }
    )
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          ok?: boolean;
          totalParticipants?: number;
          avgIntuition?: number | null;
          streak?: number;
          attempt?: {
            intuitionScore: number;
            emojis: Array<'🟩' | '🟨' | '🟥'>;
            steps: DailyTripleStepRecord[];
            streak: number;
            completedAt: string;
          } | null;
        };
        if (cancelled) return;
        if (typeof json.totalParticipants === 'number') {
          setTotalParticipants(json.totalParticipants);
        }
        if (typeof json.avgIntuition === 'number') {
          setAvgIntuition(json.avgIntuition);
        }
        if (typeof json.streak === 'number' && json.streak > 0) {
          setStreak((prev) => (prev > 0 ? prev : json.streak!));
        }
        if (json.attempt && json.attempt.steps.length === facts.length) {
          setCompletedSteps(json.attempt.steps);
          setFinished(true);
          if (json.attempt.streak > 0) {
            setStreak((prev) => Math.max(prev, json.attempt!.streak));
          }
        }
      })
      .catch(() => {
        // Offline safe
      });

    return () => {
      cancelled = true;
    };
  }, [initialDate, facts.length]);

  if (!activeFact || !activeContent || !activeChallenge) {
    if (embedded) {
      return (
        <section
          id="daily-triple-section"
          data-testid="daily-triple-fallback"
          className="rounded-2xl border border-cik-line bg-cik-surface p-6 text-cik-text shadow-sm"
        >
          <p className="cik-title-3 text-cik-text">{copy.title}</p>
          <p className="cik-callout mt-2 text-cik-text-2">
            {langCode === 'en'
              ? 'Today’s Daily Triple challenges are refreshing. Explore the quiz modes below meanwhile!'
              : 'Günün 3’lü tahmini hazırlanıyor. Bu sırada aşağıdaki quiz modlarını deneyebilirsin.'}
          </p>
        </section>
      );
    }

    const backHref = langCode === 'en' ? '/en' : '/';
    return (
      <div
        data-theme={sidebarMem.darkMode ? 'dark' : 'light'}
        className="flex min-h-[100dvh] w-full items-center justify-center bg-cik-bg px-4 py-12 text-cik-text"
      >
        <div
          data-testid="daily-triple-fallback"
          className="w-full max-w-md rounded-2xl border border-cik-line bg-cik-surface p-6 text-center shadow-sm"
        >
          <p className="cik-title-3 text-cik-text">{copy.title}</p>
          <p className="cik-callout mt-2 text-cik-text-2">
            {langCode === 'en'
              ? 'Today’s Daily Triple challenges are refreshing. Explore the discovery feed meanwhile!'
              : 'Günün 3’lü tahmini hazırlanıyor. Bu sırada Keşfet akışındaki kartları inceleyebilirsin.'}
          </p>
          <Link
            href={backHref}
            className="cik-headline mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-cik-cta px-5 text-cik-on-cta shadow-sm hover:bg-cik-cta-pressed"
          >
            {copy.backToFeed}
          </Link>
        </div>
      </div>
    );
  }

  const handleLockCurrent = () => {
    if (currentLocked || finished) return;
    vibrateTap(15);
    const target = activeChallenge.correctValue ?? initialMid;
    const span = Math.max(1e-6, maxVal - minVal);
    const diff = Math.abs(sliderValue - target);
    const acc = Math.max(0, Math.min(100, Math.round((1 - diff / span) * 100)));
    const record: DailyTripleStepRecord = {
      factId: activeFact.id,
      slug: getFactPrimarySlug(activeFact),
      guess: sliderValue,
      correctValue: target,
      accuracyPct: acc,
      emoji: accuracyToEmoji(acc),
    };
    setCurrentLocked(record);

    const xpGain = acc >= 82 ? 20 : acc >= 55 ? 15 : 10;
    if (onStepReward) {
      onStepReward(xpGain, acc >= 55, activeFact.category, acc);
    } else {
      try {
        const mem = loadUserMemory();
        recordCategoryGuessAccuracy(mem, activeFact.category, acc, xpGain);
      } catch {
        // Ignore memory write issues
      }
    }
    void trackEvent(record.slug, activeFact.category, 'quick_guess', {
      dailyTriple: true,
      puzzleNumber,
      guess: sliderValue,
      target,
      accuracy: acc,
    });
  };

  const handleAdvance = () => {
    if (!currentLocked) return;
    const nextSteps = [...completedSteps, currentLocked];
    setCompletedSteps(nextSteps);
    setCurrentLocked(null);

    if (stepIdx + 1 < facts.length) {
      setStepIdx((prev) => prev + 1);
      return;
    }

    // Complete all 3 steps
    vibrateSuccess();
    const score = Math.round(
      nextSteps.reduce((acc, s) => acc + s.accuracyPct, 0) / Math.max(1, nextSteps.length)
    );
    const emojis = nextSteps.map((s) => s.emoji);
    const prevLocal = readLocalState();

    let nextStreak: number;
    if (onCompleteBonusXp) {
      const predicted = applyActivityStreak(loadUserMemory());
      nextStreak = Math.max(1, predicted.streakDays);
      onCompleteBonusXp(25);
    } else {
      try {
        const mem = loadUserMemory();
        const updatedMem = addUserXp(mem, 25, 'daily_triple_complete');
        nextStreak = Math.max(1, updatedMem.streakDays);
      } catch {
        nextStreak = Math.max(1, loadUserMemory().streakDays);
      }
    }

    writeLocalState({
      lastCompletedDate: initialDate,
      streak: nextStreak,
      history: {
        ...prevLocal.history,
        [initialDate]: {
          date: initialDate,
          puzzleNumber,
          intuitionScore: score,
          emojis,
          steps: nextSteps,
          completedAt: new Date().toISOString(),
        },
      },
    });
    setStreak(nextStreak);
    setFinished(true);

    void syncTripleToServer(nextSteps);
  };

  const syncTripleToServer = async (stepsToSync: DailyTripleStepRecord[]) => {
    setRetryingSync(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await fetch('/api/daily-triple', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: initialDate,
          deviceId,
          steps: stepsToSync.map((s) => ({ factId: s.factId, guess: s.guess })),
        }),
      });
      if (!res.ok) {
        setSyncFailed(true);
        return;
      }
      const json = (await res.json()) as {
        ok?: boolean;
        totalParticipants?: number;
        avgIntuition?: number | null;
        streak?: number;
      };
      if (!json?.ok) {
        setSyncFailed(true);
        return;
      }
      setSyncFailed(false);
      if (typeof json.totalParticipants === 'number') setTotalParticipants(json.totalParticipants);
      if (typeof json.avgIntuition === 'number') setAvgIntuition(json.avgIntuition);
      if (typeof json.streak === 'number' && json.streak > 0) setStreak(json.streak);
    } catch {
      setSyncFailed(true);
    } finally {
      setRetryingSync(false);
    }
  };

  const finalScore =
    completedSteps.length > 0
      ? Math.round(
          completedSteps.reduce((acc, s) => acc + s.accuracyPct, 0) / completedSteps.length
        )
      : 0;
  const finalEmojis = completedSteps.map((s) => s.emoji);
  const shareText = finished ? copy.shareLine(puzzleNumber, finalScore, finalEmojis.join('')) : '';

  const handleCopy = async () => {
    if (!shareText) return;
    vibrateTap(10);
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleWebShare = async () => {
    if (!shareText) return;
    vibrateTap(10);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${copy.title} #${puzzleNumber}`,
          text: shareText,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy();
  };

  const catMeta = getCategoryMeta(activeFact.category);
  const liveFormatted = formatValueWithUnit(sliderValue, activeChallenge.unit, langCode);
  const minFormatted = formatValueWithUnit(minVal, activeChallenge.unit, langCode);
  const maxFormatted = formatValueWithUnit(maxVal, activeChallenge.unit, langCode);
  const spoilerTarget =
    typeof activeChallenge.correctValue === 'number' && Number.isFinite(activeChallenge.correctValue)
      ? { correctValue: activeChallenge.correctValue, unit: activeChallenge.unit }
      : activeChallenge.type === 'binary' &&
          typeof activeChallenge.correctOptionIndex === 'number' &&
          Array.isArray(activeChallenge.options)
        ? { binaryOption: activeChallenge.options[activeChallenge.correctOptionIndex] ?? null }
        : null;

  const feedHref = langCode === 'en' ? '/en' : '/';
  const whatsappUrl = shareText ? `https://wa.me/?text=${encodeURIComponent(shareText)}` : '#';
  const xUrl = shareText ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}` : '#';

  const handleShareStoryCard = async () => {
    if (storyBusy) return;
    vibrateTap();
    setStoryBusy(true);
    setStoryMsg(null);
    try {
      const ogUrl = buildOgImagePath(
        {
          kind: 'daily',
          lang: langCode,
          date: initialDate,
          puzzle: puzzleNumber,
          score: finalScore,
          results: finalEmojis.join(''),
          streak: Math.max(1, streak),
        },
        'story'
      );
      const res = await shareOrDownloadOgStoryImage({
        ogUrl,
        filename: `scrolly-daily-${puzzleNumber}.png`,
        title: copy.title,
        text: shareText,
        url: typeof window !== 'undefined' ? window.location.href : 'https://scrolly.live/daily',
      });
      if (res.ok && res.method !== 'aborted') {
        setStoryMsg(
          res.method === 'shared'
            ? langCode === 'tr'
              ? '9:16 Story kartı paylaşıldı!'
              : '9:16 Story shared!'
            : langCode === 'tr'
              ? '9:16 Story kartı indirildi!'
              : '9:16 Story downloaded!'
        );
      }
    } finally {
      setStoryBusy(false);
    }
  };

  const bodyContent = (
    <>
      {/* Hero title */}
      <header className="rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-xl bg-cik-cta/10 px-3 py-1 font-bold text-cik-cta">
            <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{copy.badge}</span>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {embedded && streak > 0 ? (
              <span
                data-testid="daily-triple-streak"
                className="cik-caption-1 cik-tabular inline-flex items-center gap-1 rounded-xl border border-cik-butter-text/20 bg-cik-butter px-2.5 py-1 text-cik-butter-text"
              >
                <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{copy.streakLabel(streak)}</span>
              </span>
            ) : null}
            {embedded ? (
              <span className="cik-caption-1 cik-tabular rounded-xl bg-cik-surface-2 px-2.5 py-1 font-bold text-cik-text-2">
                #{puzzleNumber} · {initialDate}
              </span>
            ) : null}
            {totalParticipants > 0 && (
              <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 text-cik-text-2">
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{copy.participantsLabel(totalParticipants)}</span>
              </span>
            )}
          </div>
        </div>
        {embedded ? (
          <h3 className="cik-title-2 mt-3 text-cik-text">{copy.title}</h3>
        ) : (
          <h1 className="cik-title-1 mt-3 text-cik-text">{copy.title}</h1>
        )}
        <p className="cik-callout mt-1.5 text-cik-text-2">{copy.subtitle}</p>

        {/* 3-Tile Wordle Progress Row */}
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2" aria-label={copy.stepOf(Math.min(stepIdx + 1, 3), 3)}>
            {facts.map((f, idx) => {
              const done = completedSteps[idx] ?? (idx === stepIdx ? currentLocked : null);
              const isActive = !finished && idx === stepIdx;
              return (
                <div
                  key={f.id}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl border text-lg font-extrabold transition tabular-nums ${
                    done
                      ? done.emoji === '🟩'
                        ? 'border-cik-mint-text/30 bg-cik-mint text-cik-mint-text'
                        : done.emoji === '🟨'
                          ? 'border-cik-butter-text/30 bg-cik-butter text-cik-butter-text'
                          : 'border-cik-rose-text/30 bg-cik-rose text-cik-rose-text'
                      : isActive
                        ? 'border-cik-cta bg-cik-cta/10 text-cik-cta'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text-3'
                  }`}
                >
                  {done ? done.emoji : idx + 1}
                </div>
              );
            })}
          </div>
          {!finished && (
            <span className="cik-footnote cik-tabular text-cik-text-2">
              {copy.stepOf(stepIdx + 1, facts.length)}
            </span>
          )}
        </div>
      </header>

      {/* Active Step OR Completed Summary */}
      {!finished ? (
            <motion.section
              key={`step-${activeFact.id}`}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0.12 : 0.25 }}
              className="rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="cik-caption-1 inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3 py-1 text-cik-text-2">
                  <span>{catMeta.emoji}</span>
                  <span>{catMeta.label[langCode] ?? catMeta.label[baseLang]}</span>
                </span>
                {isActiveTranslating ? (
                  <span
                    data-testid="translating-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-cik-line bg-cik-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-cik-text-2"
                  >
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
                    <span>{chrome.translatingLabel}</span>
                  </span>
                ) : null}
              </div>

              <h2 className="cik-title-2 mt-3 text-cik-text">
                <SpoilerRevealText
                  text={activeContent.title}
                  target={spoilerTarget}
                  revealed={Boolean(currentLocked)}
                  badgeLabel={chrome.hiddenAnswerLabel}
                />
              </h2>
              <p className="cik-body mt-2 text-cik-text-2">
                <SpoilerRevealText
                  text={activeContent.factText}
                  target={spoilerTarget}
                  revealed={Boolean(currentLocked)}
                  badgeLabel={chrome.hiddenAnswerLabel}
                />
              </p>

              <div className="mt-5 rounded-2xl border border-cik-line bg-cik-surface-2 p-5">
                <p className="cik-callout font-semibold text-cik-text">{activeChallenge.prompt}</p>

                {!currentLocked ? (
                  <div className="mt-4 flex flex-col gap-3">
                    <p
                      data-testid="daily-triple-live-value"
                      className="cik-title-2 cik-tabular text-center text-cik-cta"
                    >
                      {liveFormatted}
                    </p>

                    <input
                      type="range"
                      min={minVal}
                      max={maxVal}
                      step={stepVal}
                      value={sliderValue}
                      aria-label={activeChallenge.prompt}
                      data-testid="daily-triple-slider"
                      onChange={(e) =>
                        setSliderValue(clampStep(Number(e.target.value), minVal, maxVal, stepVal))
                      }
                      className="h-11 w-full cursor-pointer accent-cik-cta"
                    />

                    <div className="flex items-center justify-between text-cik-text-2">
                      <span className="cik-footnote cik-tabular">{minFormatted}</span>
                      <span className="cik-footnote cik-tabular">{maxFormatted}</span>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.96 }}
                      transition={pressTransition(reduced)}
                      onClick={handleLockCurrent}
                      data-testid="daily-triple-lock-btn"
                      className="cik-headline mx-auto mt-2 inline-flex min-h-12 min-w-[200px] items-center justify-center rounded-xl bg-cik-cta px-6 text-cik-on-cta shadow-sm transition hover:bg-cik-cta-pressed"
                    >
                      {copy.lockGuess}
                    </motion.button>
                  </div>
                ) : (
                  <motion.div
                    initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={reduced ? { duration: 0.15 } : motionSpring.reveal}
                    className="mt-3 flex flex-col gap-3"
                  >
                    <div
                      className={`rounded-xl border p-4 ${
                        currentLocked.accuracyPct >= 55
                          ? 'border-cik-mint-text/20 bg-cik-mint text-cik-mint-text'
                          : 'border-cik-rose-text/20 bg-cik-rose text-cik-rose-text'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="cik-headline inline-flex items-center gap-1.5">
                          <span>{currentLocked.emoji}</span>
                          <span>{copy.accuracyLabel(currentLocked.accuracyPct)}</span>
                        </span>
                        <span className="cik-caption-1 cik-tabular rounded-xl bg-cik-butter px-2.5 py-0.5 text-cik-butter-text">
                          +{currentLocked.accuracyPct >= 82 ? 20 : currentLocked.accuracyPct >= 55 ? 15 : 10} XP
                        </span>
                      </div>
                      <p className="cik-footnote mt-1.5">
                        {copy.actualLabel}:{' '}
                        <strong className="cik-tabular">
                          {formatValueWithUnit(currentLocked.correctValue, activeChallenge.unit, langCode)}
                        </strong>{' '}
                        · {copy.yourGuessLabel}:{' '}
                        <strong className="cik-tabular">
                          {formatValueWithUnit(currentLocked.guess, activeChallenge.unit, langCode)}
                        </strong>
                      </p>
                      {activeContent.deepDiveDetail && (
                        <p className="cik-footnote mt-2 opacity-90">{activeContent.deepDiveDetail}</p>
                      )}
                    </div>

                    <GuessBellCurve
                      slug={currentLocked.slug}
                      min={minVal}
                      max={maxVal}
                      unit={activeChallenge.unit}
                      userGuess={currentLocked.guess}
                      correctValue={currentLocked.correctValue}
                      lang={langCode}
                    />

                    <motion.button
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.96 }}
                      transition={pressTransition(reduced)}
                      onClick={handleAdvance}
                      data-testid="daily-triple-next-btn"
                      className="cik-headline inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-cik-cta px-6 text-cik-on-cta shadow-sm hover:bg-cik-cta-pressed"
                    >
                      <span>{stepIdx + 1 < facts.length ? copy.nextStep : copy.seeSummary}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </motion.button>
                  </motion.div>
                )}
              </div>
            </motion.section>
          ) : (
            <motion.section
              data-testid="daily-triple-summary"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0.15 : 0.3 }}
              className="flex flex-col gap-4 rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cik-line bg-cik-surface-2 p-5">
                <div>
                  <p className="cik-caption-1 text-cik-text-2">{copy.intuitionLabel}</p>
                  <p
                    data-testid="daily-triple-final-score"
                    className="cik-large-title cik-tabular mt-0.5 text-cik-cta"
                  >
                    {langCode === 'tr' ? `%${finalScore}` : `${finalScore}%`}
                  </p>
                  {avgIntuition !== null && (
                    <p className="cik-caption-2 mt-1 text-cik-text-2">
                      {copy.communityAvgLabel(avgIntuition)}
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2">
                  <div className="text-3xl tracking-widest" aria-label={finalEmojis.join('')}>
                    {finalEmojis.join('')}
                  </div>
                  <span className="cik-caption-2 inline-flex items-center gap-1 rounded-xl bg-cik-butter px-2.5 py-1 text-cik-butter-text">
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{copy.streakLabel(Math.max(1, streak))}</span>
                  </span>
                </div>
              </div>

              {/* 3-card breakdown */}
              {syncFailed && (
                <div
                  role="alert"
                  data-testid="daily-triple-save-warning"
                  className="cik-caption-1 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cik-rose px-3.5 py-2.5 text-cik-rose-text"
                >
                  <span>
                    {langCode === 'tr'
                      ? 'Skorun bu cihaza kaydedildi ancak sunucuya gönderilemedi.'
                      : 'Saved on this device, but could not sync to the server.'}
                  </span>
                  <button
                    type="button"
                    disabled={retryingSync}
                    data-testid="daily-triple-retry-btn"
                    onClick={() => void syncTripleToServer(completedSteps)}
                    className="cik-caption-2 inline-flex min-h-8 items-center rounded-pill border border-cik-line bg-cik-surface px-3 text-cik-text disabled:opacity-60"
                  >
                    {retryingSync
                      ? langCode === 'tr'
                        ? 'Deneniyor...'
                        : 'Retrying...'
                      : langCode === 'tr'
                        ? 'Tekrar dene'
                        : 'Retry'}
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-2.5">
                {completedSteps.map((step, idx) => {
                  const fact = facts[idx];
                  if (!fact) return null;
                  const content = resolveFactContent(fact, langCode, factTranslations);
                  const challenge = content.guessChallenge;
                  return (
                    <div
                      key={step.factId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-cik-line bg-cik-surface-2 p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="cik-footnote truncate font-semibold text-cik-text">
                          {step.emoji} {content.title}
                        </p>
                        <p className="cik-caption-2 cik-tabular mt-0.5 text-cik-text-2">
                          {copy.yourGuessLabel}:{' '}
                          {formatValueWithUnit(step.guess, challenge?.unit, langCode)} ·{' '}
                          {copy.actualLabel}:{' '}
                          <strong>
                            {formatValueWithUnit(step.correctValue, challenge?.unit, langCode)}
                          </strong>
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="cik-caption-1 cik-tabular rounded-xl bg-cik-cta/10 px-2.5 py-1 font-bold text-cik-cta">
                          {langCode === 'tr' ? `%${step.accuracyPct}` : `${step.accuracyPct}%`}
                        </span>
                        <Link
                          href={getFactUrl(fact, baseLang)}
                          className="cik-caption-2 inline-flex min-h-9 items-center rounded-xl border border-cik-line bg-cik-surface px-2.5 text-cik-text hover:border-cik-cta"
                        >
                          {copy.readFact}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Spoiler-free share preview & 1-click Story actions */}
              <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4">
                <p
                  data-testid="daily-triple-share-preview"
                  className="cik-footnote select-all rounded-xl bg-cik-surface px-3 py-2 font-mono text-cik-text"
                >
                  {shareText}
                </p>

                <button
                  type="button"
                  disabled={storyBusy}
                  data-testid="daily-triple-story-btn"
                  onClick={() => void handleShareStoryCard()}
                  className="cik-footnote mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cik-cta px-4 font-bold text-cik-on-cta shadow-sm hover:bg-cik-cta-pressed disabled:opacity-60"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {storyBusy
                      ? langCode === 'tr'
                        ? '9:16 Story hazırlanıyor...'
                        : 'Preparing 9:16 Story...'
                      : langCode === 'tr'
                        ? '9:16 Story Paylaş / İndir'
                        : 'Share / Download 9:16 Story'}
                  </span>
                </button>
                {storyMsg && (
                  <p className="mt-2 text-center text-xs font-bold text-cik-mint-text">
                    {storyMsg}
                  </p>
                )}

                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <button
                    type="button"
                    data-testid="daily-triple-copy-btn"
                    onClick={() => void handleCopy()}
                    className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 text-cik-text hover:border-cik-cta"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{copied ? copy.copiedBtn : copy.copyBtn}</span>
                  </button>

                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-mint px-3 text-cik-mint-text"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>

                  <a
                    href={xUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-text px-3 text-cik-bg"
                  >
                    <span>X</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleWebShare()}
                    className="cik-footnote inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 text-cik-text hover:border-cik-cta"
                  >
                    <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{copy.shareBtn}</span>
                  </button>
                </div>
              </div>

              {/* Next UTC puzzle countdown */}
              <div className="flex items-center justify-center gap-2 text-cik-text-2">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="cik-footnote cik-tabular">
                  {copy.nextPuzzleIn}: <strong>{countdown}</strong>
                </span>
              </div>

              <AdSlot variant="result-banner" lang={baseLang} />
            </motion.section>
          )}
    </>
  );

  if (embedded) {
    return (
      <section
        id="daily-triple-section"
        dir={dir}
        data-testid="daily-triple-game"
        className="space-y-4"
      >
        {bodyContent}
      </section>
    );
  }

  return (
    <div className="flex min-h-[100dvh] w-full bg-cik-bg text-cik-text">
      <DesktopLeftNav
        activeRoute="daily"
        activeTab="quiz"
        lang={baseLang}
        uiLang={langCode}
        darkMode={sidebarMem.darkMode}
        showQuizDot={false}
        xp={sidebarMem.xp}
        streakDays={sidebarMem.streakDays}
        streakFreezes={sidebarMem.streakFreezes}
        accountLabel={sidebarMem.nickname}
      />

      <main
        dir={dir}
        data-testid="daily-triple-game"
        className="min-w-0 flex-1 bg-cik-bg text-cik-text"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
          {/* Top bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={feedHref}
              className="cik-footnote inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3.5 text-cik-text shadow-sm transition hover:border-cik-cta lg:hidden"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.backToFeed}</span>
            </Link>

            <div className="flex items-center gap-2 lg:ml-auto">
              {streak > 0 && (
                <span
                  data-testid="daily-triple-streak"
                  className="cik-caption-1 cik-tabular inline-flex items-center gap-1 rounded-xl border border-cik-butter-text/20 bg-cik-butter px-3 py-1 text-cik-butter-text shadow-sm"
                >
                  <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.streakLabel(streak)}</span>
                </span>
              )}
              <span className="cik-caption-1 cik-tabular rounded-xl bg-cik-cta/10 px-3 py-1 font-bold text-cik-cta">
                #{puzzleNumber} · {initialDate}
              </span>
            </div>
          </div>

          {bodyContent}
        </div>
      </main>
    </div>
  );
}
