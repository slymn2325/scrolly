'use client';

import React, { useState } from 'react';
import { CheckCircle2, Sparkles, XCircle } from 'lucide-react';
import GuessWidget from '@/components/GuessWidget';
import { useAnnounce } from '@/components/LiveAnnouncerProvider';
import type { FactQuizContent, GuessChallenge } from '@/types/fact';
import { loadUserMemory, saveUserMemory, addUserXp } from '@/utils/userMemory';

interface KartGuessInteractiveProps {
  factId: string;
  challenge: GuessChallenge;
  quiz: FactQuizContent;
}

export default function KartGuessInteractive({
  factId,
  challenge,
  quiz,
}: KartGuessInteractiveProps) {
  const [selectedQuizIdx, setSelectedQuizIdx] = useState<number | null>(null);
  const [xpNotice, setXpNotice] = useState<string | null>(null);
  const announce = useAnnounce();

  const awardLocalXp = (amount: number, reason: string) => {
    if (amount <= 0) return;
    try {
      const mem = loadUserMemory();
      const updated = addUserXp(mem, amount, reason);
      saveUserMemory(updated);
    } catch {
      // Ignore storage failures
    }
  };

  const hasQuizAnswered = selectedQuizIdx !== null;
  const isQuizCorrect = selectedQuizIdx === quiz.correctIndex;

  return (
    <div className="space-y-4">
      <GuessWidget
        factId={`kart-${factId}`}
        challenge={challenge}
        lang="tr"
        uiLang="tr"
        hideFlipCta
        onGuessAnswered={(xpAwarded) => {
          awardLocalXp(xpAwarded, 'kart_guess');
          const notice = `Tahmin kaydedildi! +${xpAwarded} XP kazandın.`;
          setXpNotice(notice);
          announce(notice, 'polite');
        }}
        onRequestFlip={() => {}}
        onButtonPop={() => {}}
      />

      {xpNotice ? (
        <p className="rounded-xl border border-cik-mint-text/20 bg-cik-mint px-3.5 py-2 text-xs font-extrabold text-cik-mint-text">
          {xpNotice}
        </p>
      ) : null}

      <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-e1">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-3 py-1 text-xs font-extrabold text-cik-cta">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hızlı Bilgi Kontrolü</span>
          </span>
          <span className="rounded-pill bg-cik-butter px-2.5 py-0.5 text-xs font-black text-cik-butter-text">
            +15 XP
          </span>
        </div>

        <p className="font-display text-sm font-bold text-cik-text sm:text-base">{quiz.question}</p>

        <div className="mt-3 grid gap-2">
          {quiz.options.map((option, idx) => {
            const isSelected = selectedQuizIdx === idx;
            const isCorrectOpt = idx === quiz.correctIndex;
            let btnCls =
              'border-cik-line bg-cik-surface-2 text-cik-text hover:border-cik-cta/50 hover:bg-cik-surface';
            if (hasQuizAnswered) {
              if (isCorrectOpt) {
                btnCls = 'border-cik-mint-text/30 bg-cik-mint font-bold text-cik-mint-text';
              } else if (isSelected) {
                btnCls = 'border-cik-rose-text/30 bg-cik-rose text-cik-rose-text';
              }
            }

            return (
              <button
                key={`${factId}-q-${idx}`}
                type="button"
                disabled={hasQuizAnswered}
                data-testid={`kart-quiz-option-${idx}`}
                onClick={() => {
                  setSelectedQuizIdx(idx);
                  const correct = idx === quiz.correctIndex;
                  if (correct) {
                    awardLocalXp(15, 'kart_quiz');
                  }
                  announce(
                    `${correct ? 'Doğru yanıt (+15 XP)! ' : 'Doğru cevap: '}${quiz.explanation || quiz.options[quiz.correctIndex]}`,
                    'polite'
                  );
                }}
                className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition sm:text-sm ${btnCls}`}
              >
                <span>{option}</span>
                {hasQuizAnswered && isCorrectOpt ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                ) : null}
                {hasQuizAnswered && isSelected && !isCorrectOpt ? (
                  <XCircle className="h-4 w-4 shrink-0 text-cik-rose-text" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>

        {hasQuizAnswered ? (
          <p className="mt-3 text-xs font-semibold leading-relaxed text-cik-text-2">
            {isQuizCorrect ? 'Doğru yanıt (+15 XP)! ' : 'Doğru cevap: '}
            {quiz.explanation || quiz.options[quiz.correctIndex]}
          </p>
        ) : null}
      </div>
    </div>
  );
}
