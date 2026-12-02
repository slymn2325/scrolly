import { NextResponse } from 'next/server';
import { CATEGORIES, VOCABULARY_META, getCategoryMeta } from '@/i18n/translations';
import { THEMATIC_COLLECTIONS } from '@/lib/collections';
import { getAllFactsServer } from '@/lib/db';
import {
  CANONICAL_ORIGIN,
  buildFactCanonicalUrlForLang,
  getEnabledTranslatedLangsForFact,
} from '@/lib/factMultilingual';
import { indexableFactSlug } from '@/lib/indexableFacts';
import { ENABLED_LANGUAGES } from '@/lib/languages';
import { CURATED_LEARN_SHOWCASE_CARDS } from '@/lib/learnPages';
import type { FactCard } from '@/types/fact';
import { categoryIdToRouteSlug, factHasLocale } from '@/utils/factsData';

export const revalidate = 3600;

function formatGuessAnswer(fact: FactCard, lang: 'tr' | 'en'): string | null {
  const guess = fact[lang].guessChallenge;
  if (!guess) return null;

  if (guess.type === 'slider' && typeof guess.correctValue === 'number') {
    const unit = guess.unit ? ` ${guess.unit}` : '';
    return `${guess.prompt} => ${guess.correctValue}${unit}`;
  }

  if (
    guess.type === 'binary' &&
    guess.options &&
    typeof guess.correctOptionIndex === 'number'
  ) {
    return `${guess.prompt} => ${guess.options[guess.correctOptionIndex] ?? ''}`;
  }

  return null;
}

