import type { CategoryId, FactCard } from '@/types/fact';
import { getFactPrimarySlug, isRetiredDuplicateFact } from '@/utils/factsData';

export const COLLECTION_SLUGS = [
  'space-mysteries',
  'mind-illusions',
  'everyday-physics',
  'word-origins',
  'human-body-secrets',
] as const;

export type CollectionSlug = (typeof COLLECTION_SLUGS)[number];

export interface ThematicCollectionMeta {
  slug: CollectionSlug;
  emoji: string;
  accentColor: string;
  categories: readonly CategoryId[];
  keywords: RegExp;
  title: { tr: string; en: string };
  documentTitle: { tr: string; en: string };
  description: { tr: string; en: string };
  leadBluf: { tr: string; en: string };
  updatedAt: string;
}

export const THEMATIC_COLLECTIONS: readonly ThematicCollectionMeta[] = [
  {
    slug: 'space-mysteries',
    emoji: '🪐',
    accentColor: '#7C3AED',
    categories: ['space'],
    keywords:
      /black hole|exoplanet|venus|jupiter|saturn|neutron|mars|olympus|diamond|cosmos|planet|uzay|kara delik|gezegen/i,
    title: {
      tr: 'Uzay Gizemleri ve Kozmik Paradokslar',
      en: 'Space Mysteries & Cosmic Paradoxes',
    },
    documentTitle: {
      tr: 'Uzay Gizemleri — Kozmik Paradokslar Koleksiyonu | Scrolly',
      en: 'Space Mysteries — Curated Astronomy Collection | Scrolly',
    },
    description: {
      tr: 'Kara delikler, ötegezegenler, elmas yağmuru ve kozmik paradokslar. NASA ve ESA kaynaklarıyla doğrulanmış uzay keşifleri koleksiyonu ve anlık quizler.',
      en: 'Explore black holes, exoplanets, diamond rain, and cosmic paradoxes in this curated astronomy collection backed by NASA and ESA primary sources.',
    },
    leadBluf: {
      tr: 'Güneş Sisteminden derin uzaydaki nötron yıldızlarına kadar evrenin en şaşırtıcı fiziksel uç noktalarını bir araya getiren bu koleksiyon, NASA ve ESA görev verilerine dayalı doğrulanmış mikro keşiflerden oluşur.',
      en: 'Spanning from extreme planetary climates inside our Solar System to ultra-dense neutron stars, this curated astronomy collection brings together primary-source NASA and ESA discoveries in concise interactive cards.',
    },
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
  {
    slug: 'mind-illusions',
    emoji: '🧠',
    accentColor: '#8B5CF6',
    categories: ['psychology', 'philosophy', 'statistics'],
    keywords:
      /bias|illusion|paradox|bayes|cognitive|brain|memory|perception|yanılsama|önyargı|paradoks|olasılık|zihin/i,
    title: {
      tr: 'Zihin Yanılsamaları, Önyargılar ve Paradokslar',
      en: 'Mind Illusions, Biases & Paradoxes',
    },
    documentTitle: {
      tr: 'Zihin Yanılsamaları — Bilişsel Önyargı Kartları | Scrolly',
      en: 'Mind Illusions — Cognitive Biases & Paradoxes | Scrolly',
    },
    description: {
      tr: 'Algı yanılsamaları, olasılık paradoksları ve karar alma önyargıları. APA ve hakemli çalışmalarla doğrulanmış psikoloji ve mantık kartları koleksiyonu.',
      en: 'Discover cognitive biases, optical illusions, and probability paradoxes in a curated psychology and logic collection verified with primary research.',
    },
    leadBluf: {
      tr: 'İnsan beyninin neden olasılıkları yanlış sezdiğini, hafızayı nasıl yeniden kurguladığını ve bilişsel kısa yolların kararlarımızı nasıl yönlendirdiğini gösteren doğrulanmış psikoloji ve mantık kartları.',
      en: 'Why human intuition misfires on probability, reconstructs memories, and leans on cognitive shortcuts—curated from peer-reviewed psychology, philosophy, and statistical paradox research.',
    },
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
  {
    slug: 'everyday-physics',
    emoji: '⚙️',
    accentColor: '#2563EB',
    categories: ['everyday_physics', 'science'],
    keywords:
      /physics|wave|bubble|pitch|viscosity|resonance|optics|quantum|water|friction|fizik|dalga|köpük|optik|kuantum/i,
    title: {
      tr: 'Gündelik Fizik: Sıradan Nesnelerin Gizli Bilimi',
      en: 'Everyday Physics: Hidden Science of Daily Life',
    },
    documentTitle: {
      tr: 'Gündelik Fizik — Günlük Hayatın Bilim Sırları | Scrolly',
      en: 'Everyday Physics — Hidden Science of Daily Life | Scrolly',
    },
    description: {
      tr: 'Sabun köpüğünden akustik rezonansa, suyun faz geçişlerinden sürtünme fiziğine kadar günlük hayatı yöneten bilimsel kurallar ve kaynaklı kartlar.',
      en: 'Uncover soap-film optics, acoustic resonance, fluid mechanics, and hidden everyday physics phenomena in this source-checked micro-learning set.',
    },
    leadBluf: {
      tr: 'Kahve fincanındaki akustik frekanslardan sabun köpüğündeki ışık girişimine ve yüzlerce yıllık zift damlası deneyine kadar gündelik dünyanın arkasındaki şaşırtıcı fizik yasaları.',
      en: 'From acoustic resonances inside a coffee mug and thin-film interference on soap bubbles to century-long fluid viscosity experiments, explore the hidden physics shaping ordinary objects.',
    },
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
  {
    slug: 'word-origins',
    emoji: '📜',
    accentColor: '#4F46E5',
    categories: ['etymology', 'mythology', 'history'],
    keywords:
      /word|etymology|language|origin|ancient|myth|history|kelime|köken|etimoloji|mitoloji|antik|tarih/i,
    title: {
      tr: 'Kelime Kökenleri, Etimoloji ve Kültür Tarihi',
      en: 'Word Origins, Etymology & Cultural Lore',
    },
    documentTitle: {
      tr: 'Kelime Kökenleri — Etimoloji ve Mitoloji Arşivi | Scrolly',
      en: 'Word Origins — Etymology, Myths & Language Lore | Scrolly',
    },
    description: {
      tr: 'Dillerin tarihsel evrimi, unutulmuş sözcük kökleri ve kadim mitolojilerin günümüz kelimelerine bıraktığı izler. Oxford ve etimoloji arşivlerinden.',
      en: 'Trace ancient etymologies, lost word meanings, and mythological roots behind modern vocabulary in this verified language and history collection.',
    },
    leadBluf: {
      tr: 'Günlük dilde farkında olmadan kullandığımız sözcüklerin antik uygarlıklara, ticaret yollarına ve mitolojik öykülere uzanan şaşırtıcı yolculuğunu belgeleyen etimoloji ve tarih derlemesi.',
      en: 'Trace how everyday modern terms traveled across ancient trade routes, shifting dialects, and classical mythology in this verified etymology, history, and cultural lore collection.',
    },
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
  {
    slug: 'human-body-secrets',
    emoji: '🫀',
    accentColor: '#E11D48',
    categories: ['human_body', 'food_science'],
    keywords:
      /heart|brain|neuron|cell|dna|blood|body|eye|sleep|taste|kalp|beyin|hücre|kan|vücut|göz/i,
    title: {
      tr: 'İnsan Vücudunun Sırları: Biyoloji ve Nörobilim',
      en: 'Human Body Secrets: Biology & Neuroscience',
    },
    documentTitle: {
      tr: 'İnsan Vücudu Sırları — Nörobilim ve Biyoloji | Scrolly',
      en: 'Human Body Secrets — Neuroscience & Physiology | Scrolly',
    },
    description: {
      tr: 'Nöron ağlarından bağışıklık tepkilerine, duyu sınırlarından metabolizma sırlarına kadar insan anatomisinin NIH ve Nature kaynaklı şaşırtıcı gerçekleri.',
      en: 'Explore brain plasticity, cellular resilience, sensory thresholds, and human physiology secrets curated from NIH, Nature, and peer-reviewed studies.',
    },
    leadBluf: {
      tr: 'Beynin enerji bütçesinden mikroskobik hücresel savunma hatlarına ve tat-koku duyularının biyokimyasına kadar insan biyolojisinin NIH ve Nature yayınlarıyla doğrulanan sıra dışı verileri.',
      en: 'Discover how the human nervous system, sensory chemistry, and cellular defenses operate under extreme constraints—verified against NIH, PubMed, and Nature research archives.',
    },
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
];

export function isCollectionSlug(slug: string): slug is CollectionSlug {
  return (COLLECTION_SLUGS as readonly string[]).includes(slug);
}

export function getCollectionBySlug(slug: string): ThematicCollectionMeta | null {
  const clean = slug.trim().toLowerCase();
  return THEMATIC_COLLECTIONS.find((item) => item.slug === clean) ?? null;
}

export function selectFactsForCollection(
  collection: ThematicCollectionMeta,
  allFacts: FactCard[],
  limit = 12
): FactCard[] {
  const catSet = new Set<string>(collection.categories);
  const scored: Array<{ fact: FactCard; score: number }> = [];
  const seen = new Set<string>();

  for (const fact of allFacts) {
    if (isRetiredDuplicateFact(fact)) continue;
    const primarySlug = getFactPrimarySlug(fact);
    if (!primarySlug || seen.has(primarySlug)) continue;
    seen.add(primarySlug);

    const hay = `${fact.en.title} ${fact.en.factText} ${fact.tr.title} ${fact.tr.factText}`;
    const inCategory = catSet.has(fact.category);
    const keywordMatch = collection.keywords.test(hay);
    if (!inCategory && !keywordMatch) continue;

    const score = (inCategory ? 10 : 0) + (keywordMatch ? 4 : 0);
    scored.push({ fact, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.fact);
}
