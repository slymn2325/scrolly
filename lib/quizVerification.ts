import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getAllFactsServer } from '@/lib/db';
import { getSigningSecret } from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { prepareQuizOptions } from '@/utils/recommendation';

export type QuizVerificationMode = 'daily' | 'weekly' | 'memory' | 'duel';
export type QuizVerificationLang = 'tr' | 'en';

export interface SubmittedQuizAnswer {
  cardId?: string;
  selectedIndex?: number | null;
  optionIndex?: number | null;
  selectedOption?: string | null;
  lang?: QuizVerificationLang;
}

export interface QuizSessionPayload {
  sid: string;
  deviceId: string;
  mode: QuizVerificationMode;
  cardIds: string[];
  lang: QuizVerificationLang;
  startedAtMs: number;
  expMs: number;
}

export interface VerificationCatalog {
  factsById: Map<string, FactCard>;
  vocabById: Map<string, VocabularyCard>;
}

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CARDS_BY_MODE: Record<QuizVerificationMode, number> = {
  daily: 5,
  weekly: 10,
  memory: 5,
  duel: 10,
};

declare global {
  var __scrollyConsumedQuizSessions: Map<string, number> | undefined;
}

function getConsumedSessionMap(): Map<string, number> {
  if (!globalThis.__scrollyConsumedQuizSessions) {
    globalThis.__scrollyConsumedQuizSessions = new Map<string, number>();
  }
  return globalThis.__scrollyConsumedQuizSessions;
}

function pruneConsumedSessions(nowMs: number): void {
  const map = getConsumedSessionMap();
  if (map.size <= 500) return;
  for (const [sid, expMs] of map.entries()) {
    if (expMs <= nowMs) {
      map.delete(sid);
    }
  }
}

export function normalizeVerificationLang(raw: unknown): QuizVerificationLang {
  return raw === 'en' ? 'en' : 'tr';
}

export async function loadVerificationCatalog(): Promise<VerificationCatalog> {
  const [facts, vocab] = await Promise.all([
    getAllFactsServer().catch(() => [] as FactCard[]),
    Promise.resolve(getVocabularyFacts()),
  ]);

  const factsById = new Map<string, FactCard>();
  for (const fact of facts) {
    if (fact.id) factsById.set(fact.id, fact);
    if (fact.slug) factsById.set(fact.slug, fact);
    if (fact.en?.slug) factsById.set(fact.en.slug, fact);
    if (fact.tr?.slug) factsById.set(fact.tr.slug, fact);
  }

  const vocabById = new Map<string, VocabularyCard>();
  for (const item of vocab) {
    if (item.id) vocabById.set(item.id, item);
    if (item.word) vocabById.set(item.word.toLowerCase(), item);
  }

  return { factsById, vocabById };
}

function normalizeAnswerText(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

function parseOptionIndex(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 3) return null;
  return num;
}

function resolveVocabExpectedTr(vocab: VocabularyCard): {
  correctIndex: number;
  correctText: string;
  options: [string, string, string];
} {
  const sourceOpts = Array.isArray(vocab.quizOptions)
    ? vocab.quizOptions.map((o) => o.trim()).filter(Boolean)
    : [];
  if (sourceOpts.length >= 3 && vocab.correctIndex <= 2) {
    const safeIdx = vocab.correctIndex as 0 | 1 | 2;
    const opts: [string, string, string] = [sourceOpts[0], sourceOpts[1], sourceOpts[2]];
    return {
      correctIndex: safeIdx,
      correctText: opts[safeIdx] || vocab.meaningTr,
      options: opts,
    };
  }
  const correct = sourceOpts[vocab.correctIndex] || vocab.meaningTr;
  const rest = sourceOpts.filter((_, i) => i !== vocab.correctIndex).slice(0, 2);
  const opts: [string, string, string] = [
    correct,
    rest[0] || 'geçici',
    rest[1] || 'belirsiz',
  ];
  return {
    correctIndex: 0,
    correctText: correct,
    options: opts,
  };
}

/**
 * Evaluates a single submitted answer for `cardId` against the server-held
 * fact or vocabulary definition.
 *
 * - `shuffled: false` matches Arena mode (`DuelModal.tsx`) where options are
 *   rendered in their raw order without `prepareQuizOptions`.
 * - `shuffled: true` matches `MemoryQuizCard.tsx` where options are
 *   deterministically permuted via `prepareQuizOptions(quiz, `${cardId}-${lang}`)`.
 */
