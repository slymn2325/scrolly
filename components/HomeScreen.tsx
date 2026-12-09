import React from 'react';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import HomeClient from '@/components/HomeClient';
import { loadUiStrings } from '@/i18n/lazyLoader';
import { getCategoryMeta } from '@/i18n/translations';
import { fetchVocabularyWithSourceServer, getAllFactsServer, loadSeedFactsFromDisk } from '@/lib/db';
import {
  getDailyTriplePuzzleNumber,
  getUtcTodayIso,
  isValidDailyTripleFact,
  selectDailyTripleFactsFromPool,
} from '@/lib/dailyTriple';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { LANG_COOKIE_NAME, UI_LANG_COOKIE_NAME } from '@/lib/locale';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import {
  buildCategoryHref,
  buildFactHref,
  CATEGORY_ROUTE_SLUGS,
  categoryRouteSlugToId,
  getFactPrimarySlug,
  interleaveFactsByCategory,
} from '@/utils/factsData';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import {
  getTurkishCategoryHref,
  getTurkishFactHref,
  getTurkishWordHref,
} from '@/utils/turkishSeo';
import type { DockTabId } from '@/utils/fluentAssets';

const TRUST_LINKS = [
  { hrefTr: '/?tab=quiz&mode=daily', hrefEn: '/en?tab=quiz&mode=daily', tr: "Günün 3'lü Tahmini", en: 'Daily Triple Guess' },
  { hrefTr: '/hakkimizda', hrefEn: '/about?lang=en', tr: 'Hakkımızda', en: 'About Us' },
  { hrefTr: '/gizlilik-politikasi', hrefEn: '/privacy?lang=en', tr: 'Gizlilik Politikası', en: 'Privacy Policy' },
  { hrefTr: '/kullanim-kosullari', hrefEn: '/terms?lang=en', tr: 'Kullanım Koşulları', en: 'Terms of Use' },
  { hrefTr: '/iletisim', hrefEn: '/contact?lang=en', tr: 'İletişim', en: 'Contact' },
] as const;

const MAIN_HUB_DIRECTORY = [
  { href: '/kategori/bilim-evren', label: 'Bilim & Evren' },
  { href: '/kategori/zihin-toplum', label: 'Zihin & Toplum' },
  { href: '/kategori/dil-kultur', label: 'Dil & Kültür' },
  { href: '/kategori/kelime-laboratuvari', label: 'Kelime Laboratuvarı (Word Lab)' },
] as const;

