'use client';

import React, { useState } from 'react';
import { CheckCircle2, Sparkles, Volume2, XCircle } from 'lucide-react';
import LocalizedText from '@/components/LocalizedText';
import { getLangDirProps } from '@/lib/locale';
import { resolveVocabPosLabel } from '@/lib/quizLocalization';
import type { VocabularyCard } from '@/types/vocabulary';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';

interface LearnWordCardInteractiveProps {
  card: VocabularyCard;
  targetBcp47: string;
  targetDir: 'ltr' | 'rtl';
  nativeDir: 'ltr' | 'rtl';
  nativeLang: string;
}

export default function LearnWordCardInteractive({
  card,
  targetBcp47,
  targetDir,
  nativeDir,
  nativeLang,
}: LearnWordCardInteractiveProps) {
  const [speakingRate, setSpeakingRate] = useState<number | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);

  const isTr = nativeLang === 'tr';
  const phoneticDisplay = formatPhoneticForDisplay(card.phonetic);
  const targetLangProps = getLangDirProps(card.targetLang || targetBcp47, 'en');
  const nativeLangProps = getLangDirProps(nativeLang || card.nativeLang, 'tr');
  const englishLangProps = getLangDirProps('en');

  const speakText = (text: string, rate: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTtsNotice(
        isTr
          ? 'Tarayıcınızda ses sentezi desteklenmiyor.'
          : 'Speech synthesis is not available in this browser.'
      );
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = targetBcp47;
      utterance.rate = rate;
      utterance.onend = () => setSpeakingRate(null);
      utterance.onerror = () => setSpeakingRate(null);
      setTtsNotice(null);
      setSpeakingRate(rate);
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeakingRate(null);
      setTtsNotice(
        isTr ? 'Ses oynatılamadı.' : 'Unable to play pronunciation audio.'
      );
    }
  };

  const hasAnswered = selectedOption !== null;
  const isCorrect = selectedOption === card.correctIndex;

  return (
    <div className="space-y-6">
      <div className="rounded-sticker border-2 border-cik-line bg-cik-surface p-6 shadow-sticker sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-pill bg-cik-cta px-3 py-1 text-xs font-black uppercase text-cik-on-cta">
              {card.cefrLevel || 'B2'}
            </span>
            <span className="rounded-pill bg-cik-pink px-3 py-1 text-xs font-extrabold text-cik-cta">
              {resolveVocabPosLabel(card.partOfSpeech, nativeLang)}
            </span>
            {card.examTags?.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="rounded-pill border border-cik-line bg-cik-butter px-2.5 py-1 text-xs font-bold text-cik-butter-text"
              >
                {tag}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => speakText(card.word, 1)}
              data-testid="learn-tts-normal"
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line px-3.5 py-2 text-xs font-extrabold transition ${
                speakingRate === 1
                  ? 'bg-cik-cta text-cik-on-cta'
                  : 'bg-cik-surface-2 text-cik-text hover:bg-cik-pink'
              }`}
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>1.0x {isTr ? 'Dinle' : 'Listen'}</span>
            </button>
            <button
              type="button"
              onClick={() => speakText(card.word, 0.7)}
              data-testid="learn-tts-slow"
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line px-3.5 py-2 text-xs font-extrabold transition ${
                speakingRate === 0.7
                  ? 'bg-cik-cta text-cik-on-cta'
                  : 'bg-cik-surface-2 text-cik-text hover:bg-cik-pink'
              }`}
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>0.7x {isTr ? 'Yavaş' : 'Slow'}</span>
            </button>
          </div>
        </div>

        <div className="mt-5" dir={targetDir}>
          <h1 {...targetLangProps} className="cik-title-1 text-cik-text">{card.word}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm font-bold text-cik-text-2">
            {phoneticDisplay ? (
              <span
                data-testid="learn-phonetic"
                data-phonetic="true"
                className="rounded-pill bg-cik-surface-2 px-3 py-1 font-mono text-xs font-semibold text-cik-text"
              >
                {phoneticDisplay}
              </span>
            ) : null}
            {card.romanization ? (
              <span className="rounded-pill bg-cik-mint px-3 py-1 text-xs font-extrabold text-cik-mint-text">
                {card.romanization}
              </span>
            ) : null}
          </div>
        </div>

        {ttsNotice ? (
          <p className="mt-2 text-xs font-semibold text-cik-rose-text">{ttsNotice}</p>
        ) : null}

        <div className="mt-5 rounded-2xl border border-cik-line bg-cik-pink p-4" dir={nativeDir}>
          <p className="cik-caption-2 font-black uppercase tracking-wider text-cik-cta">
            {isTr ? 'Anlam' : 'Meaning'}
          </p>
          <p {...nativeLangProps} className="mt-1 font-display text-lg font-bold text-cik-text sm:text-xl">
            {card.meaningTr}
          </p>
          {card.definitionEn && card.definitionEn !== card.meaningTr ? (
            <p {...englishLangProps} className="mt-1 text-sm text-cik-text-2">
              {card.definitionEn}
            </p>
          ) : null}
        </div>

        <div className="mt-4 rounded-2xl border border-cik-line bg-cik-surface-2 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="cik-caption-2 font-black uppercase tracking-wider text-cik-text-2">
              {isTr ? 'Bağlam Cümlesi' : 'Example in Context'}
            </p>
            <button
              type="button"
              onClick={() => speakText(card.exampleEn, 0.95)}
              className="inline-flex min-h-9 items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-xs font-bold text-cik-cta hover:bg-cik-pink"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isTr ? 'Cümleyi Dinle' : 'Play Sentence'}</span>
            </button>
          </div>
          <p {...targetLangProps} className="text-base font-bold text-cik-text">
            &ldquo;{card.exampleEn}&rdquo;
          </p>
          <p {...nativeLangProps} className="text-sm text-cik-text-2">
            {card.exampleTr}
          </p>
          {card.nuanceNative ? (
            <p
              {...nativeLangProps}
              className="mt-2 rounded-xl border border-cik-line bg-cik-butter px-3 py-2 text-xs font-semibold text-cik-butter-text"
            >
              {card.nuanceNative}
            </p>
          ) : null}
        </div>
      </div>

      <section
        aria-labelledby="learn-quick-quiz-title"
        className="rounded-sticker border-2 border-cik-line bg-cik-surface p-6 shadow-e1"
        dir={nativeDir}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-3 py-1 text-xs font-extrabold text-cik-cta">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isTr ? 'Anlık Kelime Testi' : 'Quick Recall Check'}</span>
          </span>
          <span className="rounded-pill bg-cik-butter px-2.5 py-1 text-xs font-black text-cik-butter-text">
            +15 XP
          </span>
        </div>

        <h2
          id="learn-quick-quiz-title"
          className="mt-3 font-display text-lg font-bold text-cik-text"
        >
          {isTr ? (
            <>
              &ldquo;
              <LocalizedText code={card.targetLang || targetBcp47} fallbackCode="en">
                {card.word}
              </LocalizedText>
              &rdquo; kelimesinin anlamı hangisidir?
            </>
          ) : (
            <>
              Which meaning matches &ldquo;
              <LocalizedText code={card.targetLang || targetBcp47} fallbackCode="en">
                {card.word}
              </LocalizedText>
              &rdquo;?
            </>
          )}
        </h2>

        <div className="mt-4 grid gap-2.5">
          {card.quizOptions.map((opt, idx) => {
            const selected = selectedOption === idx;
            const correctOpt = idx === card.correctIndex;
            let stateClasses =
              'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-pink';
            if (hasAnswered) {
              if (correctOpt) {
                stateClasses = 'border-cik-line bg-cik-mint text-cik-mint-text font-bold';
              } else if (selected) {
                stateClasses = 'border-cik-line bg-cik-rose text-cik-rose-text';
              }
            }

            return (
              <button
                key={`${opt}-${idx}`}
                type="button"
                disabled={hasAnswered}
                onClick={() => setSelectedOption(idx)}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-left text-sm font-semibold transition ${stateClasses}`}
              >
                <span>{opt}</span>
                {hasAnswered && correctOpt ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-cik-mint-text" />
                ) : null}
                {hasAnswered && selected && !correctOpt ? (
                  <XCircle className="h-5 w-5 shrink-0 text-cik-rose-text" />
                ) : null}
              </button>
            );
          })}
        </div>

        {hasAnswered ? (
          <p className="mt-3 text-xs font-extrabold text-cik-text">
            {isCorrect
              ? isTr
                ? 'Doğru cevap! Dil Laboratuvarında pratik yapmaya devam et.'
                : 'Correct! Keep practicing in Language Lab 2.0.'
              : isTr
                ? `Doğru anlam: ${card.quizOptions[card.correctIndex]}`
                : `Correct meaning: ${card.quizOptions[card.correctIndex]}`}
          </p>
        ) : null}
      </section>
    </div>
  );
}
