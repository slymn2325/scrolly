import {
  type CategoryFilter,
  getCategoryMeta,
  VOCABULARY_META,
} from '@/i18n/translations';
import {
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { resolveBaseFallbackLocale } from '@/lib/locale';
import type { FactCard, GuessChallenge } from '@/types/fact';
import type { VocabPartOfSpeech, VocabularyCard } from '@/types/vocabulary';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import { pickSeededFacts } from '@/utils/seededRandom';

export interface EffectiveQuizLocalized {
  title: string;
  tag?: string;
  factText: string;
  deepDiveDetail?: string;
  sourceHint?: string;
  sourceName?: string;
  guessChallenge?: GuessChallenge;
  quiz: {
    question: string;
    options: [string, string, string];
    correctIndex: 0 | 1 | 2;
    explanation?: string;
  };
}

export interface EffectiveQuizEntry {
  id: string;
  displayCategory: CategoryFilter;
  sourceCategory: string;
  emoji: string;
  sourceName?: string;
  active: EffectiveQuizLocalized;
  tr: EffectiveQuizLocalized;
  en: EffectiveQuizLocalized;
  vocabMeta?: {
    word: string;
    phonetic: string;
    partOfSpeech: string;
    meaningTr: string;
    exampleEn: string;
    exampleTr: string;
  };
  srsItem?: {
    itemType: 'fact' | 'vocab';
    itemId: string;
  };
}

export interface QuizCardCopy {
  scrollaDuel: string;
  live: string;
  progressCounter: (solved: number, total: number, current: number) => string;
  listen: string;
  mysteryWord: string;
  hiddenAnswer: string;
  languageLabSource: string;
  languageLabTag: (posLabel: string) => string;
  vocabFillBlankQuestion: (maskedSentence: string) => string;
  vocabDefinitionQuestion: (definition: string) => string;
  vocabExplanation: (
    word: string,
    posLabel: string,
    phonetic: string,
    definition: string,
    example: string,
    synonyms: string[]
  ) => string;
}

export const QUIZ_CARD_COPY: Record<EnabledLanguageCode, QuizCardCopy> = {
  tr: {
    scrollaDuel: 'Scrolla Düellosu',
    live: 'Canlı',
    progressCounter: (solved, total, current) =>
      `Çözülen: ${solved}/${total} · Soru ${current}/${total}`,
    listen: 'Dinle',
    mysteryWord: 'Gizli kelime',
    hiddenAnswer: 'Gizli cevap',
    languageLabSource: 'Scrolly Dil Laboratuvarı',
    languageLabTag: (pos) => `Dil Öğrenme · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Cümleyi tamamla: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `Bu tanıma uyan İngilizce kelime hangisidir: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · Örnek: "${example}"${synonyms.length ? ` · Eş anlam: ${synonyms.join(', ')}` : ''}`,
  },
  en: {
    scrollaDuel: 'Scrolla Duel',
    live: 'Live',
    progressCounter: (solved, total, current) =>
      `Solved: ${solved}/${total} · Q ${current}/${total}`,
    listen: 'Listen',
    mysteryWord: 'Mystery word',
    hiddenAnswer: 'Hidden answer',
    languageLabSource: 'Scrolly Language Lab',
    languageLabTag: (pos) => `Language Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Complete the sentence: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `Which English word matches this definition: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}) means: ${definition} Example: "${example}"${synonyms.length ? ` · Synonyms: ${synonyms.join(', ')}` : ''}`,
  },
  es: {
    scrollaDuel: 'Duelo Scrolla',
    live: 'En vivo',
    progressCounter: (solved, total, current) =>
      `Resueltas: ${solved}/${total} · P ${current}/${total}`,
    listen: 'Escuchar',
    mysteryWord: 'Palabra oculta',
    hiddenAnswer: 'Respuesta oculta',
    languageLabSource: 'Scrolly Laboratorio de Idiomas',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Completa la frase: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `¿Qué palabra en inglés corresponde a esta definición: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · Ejemplo: "${example}"${synonyms.length ? ` · Sinónimos: ${synonyms.join(', ')}` : ''}`,
  },
  de: {
    scrollaDuel: 'Scrolla-Duell',
    live: 'Live',
    progressCounter: (solved, total, current) =>
      `Gelöst: ${solved}/${total} · Frage ${current}/${total}`,
    listen: 'Anhören',
    mysteryWord: 'Geheimwort',
    hiddenAnswer: 'Versteckte Antwort',
    languageLabSource: 'Scrolly Sprachlabor',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Ergänze den Satz: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `Welches englische Wort passt zu dieser Definition: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · Beispiel: "${example}"${synonyms.length ? ` · Synonyme: ${synonyms.join(', ')}` : ''}`,
  },
  fr: {
    scrollaDuel: 'Duel Scrolla',
    live: 'En direct',
    progressCounter: (solved, total, current) =>
      `Résolues : ${solved}/${total} · Q ${current}/${total}`,
    listen: 'Écouter',
    mysteryWord: 'Mot mystère',
    hiddenAnswer: 'Réponse cachée',
    languageLabSource: 'Scrolly Labo de Langues',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Complète la phrase : « ${masked} »`,
    vocabDefinitionQuestion: (definition) =>
      `Quel mot anglais correspond à cette définition : « ${definition} » ?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `« ${word} » (${pos}, ${phonetic}) : ${definition} · Exemple : « ${example} »${synonyms.length ? ` · Synonymes : ${synonyms.join(', ')}` : ''}`,
  },
  it: {
    scrollaDuel: 'Duello Scrolla',
    live: 'Dal vivo',
    progressCounter: (solved, total, current) =>
      `Risolte: ${solved}/${total} · D ${current}/${total}`,
    listen: 'Ascolta',
    mysteryWord: 'Parola misteriosa',
    hiddenAnswer: 'Risposta nascosta',
    languageLabSource: 'Scrolly Laboratorio Lingue',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Completa la frase: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `Quale parola inglese corrisponde a questa definizione: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · Esempio: "${example}"${synonyms.length ? ` · Sinonimi: ${synonyms.join(', ')}` : ''}`,
  },
  pt: {
    scrollaDuel: 'Duelo Scrolla',
    live: 'Ao vivo',
    progressCounter: (solved, total, current) =>
      `Resolvidas: ${solved}/${total} · P ${current}/${total}`,
    listen: 'Ouvir',
    mysteryWord: 'Palavra oculta',
    hiddenAnswer: 'Resposta oculta',
    languageLabSource: 'Scrolly Laboratório de Idiomas',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Complete a frase: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `Qual palavra em inglês corresponde a esta definição: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · Exemplo: "${example}"${synonyms.length ? ` · Sinônimos: ${synonyms.join(', ')}` : ''}`,
  },
  ja: {
    scrollaDuel: 'Scrolla デュエル',
    live: 'ライブ',
    progressCounter: (solved, total, current) =>
      `解答済み: ${solved}/${total} · 問題 ${current}/${total}`,
    listen: '聞く',
    mysteryWord: 'ひみつの単語',
    hiddenAnswer: '隠された答え',
    languageLabSource: 'Scrolly 語学ラボ',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `文を完成させてください: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `次の定義に合う英単語はどれですか: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · 例文: "${example}"${synonyms.length ? ` · 類義語: ${synonyms.join(', ')}` : ''}`,
  },
  ko: {
    scrollaDuel: 'Scrolla 대결',
    live: '라이브',
    progressCounter: (solved, total, current) =>
      `완료: ${solved}/${total} · 문제 ${current}/${total}`,
    listen: '듣기',
    mysteryWord: '숨겨진 단어',
    hiddenAnswer: '숨겨진 정답',
    languageLabSource: 'Scrolly 언어 랩',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `문장을 완성하세요: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `다음 정의에 맞는 영어 단어는 무엇인가요: "${definition}"?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · 예문: "${example}"${synonyms.length ? ` · 유의어: ${synonyms.join(', ')}` : ''}`,
  },
  ar: {
    scrollaDuel: 'مبارزة Scrolla',
    live: 'مباشر',
    progressCounter: (solved, total, current) =>
      `تم حلها: ${solved}/${total} · سؤال ${current}/${total}`,
    listen: 'استمع',
    mysteryWord: 'كلمة مخفية',
    hiddenAnswer: 'إجابة مخفية',
    languageLabSource: 'مختبر لغات Scrolly',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `أكمل الجملة: "${masked}"`,
    vocabDefinitionQuestion: (definition) =>
      `أي كلمة إنجليزية تطابق هذا التعريف: "${definition}"؟`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `"${word}" (${pos}, ${phonetic}): ${definition} · مثال: "${example}"${synonyms.length ? ` · مرادفات: ${synonyms.join(', ')}` : ''}`,
  },
  ru: {
    scrollaDuel: 'Дуэль Scrolla',
    live: 'Онлайн',
    progressCounter: (solved, total, current) =>
      `Решено: ${solved}/${total} · Вопрос ${current}/${total}`,
    listen: 'Слушать',
    mysteryWord: 'Скрытое слово',
    hiddenAnswer: 'Скрытый ответ',
    languageLabSource: 'Языковая лаборатория Scrolly',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `Дополните предложение: «${masked}»`,
    vocabDefinitionQuestion: (definition) =>
      `Какое английское слово соответствует определению: «${definition}»?`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `«${word}» (${pos}, ${phonetic}): ${definition} · Пример: «${example}»${synonyms.length ? ` · Синонимы: ${synonyms.join(', ')}` : ''}`,
  },
  zh: {
    scrollaDuel: 'Scrolla 对决',
    live: '实时',
    progressCounter: (solved, total, current) =>
      `已答: ${solved}/${total} · 第 ${current}/${total} 题`,
    listen: '朗读',
    mysteryWord: '神秘词汇',
    hiddenAnswer: '隐藏答案',
    languageLabSource: 'Scrolly 语言实验室',
    languageLabTag: (pos) => `Word Lab · ${pos}`,
    vocabFillBlankQuestion: (masked) => `补全句子：“${masked}”`,
    vocabDefinitionQuestion: (definition) =>
      `哪个英语单词符合以下释义：“${definition}”？`,
    vocabExplanation: (word, pos, phonetic, definition, example, synonyms) =>
      `“${word}” (${pos}, ${phonetic})：${definition} · 例句：“${example}”${synonyms.length ? ` · 同义词：${synonyms.join(', ')}` : ''}`,
  },
};

export const VOCAB_POS_LABELS: Record<
  VocabPartOfSpeech,
  Record<EnabledLanguageCode, string>
> = {
  isim: {
    tr: 'İsim',
    en: 'Noun',
    es: 'Sustantivo',
    de: 'Nomen',
    fr: 'Nom',
    it: 'Sostantivo',
    pt: 'Substantivo',
    ja: '名詞',
    ko: '명사',
    ar: 'اسم',
    ru: 'Существительное',
    zh: '名词',
  },
  sıfat: {
    tr: 'Sıfat',
    en: 'Adjective',
    es: 'Adjetivo',
    de: 'Adjektiv',
    fr: 'Adjectif',
    it: 'Aggettivo',
    pt: 'Adjetivo',
    ja: '形容詞',
    ko: '형용사',
    ar: 'صفة',
    ru: 'Прилагательное',
    zh: '形容词',
  },
  fiil: {
    tr: 'Fiil',
    en: 'Verb',
    es: 'Verbo',
    de: 'Verb',
    fr: 'Verbe',
    it: 'Verbo',
    pt: 'Verbo',
    ja: '動詞',
    ko: '동사',
    ar: 'فعل',
    ru: 'Глагол',
    zh: '动词',
  },
  zarf: {
    tr: 'Zarf',
    en: 'Adverb',
    es: 'Adverbio',
    de: 'Adverb',
    fr: 'Adverbe',
    it: 'Avverbio',
    pt: 'Advérbio',
    ja: '副詞',
    ko: '부사',
    ar: 'ظرف',
    ru: 'Наречие',
    zh: '副词',
  },
  edat: {
    tr: 'Edat',
    en: 'Preposition',
    es: 'Preposición',
    de: 'Präposition',
    fr: 'Préposition',
    it: 'Preposizione',
    pt: 'Preposição',
    ja: '前置詞',
    ko: '전치사',
    ar: 'حرف جر',
    ru: 'Предлог',
    zh: '介词',
  },
};

export function resolveVocabPosLabel(
  partOfSpeech: VocabPartOfSpeech,
  lang: EnabledLanguageCode | string
): string {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  return VOCAB_POS_LABELS[partOfSpeech]?.[code] ?? VOCAB_POS_LABELS[partOfSpeech]?.en ?? partOfSpeech;
}

export function maskStandaloneWord(sentence: string, word: string): string {
  const cleanWord = word.trim();
  if (!sentence || !cleanWord) return '';
  const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`\\b${escaped}\\b`, 'i');
  return matcher.test(sentence) ? sentence.replace(matcher, '_____') : '';
}

