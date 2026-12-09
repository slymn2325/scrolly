import {
  getAllStarterVocabProjectedCards,
  projectStarterVocabCardsForPair,
} from '@/data/starterVocabConcepts';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getVocabularyCardsFilteredServer } from '@/lib/db';
import {
  ENABLED_LANG_CODES,
  isEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import type { VocabularyCard } from '@/types/vocabulary';

export interface LearnPageEntry {
  pair: string;
  wordSlug: string;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  card: VocabularyCard;
  isShowcase: boolean;
}

export function slugifyLearnWord(raw: string): string {
  const ascii = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (ascii) return ascii;

  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `word-${(hash >>> 0).toString(36)}`;
}

export function parseLearnPairParam(rawPair: string): {
  pair: string;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
} | null {
  const clean = String(rawPair || '').trim().toLowerCase();
  const match = /^([a-z]{2})-([a-z]{2})$/.exec(clean);
  if (!match) return null;
  const [, rawNative, rawTarget] = match;
  if (!isEnabledLanguage(rawNative) || !isEnabledLanguage(rawTarget)) {
    return null;
  }
  if (rawNative === rawTarget) return null;
  return {
    pair: `${rawNative}-${rawTarget}`,
    nativeLang: rawNative,
    targetLang: rawTarget,
  };
}

export const CURATED_LEARN_SHOWCASE_CARDS: ReadonlyArray<{
  pair: string;
  wordSlug: string;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  card: VocabularyCard;
}> = [
  {
    pair: 'tr-es',
    wordSlug: 'sobremesa',
    nativeLang: 'tr',
    targetLang: 'es',
    card: {
      id: 'learn-tr-es-sobremesa',
      category: 'vocabulary',
      word: 'sobremesa',
      phonetic: '/so.βɾeˈme.sa/',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['tertulia', 'charla'],
      meaningTr: 'yemek sonrası masa başı sohbeti',
      definitionEn:
        'The relaxed time spent talking and lingering around the table after finishing a meal together.',
      exampleEn: 'La sobremesa del domingo duró casi dos horas entre café y risas.',
      exampleTr: 'Pazar günkü yemek sonrası masa sohbeti kahve ve kahkahalarla neredeyse iki saat sürdü.',
      quizOptions: [
        'yemek sonrası masa başı sohbeti',
        'hızlı ayaküstü atıştırmalık',
        'akşam yemeği rezervasyonu',
      ],
      correctIndex: 0,
      targetLang: 'es',
      nativeLang: 'tr',
      examTags: ['DELE B2', 'Cultural'],
      nuanceNative:
        'İspanyol kültüründe yemeğin bitmesi kalkmak anlamına gelmez; sohbet yemeğin en keyifli bölümüdür.',
      gifQuery: 'friends coffee dinner table conversation',
    },
  },
  {
    pair: 'de-ja',
    wordSlug: 'komorebi',
    nativeLang: 'de',
    targetLang: 'ja',
    card: {
      id: 'learn-de-ja-komorebi',
      category: 'vocabulary',
      word: '木漏れ日',
      phonetic: '/ko.mo.ɾe.bi/',
      romanization: 'komorebi',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['陽光 (yōkō)', '木陰の光'],
      meaningTr: 'Sonnenlicht, das durch Baumblätter fällt',
      definitionEn:
        'Sunlight filtering delicately through the leaves and branches of trees.',
      exampleEn: '森を歩くと、美しい木漏れ日が地面を照らしていた。',
      exampleTr:
        'Als wir durch den Wald gingen, beleuchtete sanftes Komorebi den Waldboden.',
      quizOptions: [
        'Sonnenlicht, das durch Baumblätter fällt',
        'Erster Morgennebel über dem Meer',
        'Plötzlicher Sommerregen am Abend',
      ],
      correctIndex: 0,
      targetLang: 'ja',
      nativeLang: 'de',
      examTags: ['JLPT N2', 'Poetic'],
      nuanceNative:
        'Im Deutschen oft poetisch umschrieben; das japanische Wort vereint Baum (木), hindurchscheinen (漏れ) und Sonne (日).',
      gifQuery: 'sunlight filtering through forest leaves',
    },
  },
  {
    pair: 'en-ja',
    wordSlug: 'tsundoku',
    nativeLang: 'en',
    targetLang: 'ja',
    card: {
      id: 'learn-en-ja-tsundoku',
      category: 'vocabulary',
      word: '積ん読',
      phonetic: '/tsɯn.do.kɯ/',
      romanization: 'tsundoku',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['積読', '未読書'],
      meaningTr: 'buying books and letting them pile up unread',
      definitionEn:
        'The habit of acquiring reading materials and letting them stack up in your home without reading them yet.',
      exampleEn: '本棚の横に積ん読の本が山積みになっている。',
      exampleTr: 'There is a tall pile of tsundoku books sitting right beside my bookshelf.',
      quizOptions: [
        'buying books and letting them pile up unread',
        'memorizing an entire novel in one night',
        'reading aloud in a quiet library',
      ],
      correctIndex: 0,
      targetLang: 'ja',
      nativeLang: 'en',
      examTags: ['JLPT N2', 'Daily Culture'],
      nuanceNative:
        'Blends tsumu (to pile up) with doku (reading)—lighthearted rather than guilty.',
      gifQuery: 'stack of books cozy reading corner',
    },
  },
  {
    pair: 'tr-de',
    wordSlug: 'fernweh',
    nativeLang: 'tr',
    targetLang: 'de',
    card: {
      id: 'learn-tr-de-fernweh',
      category: 'vocabulary',
      word: 'Fernweh',
      phonetic: '/ˈfɛʁn.veː/',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['Reiselust', 'Wanderlust'],
      meaningTr: 'uzak diyarlara duyulan özlem, gezme arzusu',
      definitionEn:
        'An ache or deep longing for distant, unfamiliar places—the opposite of homesickness.',
      exampleEn: 'Wenn ich Weltkarten ansehe, bekomme ich sofort Fernweh.',
      exampleTr: 'Dünya haritalarına baktığımda hemen uzaklara gitme özlemi duyuyorum.',
      quizOptions: [
        'uzak diyarlara duyulan özlem, gezme arzusu',
        'evden çıkma korkusu',
        'geçmiş yıllara duyulan pişmanlık',
      ],
      correctIndex: 0,
      targetLang: 'de',
      nativeLang: 'tr',
      examTags: ['Goethe B2', 'Cultural'],
      nuanceNative:
        'Heimweh (sıla hasreti) kelimesinin tam zıttı olarak Almancada "uzak hasreti" anlamında kullanılır.',
      gifQuery: 'train window mountains travel journey',
    },
  },
  {
    pair: 'tr-fr',
    wordSlug: 'flaneur',
    nativeLang: 'tr',
    targetLang: 'fr',
    card: {
      id: 'learn-tr-fr-flaneur',
      category: 'vocabulary',
      word: 'flâneur',
      phonetic: '/flɑ.nœʁ/',
      partOfSpeech: 'isim',
      cefrLevel: 'C1',
      synonyms: ['promeneur', 'observateur'],
      meaningTr: 'şehri amaçsızca ve gözlemleyerek gezen aylak gezgin',
      definitionEn:
        'A leisurely stroller who wanders city streets to observe modern urban life without rushing.',
      exampleEn: 'Tel un flâneur parisien, il observait la vie des boulevards.',
      exampleTr: 'Bir Paris gezgini gibi bulvarlardaki gündelik hayatı sakince gözlemliyordu.',
      quizOptions: [
        'şehri amaçsızca ve gözlemleyerek gezen gezgin',
        'maraton koşucusu',
        'sabah işe yetişen yolcu',
      ],
      correctIndex: 0,
      targetLang: 'fr',
      nativeLang: 'tr',
      examTags: ['DALF C1', 'Literature'],
      nuanceNative:
        'Baudelaire ve Walter Benjamin ile edebiyata kazandırılmış, acelesiz kent gözlemcisi kavramıdır.',
      gifQuery: 'paris street cafe walking morning',
    },
  },
  {
    pair: 'en-ko',
    wordSlug: 'nunchi',
    nativeLang: 'en',
    targetLang: 'ko',
    card: {
      id: 'learn-en-ko-nunchi',
      category: 'vocabulary',
      word: '눈치',
      phonetic: '/nun.tɕʰi/',
      romanization: 'nunchi',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['감각', '분위기 파악'],
      meaningTr: 'social intuition to read the room and sense unspoken moods',
      definitionEn:
        'The subtle emotional intelligence used to gauge others’ feelings and the mood of a room without needing explicit words.',
      exampleEn: '그는 눈치가 빨라서 분위기를 금방 파악한다.',
      exampleTr: 'He has quick nunchi, so he reads the room almost immediately.',
      quizOptions: [
        'social intuition to read the room',
        'speaking louder than everyone else',
        'taking detailed meeting minutes',
      ],
      correctIndex: 0,
      targetLang: 'ko',
      nativeLang: 'en',
      examTags: ['TOPIK II', 'Daily Culture'],
      nuanceNative:
        'Literally combines nun (eye) and chi (measure)—high nunchi is praised as social grace.',
      gifQuery: 'people talking coffee social listening',
    },
  },
  {
    pair: 'tr-it',
    wordSlug: 'sprezzatura',
    nativeLang: 'tr',
    targetLang: 'it',
    card: {
      id: 'learn-tr-it-sprezzatura',
      category: 'vocabulary',
      word: 'sprezzatura',
      phonetic: '/spret.tsaˈtu.ra/',
      partOfSpeech: 'isim',
      cefrLevel: 'C1',
      synonyms: ['naturalezza', 'disinvoltura'],
      meaningTr: 'çabasız görünen ustalık ve doğal zarafet',
      definitionEn:
        'Studied nonchalance—making difficult art, craft, or elegance look effortless.',
      exampleEn: 'Suonava il pianoforte con straordinaria sprezzatura.',
      exampleTr: 'Piyanoyu olağanüstü bir çabasız ustalıkla çalıyordu.',
      quizOptions: [
        'çabasız görünen ustalık ve doğal zarafet',
        'aşırı süslü ve gergin davranış',
        'aceleyle yapılmış hatalı iş',
      ],
      correctIndex: 0,
      targetLang: 'it',
      nativeLang: 'tr',
      examTags: ['CILS C1', 'Design & Art'],
      nuanceNative:
        'Rönesans yazarı Castiglione tarafından tanımlanmıştır; arkasındaki yoğun emeği gizleyen zarafettir.',
      gifQuery: 'classical pianist effortless performance',
    },
  },
  {
    pair: 'tr-pt',
    wordSlug: 'saudade',
    nativeLang: 'tr',
    targetLang: 'pt',
    card: {
      id: 'learn-tr-pt-saudade',
      category: 'vocabulary',
      word: 'saudade',
      phonetic: '/sawˈda.dʒi/',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['nostalgia', 'melancolia'],
      meaningTr: 'uzaktaki bir şeye duyulan tatlı hüzünlü özlem',
      definitionEn:
        'A deep, bittersweet longing for someone, a place, or a moment that may never return.',
      exampleEn: 'Sinto muita saudade das tardes de verão no litoral.',
      exampleTr: 'Sahildeki o yaz akşamüstlerine karşı içimde derin ve tatlı bir özlem var.',
      quizOptions: [
        'uzaktaki bir şeye duyulan tatlı hüzünlü özlem',
        'ani öfke patlaması',
        'gelecek haftaya duyulan heyecan',
      ],
      correctIndex: 0,
      targetLang: 'pt',
      nativeLang: 'tr',
      examTags: ['CELPE-Bras', 'Cultural'],
      nuanceNative:
        'Portekiz ve Brezilya müziğinin (Fado ve Bossa Nova) kalbinde yer alan duygusal kavramdır.',
      gifQuery: 'ocean sunset nostalgia reflection',
    },
  },
  {
    pair: 'en-ar',
    wordSlug: 'tarab',
    nativeLang: 'en',
    targetLang: 'ar',
    card: {
      id: 'learn-en-ar-tarab',
      category: 'vocabulary',
      word: 'طرب',
      phonetic: '/tˤa.rab/',
      romanization: 'tarab',
      partOfSpeech: 'isim',
      cefrLevel: 'C1',
      synonyms: ['نشوة', 'بهجة موسيقية'],
      meaningTr: 'musical enchantment and emotional ecstasy',
      definitionEn:
        'A state of deep emotional rapture and aesthetic bliss awakened by music or poetry.',
      exampleEn: 'أثار صوت العود في القاعة حالة من الطرب الأصيل.',
      exampleTr: 'The sound of the oud stirred a state of authentic musical enchantment in the hall.',
      quizOptions: [
        'musical enchantment and emotional ecstasy',
        'complete silence in a desert',
        'rapid mechanical rhythm',
      ],
      correctIndex: 0,
      targetLang: 'ar',
      nativeLang: 'en',
      examTags: ['ALPT', 'Music & Poetry'],
      nuanceNative:
        'Describes the shared emotional resonance between performer and audience in classical Arabic music.',
      gifQuery: 'concert hall violin music atmosphere',
    },
  },
  {
    pair: 'tr-ru',
    wordSlug: 'toska',
    nativeLang: 'tr',
    targetLang: 'ru',
    card: {
      id: 'learn-tr-ru-toska',
      category: 'vocabulary',
      word: 'тоска',
      phonetic: '/tɐsˈka/',
      romanization: 'toska',
      partOfSpeech: 'isim',
      cefrLevel: 'C1',
      synonyms: ['грусть', 'уныние'],
      meaningTr: 'nedensiz ve derin varoluşsal iç sıkıntısı, özlem',
      definitionEn:
        'A dull ache of the soul—a vague, profound spiritual longing without a single obvious cause.',
      exampleEn: 'Осенний дождь иногда навевает тихую тоску.',
      exampleTr: 'Sonbahar yağmuru bazen insana sessiz ve derin bir hüzünlü özlem verir.',
      quizOptions: [
        'nedensiz ve derin varoluşsal iç sıkıntısı, özlem',
        'yüksek sesli kutlama sevinci',
        'fiziksel yorgunluk hissi',
      ],
      correctIndex: 0,
      targetLang: 'ru',
      nativeLang: 'tr',
      examTags: ['TORFL III', 'Literature'],
      nuanceNative:
        'Nabokov tarafından İngilizceye tek kelimeyle çevrilemez bir ruh hali olarak tanımlanmıştır.',
      gifQuery: 'rainy window autumn reflection',
    },
  },
  {
    pair: 'en-zh',
    wordSlug: 'yuanfen',
    nativeLang: 'en',
    targetLang: 'zh',
    card: {
      id: 'learn-en-zh-yuanfen',
      category: 'vocabulary',
      word: '缘分',
      phonetic: '/ɥɛn˧˥ fən˥˩/',
      romanization: 'yuánfèn',
      partOfSpeech: 'isim',
      cefrLevel: 'B2',
      synonyms: ['宿命', '机缘'],
      meaningTr: 'fated coincidence that brings two people together',
      definitionEn:
        'A binding destiny or serendipitous force thought to connect two people across time and chance.',
      exampleEn: '我们能在这座城市重逢，真是难得的缘分。',
      exampleTr: 'Reconnecting by chance in this city is truly rare yuanfen.',
      quizOptions: [
        'fated coincidence that brings people together',
        'strict business contract',
        'long-distance marathon race',
      ],
      correctIndex: 0,
      targetLang: 'zh',
      nativeLang: 'en',
      examTags: ['HSK 5', 'Cultural'],
      nuanceNative:
        'Refers not just to romance, but also lifelong friendships, mentors, and timely encounters.',
      gifQuery: 'city lights meeting serendipity',
    },
  },
  {
    pair: 'es-en',
    wordSlug: 'serendipity',
    nativeLang: 'es',
    targetLang: 'en',
    card: {
      id: 'learn-es-en-serendipity',
      category: 'vocabulary',
      word: 'serendipity',
      phonetic: '/ˌser.ənˈdɪp.ə.ti/',
      partOfSpeech: 'isim',
      cefrLevel: 'C1',
      synonyms: ['fortuity', 'happy accident'],
      meaningTr: 'serendipia; hallazgo afortunado e inesperado',
      definitionEn:
        'The occurrence of finding valuable or pleasant discoveries purely by happy chance while looking for something else.',
      exampleEn: 'The discovery of penicillin was a landmark moment of scientific serendipity.',
      exampleTr:
        'El descubrimiento de la penicilina fue un hito histórico de serendipia científica.',
      quizOptions: [
        'hallazgo afortunado e inesperado',
        'planificación matemática estricta',
        'error irreversible de laboratorio',
      ],
      correctIndex: 0,
      targetLang: 'en',
      nativeLang: 'es',
      examTags: ['C1 Advanced', 'Science & History'],
      nuanceNative:
        'Acuñada por Horace Walpole en 1754 inspirándose en un cuento persa sobre los príncipes de Serendip.',
      gifQuery: 'science discovery microscope lightbulb',
    },
  },
];

export async function getAllLearnPageEntries(): Promise<LearnPageEntry[]> {
  const entries: LearnPageEntry[] = [];
  const seenKeys = new Set<string>();

  const pushEntry = (entry: LearnPageEntry) => {
    const key = `${entry.pair}::${entry.wordSlug}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    entries.push(entry);
  };

  for (const showcase of CURATED_LEARN_SHOWCASE_CARDS) {
    pushEntry({
      ...showcase,
      isShowcase: true,
    });
  }

  for (const vocab of getVocabularyFacts()) {
    const wordSlug = slugifyLearnWord(vocab.word);
    pushEntry({
      pair: 'tr-en',
      wordSlug,
      nativeLang: 'tr',
      targetLang: 'en',
      card: {
        ...vocab,
        nativeLang: 'tr',
        targetLang: 'en',
      },
      isShowcase: false,
    });
  }

  for (const projected of getAllStarterVocabProjectedCards()) {
    const baseSlug = slugifyLearnWord(projected.card.romanization || projected.card.word);
    const key = `${projected.pair}::${baseSlug}`;
    const wordSlug = seenKeys.has(key) ? `${baseSlug}-${projected.conceptId}` : baseSlug;
    pushEntry({
      pair: projected.pair,
      wordSlug,
      nativeLang: projected.nativeLang,
      targetLang: projected.targetLang,
      card: projected.card,
      isShowcase: false,
    });
  }

  const dbResult = await getVocabularyCardsFilteredServer({ limit: 500 }).catch(() => ({
    source: 'local' as const,
    vocabulary: [] as VocabularyCard[],
  }));

  for (const card of dbResult.vocabulary) {
    const rawNative = (card.nativeLang || 'tr').toLowerCase();
    const rawTarget = (card.targetLang || 'en').toLowerCase();
    if (!isEnabledLanguage(rawNative) || !isEnabledLanguage(rawTarget)) continue;
    if (rawNative === rawTarget) continue;
    const wordSlug = slugifyLearnWord(card.romanization || card.word);
    pushEntry({
      pair: `${rawNative}-${rawTarget}`,
      wordSlug,
      nativeLang: rawNative,
      targetLang: rawTarget,
      card,
      isShowcase: false,
    });
  }

  return entries;
}

const STATIC_A1_STARTER_PAIR_LIMIT = 24;

/**
 * Returns a bounded static-param list for `app/learn/[pair]/[wordSlug]/page.tsx`:
 * all curated showcase cards, existing `tr-en` bundled cards, and a bounded A1 starter subset.
 * All remaining projected pair pages resolve dynamically via ISR (`revalidate = 3600`).
 */
export function getStaticLearnPageParams(): Array<{ pair: string; wordSlug: string }> {
  const params: Array<{ pair: string; wordSlug: string }> = [];
  const seen = new Set<string>();

  const pushParam = (pair: string, wordSlug: string) => {
    const key = `${pair}::${wordSlug}`;
    if (seen.has(key)) return;
    seen.add(key);
    params.push({ pair, wordSlug });
  };

  for (const showcase of CURATED_LEARN_SHOWCASE_CARDS) {
    pushParam(showcase.pair, showcase.wordSlug);
  }

  for (const vocab of getVocabularyFacts()) {
    pushParam('tr-en', slugifyLearnWord(vocab.word));
  }

  const starterPairs: Array<[EnabledLanguageCode, EnabledLanguageCode]> = [
    ['es', 'de'],
    ['ja', 'fr'],
  ];
  for (const code of ENABLED_LANG_CODES) {
    if (code !== 'en') {
      starterPairs.push(['en', code]);
      starterPairs.push([code, 'en']);
    }
  }

  let addedStarter = 0;
  for (const [nativeLang, targetLang] of starterPairs) {
    if (addedStarter >= STATIC_A1_STARTER_PAIR_LIMIT) break;
    const projected = projectStarterVocabCardsForPair(nativeLang, targetLang);
    const firstA1 = projected.find((item) => item.card.cefrLevel === 'A1');
    if (!firstA1) continue;
    const baseSlug = slugifyLearnWord(firstA1.card.romanization || firstA1.card.word);
    const key = `${firstA1.pair}::${baseSlug}`;
    const wordSlug = seen.has(key) ? `${baseSlug}-${firstA1.conceptId}` : baseSlug;
    pushParam(firstA1.pair, wordSlug);
    addedStarter += 1;
  }

  return params;
}

export async function resolveLearnPageEntry(
  rawPair: string,
  rawWordSlug: string
): Promise<{ entry: LearnPageEntry | null; related: LearnPageEntry[] }> {
  const parsedPair = parseLearnPairParam(rawPair);
  if (!parsedPair) {
    return { entry: null, related: [] };
  }

  let decodedSlug: string;
  try {
    decodedSlug = decodeURIComponent(rawWordSlug);
  } catch {
    decodedSlug = rawWordSlug;
  }

  const normalizedSlug = slugifyLearnWord(decodedSlug);
  const rawLower = decodedSlug.trim().toLowerCase();
  const entries = await getAllLearnPageEntries();

  const matched = entries.find((item) => {
    if (item.pair !== parsedPair.pair) return false;
    return (
      item.wordSlug === normalizedSlug ||
      item.wordSlug === rawLower ||
      item.card.word.trim().toLowerCase() === rawLower ||
      item.card.id.trim().toLowerCase() === rawLower ||
      (item.card.romanization && item.card.romanization.trim().toLowerCase() === rawLower)
    );
  });

  if (!matched) {
    return { entry: null, related: [] };
  }

  const samePair = entries.filter(
    (item) => item.pair === matched.pair && item.wordSlug !== matched.wordSlug
  );
  const showcases = entries.filter(
    (item) => item.isShowcase && `${item.pair}::${item.wordSlug}` !== `${matched.pair}::${matched.wordSlug}`
  );
  const related = [...samePair, ...showcases].slice(0, 6);

  return { entry: matched, related };
}
