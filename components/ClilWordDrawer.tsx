'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { BookmarkPlus, Check, Sparkles, Volume2, X } from 'lucide-react';
import { useModalSurface } from '@/components/cikartma/useModalSurface';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getLangDirProps } from '@/lib/locale';
import { motionTiming } from '@/lib/motion';
import { getOrCreateDeviceId, trackEvent } from '@/lib/telemetry';
import type { VocabularyCard } from '@/types/vocabulary';
import { motionVideoUrl, staticPosterUrl } from '@/utils/cardMediaUrl';
import { vibrateTap } from '@/utils/haptics';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import {
  isVocabWordSaved,
  toggleSaveVocabularyCard,
  type SpeakVocabularyHandlers,
} from '@/utils/vocabNotebook';

export const SRS_QUEUE_STORAGE_KEY = 'scrolly_srs_queue_v1';
export const SRS_UPDATED_EVENT = 'scrolly-srs-updated';

export interface LocalSrsQueueEntry {
  itemType: 'fact' | 'vocab';
  itemId: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
}

let activeBcp47SpeechTimer: ReturnType<typeof setTimeout> | null = null;

export function speakTextBcp47(
  text: string,
  bcp47: string,
  rate = 1,
  handlers?: SpeakVocabularyHandlers
): boolean {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    handlers?.onError?.();
    return false;
  }

  try {
    if (activeBcp47SpeechTimer) {
      clearTimeout(activeBcp47SpeechTimer);
      activeBcp47SpeechTimer = null;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const cleanLocale = (bcp47 || 'en-US').trim();
    utterance.lang = cleanLocale;
    utterance.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const prefix = cleanLocale.split('-')[0]?.toLowerCase() ?? 'en';
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === cleanLocale.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`)) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    let finished = false;
    const finishCleanly = () => {
      if (finished) return;
      finished = true;
      if (activeBcp47SpeechTimer) {
        clearTimeout(activeBcp47SpeechTimer);
        activeBcp47SpeechTimer = null;
      }
      handlers?.onEnd?.();
    };

    utterance.onstart = () => handlers?.onStart?.();
    utterance.onend = finishCleanly;
    utterance.onerror = (event) => {
      if (finished) return;
      finished = true;
      if (activeBcp47SpeechTimer) {
        clearTimeout(activeBcp47SpeechTimer);
        activeBcp47SpeechTimer = null;
      }
      const errCode = (event as { error?: string }).error;
      if (errCode === 'interrupted' || errCode === 'canceled') {
        handlers?.onEnd?.();
      } else {
        handlers?.onError?.();
      }
    };

    handlers?.onStart?.();
    const estimatedMs = Math.max(1600, Math.round((text.length * 100) / Math.max(0.5, rate)));
    activeBcp47SpeechTimer = setTimeout(finishCleanly, estimatedMs);
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    handlers?.onError?.();
    return false;
  }
}

export function queueVocabSrsItem(
  itemId: string,
  quality: number,
  options?: {
    uiLang?: EnabledLanguageCode | string;
    onSyncError?: () => void;
  }
): LocalSrsQueueEntry | null {
  const cleanId = itemId.trim();
  if (!cleanId || typeof window === 'undefined') return null;

  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let entries: LocalSrsQueueEntry[] = [];
  try {
    const raw = window.localStorage.getItem(SRS_QUEUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) entries = parsed as LocalSrsQueueEntry[];
    }
  } catch {
    entries = [];
  }

  const existingIdx = entries.findIndex(
    (entry) => entry && entry.itemId === cleanId && (entry.itemType === 'vocab' || String(entry.itemType) === 'vocabulary')
  );
  const existing = existingIdx >= 0 ? entries[existingIdx] : null;
  let ef = existing ? Number(existing.easeFactor || 2.5) : 2.5;
  let reps = existing ? Number(existing.repetitions || 0) : 0;
  let interval = existing ? Number(existing.intervalDays || 1) : 1;

  if (q < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 3;
    else if (reps === 2) interval = 7;
    else interval = Math.max(1, Math.round(interval * ef));
    reps += 1;
  }

  ef = Math.max(1.3, Number((ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)));
  const nowIso = new Date().toISOString();
  const nextReviewAt = new Date(
    q < 3 ? Date.now() : Date.now() + interval * 24 * 60 * 60 * 1000
  ).toISOString();

  const updated: LocalSrsQueueEntry = {
    itemType: 'vocab',
    itemId: cleanId,
    easeFactor: ef,
    intervalDays: interval,
    repetitions: reps,
    nextReviewAt,
    lastReviewedAt: nowIso,
  };

  if (existingIdx >= 0) {
    entries[existingIdx] = updated;
  } else {
    entries.unshift(updated);
  }

  try {
    window.localStorage.setItem(SRS_QUEUE_STORAGE_KEY, JSON.stringify(entries.slice(0, 250)));
    window.dispatchEvent(new CustomEvent(SRS_UPDATED_EVENT, { detail: updated }));
  } catch {
    // Ignore storage quota errors
  }

  const deviceId = getOrCreateDeviceId();
  if (deviceId && deviceId !== 'server') {
    const resolvedLang = normalizeEnabledLanguage(options?.uiLang) ?? 'tr';
    const warnText =
      resolvedLang === 'en'
        ? 'Saved locally, but SRS cloud sync failed. Please try again later.'
        : 'Yerel olarak kaydedildi ancak SRS sunucu eşitlemesi başarısız oldu.';
    void fetch('/api/srs', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId,
        itemType: 'vocab',
        itemId: cleanId,
        quality: q,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          options?.onSyncError?.();
          window.dispatchEvent(new CustomEvent('scrolly-toast', { detail: { text: warnText } }));
        }
      })
      .catch(() => {
        options?.onSyncError?.();
        window.dispatchEvent(new CustomEvent('scrolly-toast', { detail: { text: warnText } }));
      });
  }

  return updated;
}

export function highlightTargetWordInSentence(
  sentence: string,
  word: string,
  highlightClassName = 'font-extrabold text-cik-butter underline decoration-cik-butter/70 underline-offset-4'
): React.ReactNode {
  const cleanWord = word.trim();
  if (!cleanWord || !sentence) return sentence;
  const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isAsciiWord = /^[\x20-\x7E]+$/.test(cleanWord);
  const regex = isAsciiWord
    ? new RegExp(`(\\b${escaped}[a-z]*\\b)`, 'gi')
    : new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(regex);
  if (parts.length <= 1) return sentence;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <strong key={idx} className={highlightClassName}>
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export interface ClilMatch {
  word: string;
  matchedText: string;
  start: number;
  end: number;
  card: VocabularyCard;
}

function isNonSpacedScriptWord(word: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/.test(word);
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return !/[\p{L}\p{N}_]/u.test(ch);
}

export function findClilMatches(
  text: string,
  vocabPool: VocabularyCard[],
  maxMatches = 6
): ClilMatch[] {
  if (!text || !Array.isArray(vocabPool) || vocabPool.length === 0) return [];

  const uniqueCards = new Map<string, VocabularyCard>();
  for (const card of vocabPool) {
    const clean = card?.word?.trim();
    if (!clean) continue;
    if (!isNonSpacedScriptWord(clean) && clean.length < 3) continue;
    const key = clean.toLowerCase();
    if (!uniqueCards.has(key)) {
      uniqueCards.set(key, card);
    }
  }

  if (uniqueCards.size === 0) return [];

  const sortedCards = Array.from(uniqueCards.values())
    .sort((a, b) => b.word.trim().length - a.word.trim().length)
    .slice(0, 150);

  const rawMatches: ClilMatch[] = [];
  const lowerText = text.toLowerCase();

  for (const card of sortedCards) {
    const word = card.word.trim();
    const wordLower = word.toLowerCase();
    const nonSpaced = isNonSpacedScriptWord(word);

    if (nonSpaced) {
      const idx = lowerText.indexOf(wordLower);
      if (idx >= 0) {
        rawMatches.push({
          word,
          matchedText: text.slice(idx, idx + word.length),
          start: idx,
          end: idx + word.length,
          card,
        });
      }
      continue;
    }

    let searchFrom = 0;
    while (searchFrom < lowerText.length) {
      const idx = lowerText.indexOf(wordLower, searchFrom);
      if (idx < 0) break;
      const before = idx > 0 ? text[idx - 1] : undefined;
      const after = idx + word.length < text.length ? text[idx + word.length] : undefined;
      if (isWordBoundaryChar(before) && isWordBoundaryChar(after)) {
        rawMatches.push({
          word,
          matchedText: text.slice(idx, idx + word.length),
          start: idx,
          end: idx + word.length,
          card,
        });
        break;
      }
      searchFrom = idx + 1;
    }
  }

  rawMatches.sort((a, b) => a.start - b.start || b.matchedText.length - a.matchedText.length);

  const picked: ClilMatch[] = [];
  const usedWords = new Set<string>();
  let cursorEnd = -1;

  for (const m of rawMatches) {
    const key = m.word.toLowerCase();
    if (m.start < cursorEnd || usedWords.has(key)) continue;
    picked.push(m);
    usedWords.add(key);
    cursorEnd = m.end;
    if (picked.length >= maxMatches) break;
  }

  return picked;
}

interface ClilDrawerCopy {
  normalSpeed: string;
  slowSpeed: string;
  addSrsSave: string;
  addedSrsSaved: string;
  exampleLabel: string;
  nuanceLabel: string;
  closeLabel: string;
  noAudio: string;
  srsToast: string;
}

const CLIL_COPY: Record<EnabledLanguageCode, ClilDrawerCopy> = {
  tr: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Yavaş',
    addSrsSave: "SRS'e Ekle / Kaydet",
    addedSrsSaved: 'Kaydedildi & SRS Kuyruğunda ✓',
    exampleLabel: 'Bağlam Cümlesi',
    nuanceLabel: 'Kullanım İpucu',
    closeLabel: 'Kapat',
    noAudio: 'Tarayıcı ses sentezi kullanılamıyor.',
    srsToast: 'Kelime kaydedildi ve SRS tekrarına eklendi ✓',
  },
  en: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Slow',
    addSrsSave: 'Add to SRS / Save',
    addedSrsSaved: 'Saved & Queued in SRS ✓',
    exampleLabel: 'Context Sentence',
    nuanceLabel: 'Usage Nuance',
    closeLabel: 'Close',
    noAudio: 'Speech synthesis unavailable in this browser.',
    srsToast: 'Word saved & queued for SRS review ✓',
  },
  es: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Lento',
    addSrsSave: 'Añadir a SRS / Guardar',
    addedSrsSaved: 'Guardado en SRS ✓',
    exampleLabel: 'Frase de contexto',
    nuanceLabel: 'Matiz de uso',
    closeLabel: 'Cerrar',
    noAudio: 'Síntesis de voz no disponible.',
    srsToast: 'Palabra guardada y añadida a SRS ✓',
  },
  de: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Langsam',
    addSrsSave: 'Zu SRS / Speichern',
    addedSrsSaved: 'Gespeichert & in SRS ✓',
    exampleLabel: 'Beispielsatz',
    nuanceLabel: 'Nutzungshinweis',
    closeLabel: 'Schließen',
    noAudio: 'Sprachausgabe nicht verfügbar.',
    srsToast: 'Gespeichert und zu SRS hinzugefügt ✓',
  },
  fr: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Lent',
    addSrsSave: 'Ajouter SRS / Enregistrer',
    addedSrsSaved: 'Enregistré dans SRS ✓',
    exampleLabel: 'Phrase en contexte',
    nuanceLabel: "Nuance d'usage",
    closeLabel: 'Fermer',
    noAudio: 'Synthèse vocale indisponible.',
    srsToast: 'Mot enregistré et ajouté au SRS ✓',
  },
  it: {
    normalSpeed: '1.0x Normale',
    slowSpeed: '0.7x Lento',
    addSrsSave: 'Aggiungi a SRS / Salva',
    addedSrsSaved: 'Salvato in SRS ✓',
    exampleLabel: 'Frase di esempio',
    nuanceLabel: "Nota d'uso",
    closeLabel: 'Chiudi',
    noAudio: 'Sintesi vocale non disponibile.',
    srsToast: 'Parola salvata e aggiunta a SRS ✓',
  },
  pt: {
    normalSpeed: '1.0x Normal',
    slowSpeed: '0.7x Lento',
    addSrsSave: 'Adicionar SRS / Salvar',
    addedSrsSaved: 'Salvo no SRS ✓',
    exampleLabel: 'Frase de exemplo',
    nuanceLabel: 'Nuance de uso',
    closeLabel: 'Fechar',
    noAudio: 'Síntese de voz indisponível.',
    srsToast: 'Palavra salva e adicionada ao SRS ✓',
  },
  ja: {
    normalSpeed: '1.0x 標準',
    slowSpeed: '0.7x ゆっくり',
    addSrsSave: 'SRSに追加 / 保存',
    addedSrsSaved: '保存・SRS登録済み ✓',
    exampleLabel: '例文',
    nuanceLabel: 'ニュアンス',
    closeLabel: '閉じる',
    noAudio: '音声合成を利用できません。',
    srsToast: '単語を保存しSRSに追加しました ✓',
  },
  ko: {
    normalSpeed: '1.0x 보통',
    slowSpeed: '0.7x 느리게',
    addSrsSave: 'SRS 추가 / 저장',
    addedSrsSaved: '저장 및 SRS 대기열 추가 ✓',
    exampleLabel: '예문',
    nuanceLabel: '사용 뉘앙스',
    closeLabel: '닫기',
    noAudio: '음성 합성을 사용할 수 없습니다.',
    srsToast: '단어가 저장되고 SRS에 추가되었습니다 ✓',
  },
  ar: {
    normalSpeed: '1.0x عادي',
    slowSpeed: '0.7x بطيء',
    addSrsSave: 'أضف إلى SRS / احفظ',
    addedSrsSaved: 'تم الحفظ في SRS ✓',
    exampleLabel: 'جملة في السياق',
    nuanceLabel: 'ملاحظة استخدام',
    closeLabel: 'إغلاق',
    noAudio: 'النطق الصوتي غير متاح في هذا المتصفح.',
    srsToast: 'تم حفظ الكلمة وإضافتها إلى SRS ✓',
  },
  ru: {
    normalSpeed: '1.0x Обычн.',
    slowSpeed: '0.7x Медл.',
    addSrsSave: 'В SRS / Сохранить',
    addedSrsSaved: 'Сохранено в SRS ✓',
    exampleLabel: 'Пример в контексте',
    nuanceLabel: 'Нюанс употребления',
    closeLabel: 'Закрыть',
    noAudio: 'Синтез речи недоступен.',
    srsToast: 'Слово сохранено и добавлено в SRS ✓',
  },
  zh: {
    normalSpeed: '1.0x 常速',
    slowSpeed: '0.7x 慢速',
    addSrsSave: '加入 SRS / 收藏',
    addedSrsSaved: '已收藏并加入 SRS ✓',
    exampleLabel: '语境例句',
    nuanceLabel: '用法提示',
    closeLabel: '关闭',
    noAudio: '当前浏览器不支持语音朗读。',
    srsToast: '已收藏并加入 SRS 复习队列 ✓',
  },
};

export interface ClilWordDrawerProps {
  card: VocabularyCard | null;
  open?: boolean;
  uiLang?: EnabledLanguageCode | string;
  nativeLang?: EnabledLanguageCode | string;
  onClose: () => void;
  onSaved?: (card: VocabularyCard, saved: boolean) => void;
  onAddedToSrs?: (card: VocabularyCard) => void;
}

export function ClilWordDrawer({
  card,
  open,
  uiLang = 'tr',
  nativeLang,
  onClose,
  onSaved,
  onAddedToSrs,
}: ClilWordDrawerProps) {
  const reduced = useReducedMotion() === true;
  const resolvedUiLang = normalizeEnabledLanguage(uiLang) ?? 'tr';
  const copy = CLIL_COPY[resolvedUiLang] ?? CLIL_COPY.en;
  const isOpen = (open ?? true) && Boolean(card);
  const [mounted, setMounted] = useState(false);

  const [saved, setSaved] = useState(false);
  const [srsAdded, setSrsAdded] = useState(false);
  const [srsSyncFailed, setSrsSyncFailed] = useState(false);
  const [playingRate, setPlayingRate] = useState<'normal' | 'slow' | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const { panelRef, layerRef } = useModalSurface(mounted && isOpen, onClose);

  useEffect(() => {
    if (!card) return;
    setSaved(isVocabWordSaved(card.word));
    setSrsAdded(false);
    setSrsSyncFailed(false);
    setPlayingRate(null);
    setVideoFailed(false);
    setImgFailed(false);
  }, [card]);

  useEffect(() => {
    if (!isOpen) return;
    const onCloseOverlays = () => onClose();
    window.addEventListener('scrolly-close-card-overlays', onCloseOverlays);
    window.addEventListener('scrolly-collapse-active-drawer', onCloseOverlays);
    return () => {
      window.removeEventListener('scrolly-close-card-overlays', onCloseOverlays);
      window.removeEventListener('scrolly-collapse-active-drawer', onCloseOverlays);
    };
  }, [isOpen, onClose]);

  const targetMeta = useMemo(
    () => getLanguageMeta(card?.targetLang || 'en'),
    [card?.targetLang]
  );
  const nativeCode = normalizeEnabledLanguage(nativeLang || card?.nativeLang || resolvedUiLang) ?? resolvedUiLang;
  const targetCode = (targetMeta?.code || card?.targetLang || 'en').toUpperCase();
  const targetLangProps = useMemo(
    () => getLangDirProps(card?.targetLang, 'en'),
    [card?.targetLang]
  );
  const nativeLangProps = useMemo(
    () => getLangDirProps(nativeCode, resolvedUiLang),
    [nativeCode, resolvedUiLang]
  );
  const englishLangProps = useMemo(() => getLangDirProps('en'), []);
  const phonetic = formatPhoneticForDisplay(card?.phonetic);

  const mp4Src = useMemo(() => {
    if (!card || videoFailed) return null;
    if (card.mediaMp4Url?.startsWith('https://')) return card.mediaMp4Url;
    if (card.gifUrl && /\.(?:mp4|webm)(?:$|[?#])/i.test(card.gifUrl)) return card.gifUrl;
    return motionVideoUrl(card.gifUrl, card.mediaType);
  }, [card, videoFailed]);

  const posterSrc = useMemo(() => {
    if (!card) return null;
    return card.mediaPosterUrl || card.posterUrl || staticPosterUrl(card.gifUrl, card.posterUrl);
  }, [card]);

  const imageSrc = useMemo(() => {
    if (!card || imgFailed) return null;
    if (card.gifUrl && !/\.(?:mp4|webm)(?:$|[?#])/i.test(card.gifUrl)) return card.gifUrl;
    return posterSrc;
  }, [card, imgFailed, posterSrc]);

  const handleSpeak = useCallback(
    (mode: 'normal' | 'slow') => {
      if (!card) return;
      vibrateTap(12);
      const bcp47 = targetMeta?.bcp47 ?? 'en-US';
      const rate = mode === 'slow' ? 0.7 : 1.0;
      const ok = speakTextBcp47(card.word, bcp47, rate, {
        onStart: () => setPlayingRate(mode),
        onEnd: () => setPlayingRate((curr) => (curr === mode ? null : curr)),
        onError: () => {
          setPlayingRate(null);
          window.dispatchEvent(new CustomEvent('scrolly-toast', { detail: { text: copy.noAudio } }));
        },
      });
      if (!ok) {
        setPlayingRate(null);
      }
    },
    [card, copy.noAudio, targetMeta?.bcp47]
  );

  const handleSaveAndSrs = useCallback(() => {
    if (!card) return;
    vibrateTap(18);
    if (!isVocabWordSaved(card.word)) {
      const res = toggleSaveVocabularyCard(card);
      setSaved(res.saved);
      onSaved?.(card, res.saved);
    } else {
      setSaved(true);
    }
    setSrsSyncFailed(false);
    queueVocabSrsItem(card.id, 3, {
      uiLang: resolvedUiLang,
      onSyncError: () => setSrsSyncFailed(true),
    });
    setSrsAdded(true);
    onAddedToSrs?.(card);
    void trackEvent(card.id, 'vocabulary', 'save', {
      surface: 'clil_drawer',
      word: card.word,
      srs_queued: true,
    });
    window.dispatchEvent(new CustomEvent('scrolly-toast', { detail: { text: copy.srsToast } }));
  }, [card, copy.srsToast, onAddedToSrs, onSaved, resolvedUiLang]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && card ? (
        <div
          ref={layerRef}
          role="presentation"
          data-cik-layer="clil-drawer"
          className="fixed inset-0 z-sheet flex items-end justify-center"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduced ? motionTiming.reducedFade : motionTiming.cardFade}
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
            aria-hidden="true"
          />

          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={card.word}
            tabIndex={-1}
            data-testid="clil-word-drawer"
            initial={reduced ? { opacity: 0 } : { y: '100%' }}
            animate={reduced ? { opacity: 1 } : { y: 0 }}
            exit={reduced ? { opacity: 0 } : { y: '100%' }}
            transition={reduced ? motionTiming.reducedFade : { type: 'spring', damping: 28, stiffness: 320 }}
            data-scroll-contain="true"
            onClick={(event) => event.stopPropagation()}
            className="relative z-10 max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-y-contain rounded-t-sheet border-t border-cik-line bg-cik-bg-elevated p-4 pb-[calc(env(safe-area-inset-bottom)+20px)] text-cik-text shadow-e3 outline-none"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-pill bg-cik-line" aria-hidden="true" />

            {/* Compact Media Stage */}
            {(mp4Src || imageSrc) ? (
              <div className="relative mb-3 h-36 w-full overflow-hidden rounded-cik-md bg-black">
                {mp4Src ? (
                  <video
                    src={mp4Src}
                    poster={posterSrc || undefined}
                    autoPlay
                    muted
                    loop
                    playsInline
                    onError={() => setVideoFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : imageSrc ? (
                  <img
                    src={imageSrc}
                    alt={card.word}
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : null}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent"
                />
                <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-xs font-bold text-white">
                  <span className="rounded-pill bg-black/55 px-2.5 py-0.5 backdrop-blur-md">
                    {nativeCode.toUpperCase()} → {targetCode} · {(card.cefrLevel || 'B2').toUpperCase()}
                  </span>
                  {card.examTags?.[0] ? (
                    <span className="rounded-pill bg-cik-cta px-2.5 py-0.5 text-cik-on-cta">
                      {card.examTags[0]}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface-2 px-2.5 py-0.5 text-xs font-extrabold text-cik-text-2">
                  <Sparkles className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                  <span>
                    {nativeCode.toUpperCase()} → {targetCode} · {(card.cefrLevel || 'B2').toUpperCase()}
                  </span>
                </span>
                {card.examTags?.[0] ? (
                  <span className="rounded-pill bg-cik-butter px-2.5 py-0.5 text-xs font-bold text-cik-butter-text">
                    {card.examTags[0]}
                  </span>
                ) : null}
              </div>
            )}

            {/* Header Row: Word + Close */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3
                  {...targetLangProps}
                  className="font-display text-2xl font-extrabold leading-tight text-cik-text"
                >
                  {card.word}
                </h3>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-cik-text-2">
                  {phonetic ? (
                    <span data-phonetic="true" className="font-mono">
                      {phonetic}
                    </span>
                  ) : null}
                  {card.romanization ? (
                    <span className="rounded-pill bg-cik-surface-2 px-2 py-0.5 font-semibold">
                      {card.romanization}
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                aria-label={copy.closeLabel}
                onClick={onClose}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cik-line bg-cik-surface text-cik-text hover:bg-cik-pink"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* 1.0x & 0.7x TTS Controls */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="clil-tts-normal-btn"
                aria-busy={playingRate === 'normal'}
                onClick={() => handleSpeak('normal')}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill px-3.5 py-1.5 text-xs font-extrabold transition ${
                  playingRate === 'normal'
                    ? 'animate-pulse bg-cik-cta text-cik-on-cta ring-2 ring-cik-focus'
                    : 'bg-cik-cta text-cik-on-cta hover:brightness-105'
                }`}
              >
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.normalSpeed}</span>
              </button>
              <button
                type="button"
                data-testid="clil-tts-slow-btn"
                aria-busy={playingRate === 'slow'}
                onClick={() => handleSpeak('slow')}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill border px-3.5 py-1.5 text-xs font-extrabold transition ${
                  playingRate === 'slow'
                    ? 'animate-pulse border-cik-cta bg-cik-pink text-cik-cta ring-2 ring-cik-focus'
                    : 'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-pink'
                }`}
              >
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.slowSpeed}</span>
              </button>
            </div>

            {/* Native Meaning & Nuance */}
            <div className="mt-3 rounded-cik-md border border-cik-line bg-cik-surface-2 p-3">
              <p {...nativeLangProps} className="text-base font-extrabold text-cik-text">{card.meaningTr}</p>
              {card.definitionEn && card.definitionEn !== card.meaningTr ? (
                <p {...englishLangProps} className="mt-0.5 text-xs text-cik-text-2">{card.definitionEn}</p>
              ) : null}

              {card.exampleEn ? (
                <div className="mt-2.5 border-t border-cik-line pt-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-cik-text-2">
                    {copy.exampleLabel}
                  </span>
                  <p {...targetLangProps} className="mt-0.5 text-sm font-semibold text-cik-text">
                    {highlightTargetWordInSentence(
                      card.exampleEn,
                      card.word,
                      'font-extrabold text-cik-cta underline decoration-cik-cta/60 underline-offset-2'
                    )}
                  </p>
                  {card.exampleTr ? (
                    <p {...nativeLangProps} className="mt-0.5 text-xs text-cik-text-2">{card.exampleTr}</p>
                  ) : null}
                </div>
              ) : null}

              {card.nuanceNative ? (
                <div className="mt-2.5 rounded-cik-sm bg-cik-butter/85 px-2.5 py-1.5 text-xs font-semibold text-cik-butter-text">
                  <span className="font-extrabold">{copy.nuanceLabel}: </span>
                  <span {...nativeLangProps}>{card.nuanceNative}</span>
                </div>
              ) : null}
            </div>

            {/* 1-Tap SRS Save CTA */}
            {srsSyncFailed && (
              <div
                role="alert"
                data-testid="clil-srs-sync-warning"
                className="mt-3 rounded-cik-sm bg-cik-butter px-3 py-2 text-xs font-semibold text-cik-butter-text"
              >
                {resolvedUiLang === 'en'
                  ? 'Saved on this device, but cloud SRS sync failed. Tap again to retry.'
                  : 'Bu cihaza kaydedildi ancak sunucu SRS eşitlemesi başarısız oldu. Tekrar denemek için dokun.'}
              </div>
            )}
            <button
              type="button"
              data-testid="clil-srs-save-btn"
              onClick={handleSaveAndSrs}
              className={`mt-3.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-pill px-4 py-2.5 text-sm font-extrabold transition ${
                srsAdded || saved
                  ? 'bg-cik-mint text-cik-mint-text'
                  : 'bg-cik-cta text-cik-on-cta shadow-e1 hover:brightness-105'
              }`}
            >
              {srsAdded || saved ? (
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{srsAdded || saved ? copy.addedSrsSaved : copy.addSrsSave}</span>
            </button>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

export interface ClilHighlightTextProps {
  text: string;
  vocabPool: VocabularyCard[];
  uiLang?: EnabledLanguageCode | string;
  className?: string;
  highlightClassName?: string;
  onSelectWord?: (card: VocabularyCard) => void;
  enableInternalDrawer?: boolean;
}

export function ClilHighlightText({
  text,
  vocabPool,
  uiLang = 'tr',
  className = '',
  highlightClassName = '',
  onSelectWord,
  enableInternalDrawer,
}: ClilHighlightTextProps) {
  const [selectedCard, setSelectedCard] = useState<VocabularyCard | null>(null);
  const useInternalDrawer = enableInternalDrawer ?? !onSelectWord;

  const matches = useMemo(() => findClilMatches(text, vocabPool), [text, vocabPool]);

  const segments = useMemo(() => {
    if (matches.length === 0) return null;
    const nodes: Array<{ type: 'text'; value: string } | { type: 'match'; match: ClilMatch }> = [];
    let cursor = 0;
    for (const match of matches) {
      if (match.start > cursor) {
        nodes.push({ type: 'text', value: text.slice(cursor, match.start) });
      }
      nodes.push({ type: 'match', match });
      cursor = match.end;
    }
    if (cursor < text.length) {
      nodes.push({ type: 'text', value: text.slice(cursor) });
    }
    return nodes;
  }, [matches, text]);

  return (
    <>
      <span className={className}>
        {!segments
          ? text
          : segments.map((seg, idx) =>
              seg.type === 'text' ? (
                <React.Fragment key={`t-${idx}`}>{seg.value}</React.Fragment>
              ) : (
                <button
                  key={`m-${seg.match.card.id}-${idx}`}
                  type="button"
                  data-testid="clil-highlight-word"
                  data-clil-word={seg.match.card.word}
                  onClick={(event) => {
                    event.stopPropagation();
                    vibrateTap(10);
                    onSelectWord?.(seg.match.card);
                    if (useInternalDrawer) {
                      setSelectedCard(seg.match.card);
                    }
                  }}
                  className={`inline cursor-pointer rounded-sm border-b border-dashed border-cik-cta/85 px-0.5 font-semibold text-inherit underline-offset-4 transition-colors hover:bg-cik-pink/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus ${highlightClassName}`.trim()}
                >
                  {seg.match.matchedText}
                </button>
              )
            )}
      </span>
      {useInternalDrawer ? (
        <ClilWordDrawer
          card={selectedCard}
          open={Boolean(selectedCard)}
          uiLang={uiLang}
          onClose={() => setSelectedCard(null)}
        />
      ) : null}
    </>
  );
}

export default ClilWordDrawer;