function buildEffectiveLocalizedFromFact(
  fact: FactCard,
  langCode: EnabledLanguageCode
): EffectiveQuizLocalized {
  const baseLang = resolveBaseFallbackLocale(langCode);
  const base = fact[baseLang];
  const translated =
    langCode !== 'tr' && langCode !== 'en' ? fact.translations?.[langCode] : undefined;

  const quizValid =
    translated?.quiz &&
    typeof translated.quiz.question === 'string' &&
    translated.quiz.question.trim().length > 0 &&
    Array.isArray(translated.quiz.options) &&
    translated.quiz.options.length === 3;

  return {
    title: translated?.title?.trim() || base.title,
    tag: translated?.tag?.trim() || base.tag,
    factText: translated?.factText?.trim() || base.factText,
    deepDiveDetail: translated?.deepDiveDetail?.trim() || base.deepDiveDetail,
    sourceHint: translated?.sourceHint?.trim() || base.sourceHint,
    sourceName: translated?.sourceName?.trim() || base.sourceName,
    guessChallenge: translated?.guessChallenge ?? base.guessChallenge,
    quiz: quizValid ? translated!.quiz! : base.quiz,
  };
}

export function factToEffectiveQuizEntry(
  fact: FactCard,
  langCode: EnabledLanguageCode = 'en',
  forceVocabularyCategory = false
): EffectiveQuizEntry {
  const rawCategory = fact.category as string;
  const isVocabCat = forceVocabularyCategory || rawCategory === 'vocabulary';
  const trLocalized = buildEffectiveLocalizedFromFact(fact, 'tr');
  const enLocalized = buildEffectiveLocalizedFromFact(fact, 'en');
  const active =
    langCode === 'tr'
      ? trLocalized
      : langCode === 'en'
        ? enLocalized
        : buildEffectiveLocalizedFromFact(fact, langCode);

  return {
    id: fact.id,
    displayCategory: isVocabCat ? 'vocabulary' : fact.category,
    sourceCategory: isVocabCat ? 'vocabulary' : rawCategory,
    emoji: fact.emoji ?? getCategoryMeta(isVocabCat ? 'vocabulary' : rawCategory).emoji,
    sourceName: fact.sourceName,
    active,
    tr: trLocalized,
    en: enLocalized,
  };
}