export default async function HomeScreen({
  lang,
  initialTab = 'explore',
}: {
  lang: 'tr' | 'en';
  initialTab?: DockTabId;
}) {
  const [cookieStore, hdrs, allFacts, { vocabulary: rawVocabulary }] = await Promise.all([
    cookies(),
    headers(),
    getAllFactsServer(),
    fetchVocabularyWithSourceServer(),
  ]);
  const initialUiLang: EnabledLanguageCode =
    normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ||
    normalizeEnabledLanguage(hdrs.get('x-scrolly-lang')) ||
    normalizeEnabledLanguage(cookieStore.get(LANG_COOKIE_NAME)?.value) ||
    lang;
  const initialUiStrings =
    initialUiLang !== 'tr' && initialUiLang !== 'en'
      ? await loadUiStrings(initialUiLang).catch(() => undefined)
      : undefined;
  const initialFacts = interleaveFactsByCategory(allFacts).slice(0, 36);
  const initialVocabulary = rawVocabulary.map((card) => ({
    ...card,
    phonetic: formatPhoneticForDisplay(card.phonetic),
  }));
  const utcToday = getUtcTodayIso();
  const seedPool = loadSeedFactsFromDisk().filter(isValidDailyTripleFact);
  const dailyTripleFacts = selectDailyTripleFactsFromPool(
    seedPool.length >= 3 ? seedPool : allFacts,
    utcToday
  );
  const initialDailyTriple = {
    date: utcToday,
    puzzleNumber: getDailyTriplePuzzleNumber(utcToday),
    facts: dailyTripleFacts,
  };
  const isEn = lang === 'en';
  const homeWebPageJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': isEn ? 'https://scrolly.live/en#webpage' : 'https://scrolly.live/#webpage',
    name: isEn
      ? 'Scrolly — Scroll, Learn, Wonder | Micro-Learning & Quiz'
      : 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
    url: isEn ? 'https://scrolly.live/en' : 'https://scrolly.live',
    inLanguage: isEn ? 'en' : 'tr',
    isPartOf: {
      '@id': 'https://scrolly.live/#website',
    },
    description: isEn
      ? 'Explore verified space, nature, body, history, science, and B1–C2 Word Lab cards. Play Quick Guess sliders, 5-card quizzes, and Scrolla 1v1 duels.'
      : 'Uzay, doğa, insan vücudu, tarih, bilim ve B1–C2 İngilizce kelime kartlarını kaydır; Hızlı Tahmin, 5 soruluk Quiz ve Scrolla 1v1 düellosunda yarış!',
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(homeWebPageJsonLd),
        }}
      />
      <section aria-label="Scrolly Overview" className="sr-only">
        <h1>
          {isEn
            ? 'Scrolly — Scroll, Learn, Wonder | Micro-Learning & Quiz'
            : 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz'}
        </h1>
        <p>
          {isEn
            ? 'Scrolly (https://scrolly.live) is a free bilingual (English and Turkish) reels-style micro-learning platform where you scroll through primary-source verified science, space, nature, human body, history, weird records, statistics, and B1–C2 Word Lab vocabulary cards, test your intuition with Quick Guess sliders, play 5-card memory quizzes, climb the live XP leaderboard, and challenge friends in Scrolla 1v1 live trivia duels.'
            : 'Scrolly (https://scrolly.live); uzay, doğa, insan vücudu, tarih, bilim, garip rekorlar, istatistik ve B1–C2 İngilizce kelime (Word Lab) alanlarında birincil bilimsel kaynaklarla doğrulanmış dikey bilgi kartlarını kaydırarak keşfettiğiniz, Hızlı Tahmin kaydırıcıları ve 5 soruluk Hafıza Quizleri çözdüğünüz, canlı XP sıralamasında yarıştığınız ve Scrolla 1v1 düello odaları kurduğunuz ücretsiz iki dilli mikro-öğrenme platformudur.'}
        </p>
      </section>
      <HomeClient
        initialFacts={initialFacts}
        initialVocabulary={initialVocabulary}
        initialDailyTriple={initialDailyTriple}
        initialLang={lang}
        initialUiLang={initialUiLang}
        initialUiStrings={initialUiStrings}
        initialTab={initialTab}
      />
      <nav aria-label="Site Directory" className="sr-only">
        <h2>Scrolly Platform &amp; Editorial Index</h2>
        <ul>
          {TRUST_LINKS.map((item) => (
            <li key={item.hrefTr}>
              <Link href={isEn ? item.hrefEn : item.hrefTr}>
                {isEn ? item.en : `${item.tr} / ${item.en}`}
              </Link>
            </li>
          ))}
        </ul>
        {!isEn ? (
          <>
            <h3>Ana Koleksiyonlar</h3>
            <ul>
              {MAIN_HUB_DIRECTORY.map((hub) => (
                <li key={hub.href}>
                  <Link href={hub.href}>{hub.label}</Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <h3>{isEn ? 'Topic hubs' : 'Konu Kategorileri / Topic Hubs'}</h3>
        <ul>
          {CATEGORY_ROUTE_SLUGS.map((catSlug) => {
            const catId = categoryRouteSlugToId(catSlug)!;
            const meta = getCategoryMeta(catId);
            return (
              <li key={catSlug}>
                <Link href={isEn ? buildCategoryHref(catSlug, lang) : getTurkishCategoryHref(catId)}>
                  {isEn ? meta.label.en : `${meta.label.tr} / ${meta.label.en}`}
                </Link>
              </li>
            );
          })}
        </ul>
        <h3>{isEn ? 'Featured verified facts' : 'Öne Çıkan Doğrulanmış Kartlar / Featured Verified Facts'}</h3>
        <ul>
          {allFacts.slice(0, 18).map((fact) => {
            const slug = getFactPrimarySlug(fact);
            return (
              <li key={fact.id}>
                <Link href={isEn ? buildFactHref(slug, lang) : getTurkishFactHref(fact)}>
                  {isEn ? fact.en.title : `${fact.tr.title} — ${fact.en.title}`}
                </Link>
              </li>
            );
          })}
        </ul>
        {!isEn && initialVocabulary.length > 0 ? (
          <>
            <h3>Word Lab Kelimeleri</h3>
            <ul>
              {initialVocabulary.slice(0, 12).map((vocab) => (
                <li key={vocab.id}>
                  <Link href={getTurkishWordHref(vocab)}>
                    {vocab.word} — {vocab.meaningTr}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </nav>
    </>
  );
}
