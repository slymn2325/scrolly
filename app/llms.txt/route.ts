import { NextResponse } from 'next/server';
import { CATEGORIES, VOCABULARY_META } from '@/i18n/translations';
import { THEMATIC_COLLECTIONS } from '@/lib/collections';
import { getAllFactsServer } from '@/lib/db';
import {
  CANONICAL_ORIGIN,
  buildDirectAnswerSummary,
  getIndexableFactLanguages,
  getTranslatedFactCountByLang,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import {
  ALL_LANGUAGES,
  ENABLED_LANGUAGES,
  isEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { CURATED_LEARN_SHOWCASE_CARDS } from '@/lib/learnPages';
import type { FactCard } from '@/types/fact';
import { categoryIdToRouteSlug, factHasLocale } from '@/utils/factsData';

export const revalidate = 3600;

export async function GET() {
  const allFacts = await getAllFactsServer();
  const seenSlugs = new Set<string>();
  const verifiedFacts: Array<{ fact: FactCard; slug: string }> = [];

  for (const fact of allFacts) {
    const slug = indexableFactSlug(fact);
    if (!slug || !factHasLocale(fact, 'tr') || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);
    verifiedFacts.push({ fact, slug });
  }
  const verifiedTrCount = verifiedFacts.length;
  const verifiedFactList = verifiedFacts.map((item) => item.fact);
  const indexableLangCodes = getIndexableFactLanguages(verifiedFactList);
  const translatedCountsByLang = getTranslatedFactCountByLang(verifiedFactList);
  const activeFactLanguages = ENABLED_LANGUAGES.filter(
    (l): l is (typeof ENABLED_LANGUAGES)[number] & { code: EnabledLanguageCode } =>
      isEnabledLanguage(l.code) && indexableLangCodes.includes(l.code)
  );

  const factCategories = CATEGORIES.filter((cat) => cat.id !== 'all');
  const wave2Languages = ALL_LANGUAGES.filter((l) => !l.enabled);
  const lastUpdated = new Date().toISOString().slice(0, 10);

  const lines: string[] = [
    '# Scrolly',
    '',
    `> Scrolly (${CANONICAL_ORIGIN}) is a free multilingual reels-style micro-learning Progressive Web App (PWA) with verified indexable fact pages in ${activeFactLanguages.length} active languages (${activeFactLanguages.map((l) => l.code).join(', ')}) across 18 knowledge categories (17 primary-source fact disciplines + Language Lab 2.0). Every vertical card pairs a 40–60 word BLUF answer summary, structured numerical facts, primary institutional citations, interactive Quick Guess calibration curves, Daily Triple Guess (/daily), SM-2 spaced repetition, /challenge/[code] async quiz challenges, Scrolla Arena (1v1 & 3–40 player classrooms), and private Friend Leagues.`,
    '',
    `> Scrolly (${CANONICAL_ORIGIN}); ${activeFactLanguages.length} aktif dilde doğrulanmış bilgi kartları ve 18 kategori (17 bilimsel keşif kategorisi + Language Lab 2.0) ile birincil kaynaklı mikro-öğrenme kartları, Günün 3'lü Tahmini (/daily), Günün Tahmini (Daily Shared Guess), tematik koleksiyonlar (/collections/), etkileşimli kelime sayfaları (/learn/), /challenge/[code] meydan okuma quizleri, Scrolla Arena ve Arkadaş Ligim (Friend Leagues) sunan ücretsiz bir PWA platformudur.`,
    '',
    `- Last-Updated: ${lastUpdated}`,
    `- Canonical Domain: ${CANONICAL_ORIGIN}`,
    `- Editorial Contact: contact@scrolly.live`,
    `- Active Languages: ${activeFactLanguages.length} (${activeFactLanguages.map((l) => `${l.code}: ${translatedCountsByLang[l.code]}`).join(', ')})`,
    `- Wave-2 Ready Languages: ${wave2Languages.length} (${wave2Languages.map((l) => l.code).join(', ')})`,
    `- Total Categories: ${factCategories.length + 1} (${factCategories.length} fact categories + Language Lab 2.0)`,
    `- Verified Fact Cards: ${verifiedTrCount}`,
    '',
    '## Editorial Verification Policy',
    '',
    '- Every scientific, historical, and statistical claim cites a primary institutional or peer-reviewed source (NASA, ESA, Nature, Science, PubMed/NIH, NIST, APA, Smithsonian, Encyclopaedia Britannica, Oxford, Guinness World Records) via Schema.org `citation` and `isBasedOn`.',
    '- Numerical measurements, units, and ranges are independently checked against primary literature; thin or unverified translations are excluded from canonical hreflang and sitemaps.',
    '- Reader corrections submitted to `contact@scrolly.live` or `/contact` are reviewed and updated directly in Postgres.',
    '',
    `## Active Languages (${activeFactLanguages.length}) & Language Lab 2.0`,
    '',
    ...activeFactLanguages.map(
      (lang) =>
        `- **${lang.nativeName} (${lang.englishName}, \`${lang.code}\` / \`${lang.bcp47}\`):** ${translatedCountsByLang[lang.code]} verified fact cards, ${lang.dir.toUpperCase()} layout${lang.needsRomanization ? ', IPA + romanization support' : ''}, native UI & Language Lab 2.0 target/native pair ready.`
    ),
    '',
    '## Core Pages, Interactive Modes & Open Data API',
    '',
    `- [Scrolly Interactive Feed (TR)](${CANONICAL_ORIGIN}/): Main Turkish reels-style discovery stream with Quick Guess, Daily Shared Guess (Günün Tahmini), CLIL word highlights, and SM-2 spaced repetition.`,
    `- [Scrolly Interactive Feed (EN)](${CANONICAL_ORIGIN}/en): Full English discovery feed with primary citations, calibration bell curves, and memory quizzes.`,
    `- [Daily Triple Guess / Günün 3'lü Tahmini (/daily)](${CANONICAL_ORIGIN}/daily): Deterministic UTC-date 3-step numerical estimation challenge with intuition scoring, streaks, and spoiler-free emoji sharing.`,
    `- [Language Lab 2.0 (/learn/[pair]/[wordSlug])](${CANONICAL_ORIGIN}/learn/tr-es/sobremesa): Any-to-any multilingual vocabulary pages with IPA/romanization, 1.0x/0.7x BCP-47 audio, Web Speech pronunciation checks, and DefinedTerm JSON-LD.`,
    `- [Thematic Collections (/collections/[slug])](${CANONICAL_ORIGIN}/collections/space-mysteries): Curated multi-card learning collections with CollectionPage + ItemList schema.`,
    `- [Async Quiz Challenges (/challenge/[code])](${CANONICAL_ORIGIN}/challenge/[code]): Shareable head-to-head challenge links preserving exact question snapshots.`,
    `- [Scrolla Arena & 1v1 Live Trivia](${CANONICAL_ORIGIN}/?tab=duel): Real-time 1v1 duels and 3–40 player classroom/livestream trivia arenas.`,
    `- [Explorer Leaderboard & Friend Leagues (Arkadaş Ligim)](${CANONICAL_ORIGIN}/?tab=leaderboard): Live daily, weekly, and all-time XP rankings alongside private Friend & Class Mini Leagues.`,
    `- [Open Data Fact JSON API (/api/public/facts/[slug].json)](${CANONICAL_ORIGIN}/api/public/facts/antarctic-icefish-has-transparent-blood-zero-hemoglobin.json): Rate-limited structured open-data JSON returning verified summaries, numerical values, units, primary citations, and available translations.`,
    `- [Full Verified Knowledge Corpus (llms-full.txt)](${CANONICAL_ORIGIN}/llms-full.txt): Complete plain-text Markdown export of verified fact cards, editorial rules, and FAQs.`,
    '',
    '## Sitemaps',
    '',
    `- [Master Sitemap Index](${CANONICAL_ORIGIN}/sitemap.xml)`,
    `- [Facts XML Sitemap](${CANONICAL_ORIGIN}/sitemap-facts.xml)`,
    `- [Language Lab XML Sitemap](${CANONICAL_ORIGIN}/sitemap-learn.xml)`,
    `- [Categories XML Sitemap](${CANONICAL_ORIGIN}/sitemap-categories.xml)`,
    `- [Collections XML Sitemap](${CANONICAL_ORIGIN}/sitemap-collections.xml)`,
    '',
    '## Curated Thematic Collections (`/collections/`)',
    '',
    ...THEMATIC_COLLECTIONS.map(
      (c) =>
        `- [${c.title.en} / ${c.title.tr}](${CANONICAL_ORIGIN}/collections/${c.slug}): ${c.description.en}`
    ),
    '',
    '## Featured Language Lab 2.0 Pages (`/learn/`)',
    '',
    ...CURATED_LEARN_SHOWCASE_CARDS.slice(0, 8).map(
      (item) =>
        `- [${item.card.word} (${item.nativeLang.toUpperCase()}→${item.targetLang.toUpperCase()})](${CANONICAL_ORIGIN}/learn/${item.pair}/${item.wordSlug}): ${item.card.meaningTr} — ${item.card.definitionEn}`
    ),
    '',
    `## All 18 Categories (${factCategories.length} Fact Archives + Language Lab 2.0)`,
    '',
    ...factCategories.flatMap((cat) => {
      const slug = categoryIdToRouteSlug(cat.id);
      return [
        `- [${cat.label.en} (EN)](${CANONICAL_ORIGIN}/en/category/${slug}): ${cat.description.en}`,
        `- [${cat.label.tr} (TR)](${CANONICAL_ORIGIN}/category/${slug}): ${cat.description.tr}`,
      ];
    }),
    `- [${VOCABULARY_META.label.en} / ${VOCABULARY_META.label.tr} (Language Lab 2.0)](${CANONICAL_ORIGIN}/?category=vocabulary): ${VOCABULARY_META.description.en}`,
    '',
    '## Top 30 Verified Fact Cards',
    '',
    ...verifiedFacts.slice(0, 30).map(({ fact, slug }) => {
      const summary = buildDirectAnswerSummary(fact.en, 'en')
        .replace(/\s+/g, ' ')
        .trim();
      const sourceName =
        fact.en.sourceName || fact.tr.sourceName || fact.sourceName || 'Verified Archive';
      return `- **${fact.en.title} / ${fact.tr.title}** — ${summary} (Source: ${sourceName}) | EN: ${CANONICAL_ORIGIN}/en/fact/${slug} | TR: ${CANONICAL_ORIGIN}/fact/${slug}`;
    }),
    '',
    '## Policies & Contact',
    '',
    `- [About Scrolly & Editorial Methodology](${CANONICAL_ORIGIN}/about): Primary source verification workflow, editorial standards, and FAQ.`,
    `- [Contact & Source Corrections](${CANONICAL_ORIGIN}/contact): Official editorial desk (contact@scrolly.live) for source corrections and feedback.`,
    `- [Privacy & Cookie Policy](${CANONICAL_ORIGIN}/privacy): Local-first storage, optional passwordless email OTP sync, offline PWA caching, and analytics disclosures.`,
    `- [Terms of Use & Educational Disclaimer](${CANONICAL_ORIGIN}/terms): Service terms and educational disclaimer.`,
  ];

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