export function evaluateCardAnswer(
  catalog: VerificationCatalog,
  cardId: string,
  submission: SubmittedQuizAnswer | null | undefined,
  options: { shuffled: boolean; defaultLang?: QuizVerificationLang }
): { valid: boolean; isCorrect: boolean } {
  if (!cardId || !submission || typeof submission !== 'object') {
    return { valid: false, isCorrect: false };
  }

  const lang = normalizeVerificationLang(submission.lang ?? options.defaultLang);
  const submittedIdx = parseOptionIndex(
    submission.optionIndex !== undefined ? submission.optionIndex : submission.selectedIndex
  );
  const submittedText = normalizeAnswerText(submission.selectedOption);

  // Explicit unanswered / timeout entry in batch completion
  if (submittedIdx === null && !submittedText) {
    return { valid: false, isCorrect: false };
  }

  const fact = catalog.factsById.get(cardId);
  if (fact) {
    const localizedQuiz = fact[lang]?.quiz ?? fact.tr?.quiz ?? fact.en?.quiz;
    if (!localizedQuiz || !Array.isArray(localizedQuiz.options)) {
      return { valid: false, isCorrect: false };
    }

    const rawCorrectText = localizedQuiz.options[localizedQuiz.correctIndex] ?? '';
    const expectedIndex = options.shuffled
      ? prepareQuizOptions(localizedQuiz, `${fact.id}-${lang}`).correctIndex
      : localizedQuiz.correctIndex;

    if (submittedIdx !== null) {
      return { valid: true, isCorrect: submittedIdx === expectedIndex };
    }
    return {
      valid: true,
      isCorrect:
        Boolean(rawCorrectText) &&
        submittedText === normalizeAnswerText(rawCorrectText),
    };
  }

  const vocab =
    catalog.vocabById.get(cardId) ?? catalog.vocabById.get(cardId.toLowerCase());
  if (vocab) {
    if (lang === 'tr') {
      const trData = resolveVocabExpectedTr(vocab);
      const expectedIndex = options.shuffled
        ? prepareQuizOptions(
            {
              question: '',
              options: trData.options,
              correctIndex: trData.correctIndex as 0 | 1 | 2,
            },
            `${vocab.id}-tr`
          ).correctIndex
        : trData.correctIndex;

      if (submittedIdx !== null) {
        return { valid: true, isCorrect: submittedIdx === expectedIndex };
      }
      return {
        valid: true,
        isCorrect:
          submittedText === normalizeAnswerText(trData.correctText) ||
          submittedText === normalizeAnswerText(vocab.meaningTr),
      };
    }

    // English vocab quiz:
    // - Arena (`vocabCardToFactCard`) places `vocab.definitionEn` at raw index 0.
    // - MemoryQuizCard (`buildVocabQuizEntry`) places `vocab.word` at raw index 0, then shuffles 3 options with seed `${vocab.id}-en`.
    if (options.shuffled) {
      if (submittedText) {
        return {
          valid: true,
          isCorrect:
            submittedText === normalizeAnswerText(vocab.word) ||
            submittedText === normalizeAnswerText(vocab.definitionEn),
        };
      }
      const expectedIndex = prepareQuizOptions(
        {
          question: '',
          options: [vocab.word, '__d1__', '__d2__'],
          correctIndex: 0,
        },
        `${vocab.id}-en`
      ).correctIndex;
      return { valid: true, isCorrect: submittedIdx === expectedIndex };
    }

    if (submittedIdx !== null) {
      return { valid: true, isCorrect: submittedIdx === 0 };
    }
    return {
      valid: true,
      isCorrect:
        submittedText === normalizeAnswerText(vocab.definitionEn) ||
        submittedText === normalizeAnswerText(vocab.word),
    };
  }

  return { valid: false, isCorrect: false };
}

export function gradeSubmissionBatch(
  catalog: VerificationCatalog,
  cardIds: string[],
  rawSubmissions: unknown,
  options: { shuffled: boolean; defaultLang?: QuizVerificationLang }
): { ok: true; answers: boolean[] } | { ok: false; error: string } {
  if (!Array.isArray(rawSubmissions) || rawSubmissions.length === 0) {
    return { ok: false, error: 'missing_answers' };
  }

  const byCardId = new Map<string, SubmittedQuizAnswer>();
  const ordered: SubmittedQuizAnswer[] = [];

  for (const item of rawSubmissions.slice(0, 20)) {
    if (!item || typeof item !== 'object') {
      ordered.push({});
      continue;
    }
    const sub = item as SubmittedQuizAnswer;
    ordered.push(sub);
    if (typeof sub.cardId === 'string' && sub.cardId.trim()) {
      byCardId.set(sub.cardId.trim(), sub);
    }
  }

  const answers: boolean[] = cardIds.map((cardId, idx) => {
    const matched = byCardId.get(cardId) ?? ordered[idx];
    if (!matched) return false;
    const result = evaluateCardAnswer(catalog, cardId, matched, options);
    return result.valid && result.isCorrect;
  });

  return { ok: true, answers };
}