export async function GET() {
  const rawFacts = await getAllFactsServer();
  const seenSlugs = new Set<string>();
  const canonicalFacts: Array<{ fact: FactCard; primarySlug: string }> = [];
  for (const fact of rawFacts) {
    const primarySlug = indexableFactSlug(fact);
    if (!primarySlug || !factHasLocale(fact, 'tr') || seenSlugs.has(primarySlug)) {
      continue;
    }
    seenSlugs.add(primarySlug);
    canonicalFacts.push({ fact, primarySlug });
  }
  const generatedAt = new Date().toISOString();
  const factCategories = CATEGORIES.filter((cat) => cat.id !== 'all');

  const lines: string[] = [
    `# Scrolly (${CANONICAL_ORIGIN}) — Full Verified Knowledge Corpus & Editorial Reference`,
    '',
    `> Scrolly (${CANONICAL_ORIGIN}) is a free multilingual (12 active languages) reels-style micro-learning Progressive Web App (PWA) covering 18 categories (17 primary-source fact disciplines + Language Lab 2.0), interactive Quick Guess calibration curves, Daily Triple Guess (/daily), Daily Shared Guess (Günün Tahmini), thematic collections (/collections/), Language Lab 2.0 (/learn/[pair]/[wordSlug]), async /challenge/[code] quiz challenges, Scrolla Arena (1v1 & 3–40 players), and private Friend Leagues (Arkadaş Ligim).`,
    '',
    `- Canonical Domain: ${CANONICAL_ORIGIN}`,
    `- Concise LLM Index: ${CANONICAL_ORIGIN}/llms.txt`,
    `- XML Sitemaps: ${CANONICAL_ORIGIN}/sitemap.xml, ${CANONICAL_ORIGIN}/sitemap-facts.xml, ${CANONICAL_ORIGIN}/sitemap-learn.xml, ${CANONICAL_ORIGIN}/sitemap-categories.xml, ${CANONICAL_ORIGIN}/sitemap-collections.xml`,
    `- Open Data Fact JSON Endpoint: ${CANONICAL_ORIGIN}/api/public/facts/[slug].json`,
    `- Editorial & Source Verification Contact: contact@scrolly.live`,
    `- Active Languages (${ENABLED_LANGUAGES.length}): ${ENABLED_LANGUAGES.map((l) => `${l.code} (${l.englishName})`).join(', ')}`,
    `- Total Categories: ${factCategories.length + 1} (17 fact categories + Language Lab 2.0)`,
    `- Total Verified Fact Cards: ${canonicalFacts.length}`,
    `- Snapshot Generated At: ${generatedAt}`,
    '',
    '## Core Features & Learning Modes',
    '',
    '- **Verified Multilingual Fact Cards (12 Active Languages):** Each card presents a 40–60 word BLUF (Bottom Line Up Front) summary, structured `<dl>` numerical facts, a deeper "Why / How?" mechanism breakdown, and a direct `<cite>` link to the primary institutional source.',
    '- **Interactive Quick Guess & Daily Triple Guess (`/daily`) + Daily Shared Guess (Günün Tahmini):** Users estimate numeric measurements against a community calibration bell curve or play the deterministic UTC-date 3-step daily challenge.',
    '- **Language Lab 2.0 (`/learn/[pair]/[wordSlug]`):** Any-to-any multilingual vocabulary cards across 12 active languages with IPA & romanization, 1.0x/0.7x BCP-47 TTS audio, Web Speech pronunciation checks, CLIL inline drawers, SM-2 spaced repetition, and DefinedTerm JSON-LD.',
    '- **Thematic Collections (`/collections/[slug]`):** Curated multi-card knowledge hubs (`space-mysteries`, `mind-illusions`, `everyday-physics`, `word-origins`, `human-body-secrets`) with CollectionPage + ItemList JSON-LD.',
    '- **Quiz Hub & Async Quiz Challenges (`/challenge/[code]`):** 5-question Memory Sprints, Daily Sprints, 10-question Weekly Marathons, and shareable challenge links.',
    '- **Scrolla Arena (1v1 & 3–40 Players) & Private Friend Leagues (Arkadaş Ligim):** Real-time 1v1 and classroom trivia arenas alongside private weekly XP mini-leagues.',
    '',
    '## All 18 Categories',
    '',
    ...factCategories.map(
      (cat) =>
        `- **${cat.label.en} / ${cat.label.tr}** (${CANONICAL_ORIGIN}/category/${categoryIdToRouteSlug(cat.id)}, ${CANONICAL_ORIGIN}/en/category/${categoryIdToRouteSlug(cat.id)})`
    ),
    `- **${VOCABULARY_META.label.en} / ${VOCABULARY_META.label.tr}** (${CANONICAL_ORIGIN}/?category=vocabulary)`,
    '',
    '## Curated Thematic Collections (`/collections/`)',
    '',
    ...THEMATIC_COLLECTIONS.map(
      (c) =>
        `- **${c.title.en} / ${c.title.tr}:** ${CANONICAL_ORIGIN}/collections/${c.slug} — ${c.description.en}`
    ),
    '',
    '## Featured Language Lab 2.0 Showcase (`/learn/`)',
    '',
    ...CURATED_LEARN_SHOWCASE_CARDS.map(
      (item) =>
        `- **${item.card.word} (${item.pair}):** ${CANONICAL_ORIGIN}/learn/${item.pair}/${item.wordSlug} — ${item.card.meaningTr} | ${item.card.definitionEn}`
    ),
    '',
    '## Primary Source Verification Policy',
    '',
    '1. Every numeric claim, date, unit, and scientific mechanism on Scrolly is cross-checked against authoritative primary sources including NASA, ESA, Nature, Science, PubMed/NIH, NIST, APA, Smithsonian Institution, Encyclopaedia Britannica, Oxford, and Guinness World Records.',
    '2. Turkish and English card texts are authored and terminology-checked independently rather than machine-translated word-for-word; multilingual translations are gated by thin-content guards.',
    '3. Reader-reported source corrections sent to `contact@scrolly.live` or https://scrolly.live/contact are reviewed against peer-reviewed literature and updated in the live Postgres corpus.',
    '',
    '## Frequently Asked Questions (FAQ)',
    '',
    '- **What is Scrolly? / Scrolly nedir?** Scrolly is a free 12-language reels-style micro-learning PWA turning short daily screen sessions into verified scientific knowledge via interactive fact cards, Quick Guess sliders, Daily Triple Guess (`/daily`), Language Lab 2.0 (`/learn/`), thematic collections (`/collections/`), `/challenge/[code]` async challenges, Scrolla Arena duels, and Friend Leagues.',
    '- **Is Scrolly free? / Scrolly ücretsiz mi?** Yes, Scrolly is 100% free with no mandatory registration. Guests earn live leaderboard XP, join Friend Leagues, and challenge friends via `/challenge/[code]` immediately, or optionally bind an email via one-time 6-digit OTP to sync across devices.',
    '- **How are facts verified? / Bilgiler nasıl doğrulanıyor?** Every card links directly to a primary institutional or peer-reviewed source URL (`citation` / `isBasedOn` in Schema.org JSON-LD) and undergoes numerical, unit, and terminology verification before publication, also exposed cleanly at `/api/public/facts/[slug].json`.',
    '- **How do Language Lab 2.0 and Scrolla Arena work?** Language Lab 2.0 teaches vocabulary across 12 active languages with IPA/romanization, 1.0x/0.7x audio playback, Web Speech pronunciation checks, and SM-2 spaced repetition. Scrolla Arena hosts live 1v1 and 3–40 player trivia rooms.',
    '',
    '---',
    '',
  ];

  canonicalFacts.forEach(({ fact, primarySlug }, index) => {
    const catMeta = getCategoryMeta(fact.category);
    const catRouteSlug = categoryIdToRouteSlug(fact.category);
    const canonicalUrl = `${CANONICAL_ORIGIN}/fact/${primarySlug}`;
    const openDataUrl = `${CANONICAL_ORIGIN}/api/public/facts/${encodeURIComponent(primarySlug)}.json`;
    const activeLangs = getEnabledTranslatedLangsForFact(fact);
    const sourceName =
      fact.en.sourceName ||
      fact.tr.sourceName ||
      fact.sourceName ||
      fact.en.sourceHint ||
      'Verified Scientific Archive';
    const sourceUrl =
      fact.en.sourceUrl || fact.tr.sourceUrl || fact.sourceUrl || '';

    const quizAnswerTr =
      fact.tr.quiz.options[fact.tr.quiz.correctIndex] ?? fact.tr.quiz.options[0];
    const quizAnswerEn =
      fact.en.quiz.options[fact.en.quiz.correctIndex] ?? fact.en.quiz.options[0];

    const guessTr = formatGuessAnswer(fact, 'tr');
    const guessEn = formatGuessAnswer(fact, 'en');

    lines.push(`## ${index + 1}. ${fact.tr.title} / ${fact.en.title}`);
    lines.push(`- **TR Canonical URL:** ${canonicalUrl}`);
    lines.push(`- **EN Canonical URL:** ${CANONICAL_ORIGIN}/en/fact/${primarySlug}`);
    lines.push(`- **Open Data JSON API:** ${openDataUrl}`);
    if (activeLangs.length > 2) {
      const extraUrls = activeLangs
        .filter((code) => code !== 'tr' && code !== 'en')
        .map((code) => `${code}: ${buildFactCanonicalUrlForLang(primarySlug, code)}`)
        .join(' | ');
      lines.push(`- **Additional Translated URLs:** ${extraUrls}`);
    }
    lines.push(
      `- **Category:** ${catMeta.label.tr} / ${catMeta.label.en} (${CANONICAL_ORIGIN}/category/${catRouteSlug})`
    );
    lines.push(
      `- **Verified Source:** ${sourceName}${sourceUrl ? ` (${sourceUrl})` : ''}`
    );
    lines.push('');
    lines.push(`### [TR] ${fact.tr.title}`);
    lines.push(`- **Özet (Tanım Çapası):** ${fact.tr.factText}`);
    lines.push(`- **Bilimsel Açıklama (Neden / Nasıl?):** ${fact.tr.deepDiveDetail}`);
    if (guessTr) {
      lines.push(`- **Hızlı Tahmin Soru & Cevabı:** ${guessTr}`);
    }
    lines.push(`- **Quiz Sorusu:** ${fact.tr.quiz.question}`);
    lines.push(`- **Seçenekler:** ${fact.tr.quiz.options.join(' | ')}`);
    lines.push(
      `- **Doğru Cevap:** ${quizAnswerTr}${
        fact.tr.quiz.explanation ? ` — ${fact.tr.quiz.explanation}` : ''
      }`
    );
    lines.push('');
    lines.push(`### [EN] ${fact.en.title}`);
    lines.push(`- **Summary (Definitional Anchor):** ${fact.en.factText}`);
    lines.push(`- **Scientific Explanation (Why / How?):** ${fact.en.deepDiveDetail}`);
    if (guessEn) {
      lines.push(`- **Quick Guess Q&A:** ${guessEn}`);
    }
    lines.push(`- **Quiz Question:** ${fact.en.quiz.question}`);
    lines.push(`- **Options:** ${fact.en.quiz.options.join(' | ')}`);
    lines.push(
      `- **Correct Answer:** ${quizAnswerEn}${
        fact.en.quiz.explanation ? ` — ${fact.en.quiz.explanation}` : ''
      }`
    );
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
