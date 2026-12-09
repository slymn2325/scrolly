'use client';

import React, { useState } from 'react';
import { CheckCircle2, Sparkles, Volume2, XCircle } from 'lucide-react';
import { useAnnounce } from '@/components/LiveAnnouncerProvider';

interface KelimeQuizInteractiveProps {
  word: string;
  exampleEn: string;
  options: string[];
  correctIndex: number;
}

export default function KelimeQuizInteractive({
  word,
  exampleEn,
  options,
  correctIndex,
}: KelimeQuizInteractiveProps) {
  const [speakingRate, setSpeakingRate] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const announce = useAnnounce();

  const speakText = (text: string, rate: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      const msg = 'Tarayıcınızda ses sentezi desteklenmiyor.';
      setAudioNotice(msg);
      announce(msg, 'assertive');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = rate;
      utterance.onend = () => setSpeakingRate(null);
      utterance.onerror = () => setSpeakingRate(null);
      setAudioNotice(null);
      setSpeakingRate(rate);
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeakingRate(null);
      const msg = 'Telaffuz sesi oynatılamadı.';
      setAudioNotice(msg);
      announce(msg, 'assertive');
    }
  };

  const hasAnswered = selectedIdx !== null;
  const isCorrect = selectedIdx === correctIndex;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="kelime-tts-normal"
          onClick={() => speakText(word, 1)}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line px-4 py-2 text-xs font-extrabold transition ${
            speakingRate === 1
              ? 'bg-cik-cta text-cik-on-cta'
              : 'bg-cik-surface text-cik-text hover:bg-cik-pink'
          }`}
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          <span>1.0x Dinle</span>
        </button>
        <button
          type="button"
          data-testid="kelime-tts-slow"
          onClick={() => speakText(word, 0.7)}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line px-4 py-2 text-xs font-extrabold transition ${
            speakingRate === 0.7
              ? 'bg-cik-cta text-cik-on-cta'
              : 'bg-cik-surface text-cik-text hover:bg-cik-pink'
          }`}
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          <span>0.7x Yavaş</span>
        </button>
        <button
          type="button"
          data-testid="kelime-tts-example"
          onClick={() => speakText(exampleEn, 0.95)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface-2 px-4 py-2 text-xs font-bold text-cik-text hover:bg-cik-pink"
        >
          <Volume2 className="h-4 w-4 text-cik-cta" aria-hidden="true" />
          <span>Cümleyi Dinle</span>
        </button>
      </div>

      {audioNotice ? <p className="text-xs font-semibold text-cik-rose-text">{audioNotice}</p> : null}

      <section
        aria-labelledby="kelime-mini-quiz-heading"
        className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1 sm:p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-3 py-1 text-xs font-extrabold text-cik-cta">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>4 Şıklı Mini Kelime Testi</span>
          </span>
          <span className="rounded-pill bg-cik-butter px-2.5 py-1 text-xs font-black text-cik-butter-text">
            +15 XP
          </span>
        </div>

        <h2
          id="kelime-mini-quiz-heading"
          className="mt-3 font-display text-base font-bold text-cik-text sm:text-lg"
        >
          &ldquo;{word}&rdquo; kelimesinin Türkçe anlamı hangisidir?
        </h2>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {options.slice(0, 4).map((opt, idx) => {
            const selected = selectedIdx === idx;
            const correctOpt = idx === correctIndex;
            let stateClasses =
              'border-cik-line bg-cik-surface-2 text-cik-text hover:border-cik-cta/50 hover:bg-cik-pink';
            if (hasAnswered) {
              if (correctOpt) {
                stateClasses = 'border-cik-mint-text/30 bg-cik-mint font-bold text-cik-mint-text';
              } else if (selected) {
                stateClasses = 'border-cik-rose-text/30 bg-cik-rose text-cik-rose-text';
              }
            }

            return (
              <button
                key={`${word}-opt-${idx}`}
                type="button"
                disabled={hasAnswered}
                data-testid={`kelime-quiz-option-${idx}`}
                onClick={() => {
                  setSelectedIdx(idx);
                  announce(
                    idx === correctIndex
                      ? 'Harika! Doğru yanıtı buldun.'
                      : `Doğru anlam: ${options[correctIndex]}`,
                    'polite'
                  );
                }}
                className={`flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition ${stateClasses}`}
              >
                <span>{opt}</span>
                {hasAnswered && correctOpt ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                ) : null}
                {hasAnswered && selected && !correctOpt ? (
                  <XCircle className="h-4 w-4 shrink-0 text-cik-rose-text" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>

        {hasAnswered ? (
          <p className="mt-3 text-xs font-extrabold text-cik-text">
            {isCorrect
              ? 'Harika! Doğru yanıtı buldun.'
              : `Doğru anlam: ${options[correctIndex]}`}
          </p>
        ) : null}
      </section>
    </div>
  );
}