export function filterKnownCardIds(
  catalog: VerificationCatalog,
  rawCardIds: unknown,
  mode: QuizVerificationMode
): string[] {
  if (!Array.isArray(rawCardIds)) return [];
  const maxCount = MAX_CARDS_BY_MODE[mode] ?? 10;
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const raw of rawCardIds) {
    if (typeof raw !== 'string') continue;
    const id = raw.trim().slice(0, 140);
    if (!id || seen.has(id)) continue;
    const known =
      catalog.factsById.has(id) ||
      catalog.vocabById.has(id) ||
      catalog.vocabById.has(id.toLowerCase());
    if (!known) continue;
    seen.add(id);
    valid.push(id);
    if (valid.length >= maxCount) break;
  }

  return valid;
}

export function issueQuizSessionToken(params: {
  deviceId: string;
  mode: QuizVerificationMode;
  cardIds: string[];
  lang?: QuizVerificationLang;
  nowMs?: number;
}): { token: string; payload: QuizSessionPayload } {
  const nowMs = params.nowMs ?? Date.now();
  const payload: QuizSessionPayload = {
    sid: randomBytes(12).toString('base64url'),
    deviceId: params.deviceId.trim().slice(0, 128),
    mode: params.mode,
    cardIds: params.cardIds,
    lang: normalizeVerificationLang(params.lang),
    startedAtMs: nowMs,
    expMs: nowMs + SESSION_TTL_MS,
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSigningSecret())
    .update(`scrolly:quiz-session:${encoded}`)
    .digest('base64url');

  return {
    token: `${encoded}.${sig}`,
    payload,
  };
}

export function verifyAndConsumeQuizSessionToken(
  token: unknown,
  expected: {
    deviceId: string;
    mode: QuizVerificationMode;
    nowMs?: number;
  }
): { ok: true; session: QuizSessionPayload } | { ok: false; error: string } {
  if (typeof token !== 'string') {
    return { ok: false, error: 'invalid_quiz_session' };
  }
  const raw = token.trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) {
    return { ok: false, error: 'invalid_quiz_session' };
  }

  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!encoded || !sig) {
    return { ok: false, error: 'invalid_quiz_session' };
  }

  const expectedSig = createHmac('sha256', getSigningSecret())
    .update(`scrolly:quiz-session:${encoded}`)
    .digest('base64url');

  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length === 0 || sigBuf.length !== expectedBuf.length) {
      return { ok: false, error: 'invalid_quiz_session' };
    }
    if (!timingSafeEqual(sigBuf, expectedBuf)) {
      return { ok: false, error: 'invalid_quiz_session' };
    }
  } catch {
    return { ok: false, error: 'invalid_quiz_session' };
  }

  let payload: QuizSessionPayload;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as QuizSessionPayload;
  } catch {
    return { ok: false, error: 'invalid_quiz_session' };
  }

  if (
    !payload ||
    typeof payload.sid !== 'string' ||
    !payload.sid ||
    typeof payload.deviceId !== 'string' ||
    !Array.isArray(payload.cardIds) ||
    payload.cardIds.length === 0 ||
    typeof payload.startedAtMs !== 'number' ||
    typeof payload.expMs !== 'number'
  ) {
    return { ok: false, error: 'invalid_quiz_session' };
  }

  const nowMs = expected.nowMs ?? Date.now();
  if (nowMs > payload.expMs || payload.startedAtMs > nowMs + 60_000) {
    return { ok: false, error: 'quiz_session_expired' };
  }

  if (payload.deviceId !== expected.deviceId.trim().slice(0, 128)) {
    return { ok: false, error: 'quiz_session_mismatch' };
  }

  if (payload.mode !== expected.mode) {
    return { ok: false, error: 'quiz_session_mismatch' };
  }

  pruneConsumedSessions(nowMs);
  const consumed = getConsumedSessionMap();
  if (consumed.has(payload.sid)) {
    return { ok: false, error: 'quiz_session_replayed' };
  }
  consumed.set(payload.sid, payload.expMs);

  return { ok: true, session: payload };
}