export function buildVocabQuizEntry(
  card: VocabularyCard,
  allVocab: VocabularyCard[],
  index: number,
  seedKey: string,
  langCode: EnabledLanguageCode = 'en'
): EffectiveQuizEntry {
  const others = allVocab.filter(
    (other) => other.id !== card.id && other.word.toLowerCase() !== card.word.toLowerCase()
  );
  const samePos = others.filter((other) => other.partOfSpeech === card.partOfSpeech);
  const diffPos = others.filter((other) => other.partOfSpeech !== card.partOfSpeech);
  const pickedSame = pickSeededFacts(samePos, 3, `${seedKey}-pos-${card.id}`);
  const pickedDiff = pickSeededFacts(diffPos, 3, `${seedKey}-diff-${card.id}`);
  const distractorWords: string[] = [];
  const distractorMeanings: string[] = [];

  for (const candidate of [...pickedSame, ...pickedDiff]) {
    if (
      distractorWords.length < 2 &&
      candidate.word.toLowerCase() !== card.word.toLowerCase() &&
      !distractorWords.some((w) => w.toLowerCase() === candidate.word.toLowerCase())
    ) {
      distractorWords.push(candidate.word);
    }
    if (
      distractorMeanings.length < 2 &&
      candidate.meaningTr.toLowerCase() !== card.meaningTr.toLowerCase() &&
      !distractorMeanings.some((m) => m.toLowerCase() === candidate.meaningTr.toLowerCase())
    ) {
      distractorMeanings.push(candidate.meaningTr);
    }
  }

  const fallbackEn1 = distractorWords[0] ?? 'ephemeral';
  const fallbackEn2 = distractorWords[1] ?? 'pragmatic';
  const enOptions: [string, string, string] = [card.word, fallbackEn1, fallbackEn2];

  const sourceOpts = Array.isArray(card.quizOptions)
    ? card.quizOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4)
    : [];
  let validTrOpts: [string, string, string];
  let validTrIdx: 0 | 1 | 2;
  if (sourceOpts.length >= 3 && card.correctIndex <= 2) {
    validTrOpts = [sourceOpts[0], sourceOpts[1], sourceOpts[2]];
    validTrIdx = card.correctIndex as 0 | 1 | 2;
  } else if (sourceOpts.length >= 3) {
    const correct = sourceOpts[card.correctIndex] || card.meaningTr;
    const rest = sourceOpts.filter((_, i) => i !== card.correctIndex).slice(0, 2);
    validTrOpts = [correct, rest[0] ?? 'geçici', rest[1] ?? 'belirsiz'];
    validTrIdx = 0;
  } else {
    validTrOpts = [
      card.meaningTr,
      distractorMeanings[0] ?? 'geçici',
      distractorMeanings[1] ?? 'belirsiz',
    ];
    validTrIdx = 0;
  }

  const phoneticDisplay = formatPhoneticForDisplay(card.phonetic);
  const posTr = resolveVocabPosLabel(card.partOfSpeech, 'tr');
  const posEn = resolveVocabPosLabel(card.partOfSpeech, 'en');
  const posActive = resolveVocabPosLabel(card.partOfSpeech, langCode);
  const activeCopy = QUIZ_CARD_COPY[langCode] ?? QUIZ_CARD_COPY.en;
  const synonymList = card.synonyms?.filter((s) => s.trim().length > 0).slice(0, 2) ?? [];

  const maskedSentence = maskStandaloneWord(card.exampleEn, card.word);
  const trQuestion =
    index % 2 === 0 && card.exampleEn
      ? `"${card.exampleEn}" cümlesindeki "${card.word}" (${phoneticDisplay}) kelimesi ne anlama gelir?`
      : `"${card.word}" (${phoneticDisplay}) kelimesinin Türkçe karşılığı hangisidir?`;

  const enQuestion =
    index % 2 === 1 && maskedSentence
      ? QUIZ_CARD_COPY.en.vocabFillBlankQuestion(maskedSentence)
      : QUIZ_CARD_COPY.en.vocabDefinitionQuestion(card.definitionEn);

  const trLocalized: EffectiveQuizLocalized = {
    title: `${card.word} · ${phoneticDisplay}`,
    tag: QUIZ_CARD_COPY.tr.languageLabTag(posTr),
    factText: `${card.exampleEn} · "${card.exampleTr}"`,
    deepDiveDetail: `${card.word} (${posTr}): ${card.meaningTr}. Tanım: ${card.definitionEn}`,
    sourceName: QUIZ_CARD_COPY.tr.languageLabSource,
    quiz: {
      question: trQuestion,
      options: validTrOpts,
      correctIndex: validTrIdx,
      explanation: `"${card.word}" (${posTr}) = ${card.meaningTr}. Tanım: ${card.definitionEn} · Örnek: "${card.exampleTr}"${synonymList.length ? ` · Eş anlam: ${synonymList.join(', ')}` : ''}`,
    },
  };

  const enLocalized: EffectiveQuizLocalized = {
    title: `${card.word} · ${phoneticDisplay}`,
    tag: QUIZ_CARD_COPY.en.languageLabTag(posEn),
    factText: `${card.definitionEn} · "${card.exampleEn}"`,
    deepDiveDetail: `${card.word} (${posEn}, ${phoneticDisplay}): ${card.definitionEn}`,
    sourceName: QUIZ_CARD_COPY.en.languageLabSource,
    quiz: {
      question: enQuestion,
      options: enOptions,
      correctIndex: 0,
      explanation: QUIZ_CARD_COPY.en.vocabExplanation(
        card.word,
        posEn,
        phoneticDisplay,
        card.definitionEn,
        card.exampleEn,
        synonymList
      ),
    },
  };

  const activeQuestion =
    index % 2 === 1 && maskedSentence
      ? activeCopy.vocabFillBlankQuestion(maskedSentence)
      : activeCopy.vocabDefinitionQuestion(card.definitionEn);

  const active: EffectiveQuizLocalized =
    langCode === 'tr'
      ? trLocalized
      : langCode === 'en'
        ? enLocalized
        : {
            title: `${card.word} · ${phoneticDisplay}`,
            tag: activeCopy.languageLabTag(posActive),
            factText: `${card.definitionEn} · "${card.exampleEn}"`,
            deepDiveDetail: `${card.word} (${posActive}, ${phoneticDisplay}): ${card.definitionEn}`,
            sourceName: activeCopy.languageLabSource,
            quiz: {
              question: activeQuestion,
              options: enOptions,
              correctIndex: 0,
              explanation: activeCopy.vocabExplanation(
                card.word,
                posActive,
                phoneticDisplay,
                card.definitionEn,
                card.exampleEn,
                synonymList
              ),
            },
          };

  return {
    id: card.id,
    displayCategory: 'vocabulary',
    sourceCategory: 'vocabulary',
    emoji: VOCABULARY_META.emoji,
    sourceName: activeCopy.languageLabSource,
    active,
    tr: trLocalized,
    en: enLocalized,
    vocabMeta: {
      word: card.word,
      phonetic: phoneticDisplay,
      partOfSpeech: card.partOfSpeech,
      meaningTr: card.meaningTr,
      exampleEn: card.exampleEn,
      exampleTr: card.exampleTr,
    },
  };
}
