import React from 'react';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import HomeClient from '@/components/HomeClient';
import { loadUiStrings } from '@/i18n/lazyLoader';
import { getCategoryMeta } from '@/i18n/translations';
import {
  fetchPaginatedFactsWithSourceServer,
  fetchPaginatedVocabularyWithSourceServer,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import {
  getDailyTriplePuzzleNumber,
  getUtcTodayIso,
  isValidDailyTripleFact,
  selectDailyTripleFactsFromPool,
} from '@/lib/dailyTriple';
import {
  buildCategoryPathForLang,
  buildFactPathForLang,
  resolveFactLocalizedContent,
} from '@/lib/factMultilingual';
import { projectFactForFeed } from '@/lib/factProjection';
import { buildHomeCanonicalUrl, HOME_COPY } from '@/lib/homeMetadata';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { LANG_COOKIE_NAME, UI_LANG_COOKIE_NAME } from '@/lib/locale';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import type { FactCard } from '@/types/fact';
import {
  buildCategoryHref,
  buildFactHref,
  CATEGORY_ROUTE_SLUGS,
  categoryRouteSlugToId,
  getFactPrimarySlug,
} from '@/utils/factsData';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import {
  getTurkishCategoryHref,
  getTurkishFactHref,
  getTurkishWordHref,
} from '@/utils/turkishSeo';
import type { DockTabId } from '@/utils/fluentAssets';

const INITIAL_SSR_FACTS_LIMIT = 18;
const INITIAL_SSR_VOCAB_LIMIT = 24;
const INITIAL_SEO_VOCAB_LIMIT = 12;

const TRUST_LINKS = [
  { hrefTr: '/?tab=quiz&mode=daily', hrefEn: '/en?tab=quiz&mode=daily', tr: "Günün 3'lü Tahmini", en: 'Daily Triple Guess' },
  { hrefTr: '/hakkimizda', hrefEn: '/about?lang=en', tr: 'Hakkımızda', en: 'About Us' },
  { hrefTr: '/gizlilik-politikasi', hrefEn: '/privacy?lang=en', tr: 'Gizlilik Politikası', en: 'Privacy Policy' },
  { hrefTr: '/cerez-politikasi', hrefEn: '/cookies?lang=en', tr: 'Çerez Politikası', en: 'Cookie Policy' },
  { hrefTr: '/kullanim-kosullari', hrefEn: '/terms?lang=en', tr: 'Kullanım Koşulları', en: 'Terms of Use' },
  { hrefTr: '/iletisim', hrefEn: '/contact?lang=en', tr: 'İletişim', en: 'Contact' },
  { hrefTr: '/publishers', hrefEn: '/publishers?lang=en', tr: 'Yayıncılar', en: 'Publishers' },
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
  lang: EnabledLanguageCode;
  initialTab?: DockTabId;
}) {
  const isTr = lang === 'tr';
  const legacyInitialLang: 'tr' | 'en' = isTr ? 'tr' : 'en';
  const isVocabStartTab = initialTab === 'language';
  const vocabFetchLimit = isVocabStartTab
    ? INITIAL_SSR_VOCAB_LIMIT
    : isTr
      ? INITIAL_SEO_VOCAB_LIMIT
      : 0;

  const [cookieStore, hdrs, factsPage, vocabPage] = await Promise.all([
    cookies(),
    headers(),
    fetchPaginatedFactsWithSourceServer({ offset: 0, limit: INITIAL_SSR_FACTS_LIMIT }),
    vocabFetchLimit > 0
      ? fetchPaginatedVocabularyWithSourceServer({ offset: 0, limit: vocabFetchLimit })
      : Promise.resolve(null),
  ]);
  const initialUiLang: EnabledLanguageCode =
    lang !== 'tr'
      ? lang
      : normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ||
        normalizeEnabledLanguage(hdrs.get('x-scrolly-lang')) ||
        normalizeEnabledLanguage(cookieStore.get(LANG_COOKIE_NAME)?.value) ||
        lang;
  const initialUiStrings =
    initialUiLang !== 'tr' && initialUiLang !== 'en'
      ? await loadUiStrings(initialUiLang).catch(() => undefined)
      : undefined;

  const fullInitialFacts = factsPage.facts;
  const initialFacts = fullInitialFacts.map(
    (fact) => projectFactForFeed(fact, legacyInitialLang) as unknown as FactCard
  );
  const formattedVocab = (vocabPage?.vocabulary ?? []).map((card) => ({
    ...card,
    phonetic: formatPhoneticForDisplay(card.phonetic),
  }));
  const initialVocabulary = isVocabStartTab
    ? formattedVocab.slice(0, INITIAL_SSR_VOCAB_LIMIT)
    : undefined;
  const seoVocabulary = isTr ? formattedVocab.slice(0, INITIAL_SEO_VOCAB_LIMIT) : [];

  const utcToday = getUtcTodayIso();
  const seedPool = loadSeedFactsFromDisk().filter(isValidDailyTripleFact);
  const dailyTripleFacts = selectDailyTripleFactsFromPool(
    seedPool.length >= 3 ? seedPool : fullInitialFacts,
    utcToday
  );
  const initialDailyTriple = {
    date: utcToday,
    puzzleNumber: getDailyTriplePuzzleNumber(utcToday),
    facts: dailyTripleFacts,
  };
  const homeCopy = HOME_COPY[lang] ?? HOME_COPY.en;
  const canonicalUrl = buildHomeCanonicalUrl(lang);
  const homeWebPageJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${canonicalUrl}${isTr ? '/' : ''}#webpage`,
    name: homeCopy.title,
    url: canonicalUrl,
    inLanguage: lang,
    isPartOf: {
      '@id': 'https://scrolly.live/#website',
    },
    description: homeCopy.description,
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
        <h1>{homeCopy.title}</h1>
        <p>{homeCopy.description}</p>
      </section>
      <HomeClient
        initialFacts={initialFacts}
        initialFactsTotal={factsPage.total}
        initialFactsHasMore={factsPage.hasMore}
        initialVocabulary={initialVocabulary}
        initialDailyTriple={initialDailyTriple}
        initialLang={legacyInitialLang}
        initialUiLang={initialUiLang}
        initialUiStrings={initialUiStrings}
        initialTab={initialTab}
      />
      <nav aria-label="Site Directory" className="sr-only">
        <h2>Scrolly Platform &amp; Editorial Index</h2>
        <ul>
          {TRUST_LINKS.map((item) => (
            <li key={item.hrefTr}>
              <Link href={isTr ? item.hrefTr : item.hrefEn}>
                {isTr ? `${item.tr} / ${item.en}` : item.en}
              </Link>
            </li>
          ))}
        </ul>
        {isTr ? (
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
        <h3>{isTr ? 'Konu Kategorileri / Topic Hubs' : 'Topic hubs'}</h3>
        <ul>
          {CATEGORY_ROUTE_SLUGS.map((catSlug) => {
            const catId = categoryRouteSlugToId(catSlug)!;
            const meta = getCategoryMeta(catId);
            const localizedLabel = meta.label[lang] ?? meta.label.en;
            return (
              <li key={catSlug}>
                <Link
                  href={
                    isTr
                      ? getTurkishCategoryHref(catId)
                      : lang === 'en'
                        ? buildCategoryHref(catSlug, 'en')
                        : buildCategoryPathForLang(catSlug, lang)
                  }
                >
                  {isTr ? `${meta.label.tr} / ${meta.label.en}` : localizedLabel}
                </Link>
              </li>
            );
          })}
        </ul>
        <h3>{isTr ? 'Öne Çıkan Doğrulanmış Kartlar / Featured Verified Facts' : 'Featured verified facts'}</h3>
        <ul>
          {fullInitialFacts.slice(0, 18).map((fact) => {
            const slug = getFactPrimarySlug(fact);
            const resolved = resolveFactLocalizedContent(fact, lang, slug);
            return (
              <li key={fact.id}>
                <Link
                  href={
                    isTr
                      ? getTurkishFactHref(fact)
                      : lang === 'en'
                        ? buildFactHref(slug, 'en')
                        : buildFactPathForLang(slug, lang)
                  }
                >
                  {isTr ? `${fact.tr.title} — ${fact.en.title}` : resolved.content.title}
                </Link>
              </li>
            );
          })}
        </ul>
        {isTr && seoVocabulary.length > 0 ? (
          <>
            <h3>Word Lab Kelimeleri</h3>
            <ul>
              {seoVocabulary.map((vocab) => (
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
