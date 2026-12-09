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
import {
  buildCategoryPathForLang,
  buildFactPathForLang,
  buildHomeCanonicalUrlForLang,
  hasCategoryTranslatedContent,
  resolveFactLocalizedContent,
} from '@/lib/factMultilingual';
import { getHomeCopy } from '@/lib/homeMetadata';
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
  lang: EnabledLanguageCode;
  initialTab?: DockTabId;
}) {
  const [cookieStore, hdrs, allFacts, { vocabulary: rawVocabulary }] = await Promise.all([
    cookies(),
    headers(),
    getAllFactsServer(),
    fetchVocabularyWithSourceServer(),
  ]);
  const initialUiLang: EnabledLanguageCode =
    lang !== 'tr'
      ? lang
      : normalizeEnabledLanguage(hdrs.get('x-scrolly-lang')) ||
        normalizeEnabledLanguage(cookieStore.get(UI_LANG_COOKIE_NAME)?.value) ||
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
  const isTr = lang === 'tr';
  const baseLang: 'tr' | 'en' = isTr ? 'tr' : 'en';
  const homeCopy = getHomeCopy(lang);
  const homeUrl = buildHomeCanonicalUrlForLang(lang);
  const homeWebPageJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': isTr ? 'https://scrolly.live/#webpage' : `${homeUrl}#webpage`,
    name: homeCopy.title,
    url: homeUrl,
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
        <p>{homeCopy.overview}</p>
      </section>
      <HomeClient
        initialFacts={initialFacts}
        initialVocabulary={initialVocabulary}
        initialDailyTriple={initialDailyTriple}
        initialLang={baseLang}
        initialUiLang={initialUiLang}
        initialUiStrings={initialUiStrings}
        initialTab={initialTab}
      />
      <nav aria-label="Site Directory" className="sr-only">
        <h2>Scrolly Platform &amp; Editorial Index</h2>
        <ul>
          {TRUST_LINKS.map((item) => {
            const localizedHref = isTr
              ? item.hrefTr
              : item.hrefEn === '/en?tab=quiz&mode=daily'
                ? `/${lang}?tab=quiz&mode=daily`
                : item.hrefEn;
            return (
              <li key={item.hrefTr}>
                <Link href={localizedHref}>
                  {isTr ? `${item.tr} / ${item.en}` : item.en}
                </Link>
              </li>
            );
          })}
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
            const categoryFacts = allFacts.filter((fact) => fact.category === catId);
            const catHref = isTr
              ? getTurkishCategoryHref(catId)
              : hasCategoryTranslatedContent(categoryFacts, lang)
                ? buildCategoryPathForLang(catSlug, lang)
                : buildCategoryHref(catSlug, 'en');
            const catLabel = isTr
              ? `${meta.label.tr} / ${meta.label.en}`
              : meta.label[lang] ?? meta.label.en;
            return (
              <li key={catSlug}>
                <Link href={catHref}>{catLabel}</Link>
              </li>
            );
          })}
        </ul>
        <h3>{isTr ? 'Öne Çıkan Doğrulanmış Kartlar / Featured Verified Facts' : 'Featured verified facts'}</h3>
        <ul>
          {allFacts.slice(0, 18).map((fact) => {
            const slug = getFactPrimarySlug(fact);
            const resolved = isTr ? null : resolveFactLocalizedContent(fact, lang, slug);
            const factHref = isTr
              ? getTurkishFactHref(fact)
              : resolved
                ? buildFactPathForLang(slug, resolved.effectiveLang)
                : buildFactHref(slug, 'en');
            const factLabel = isTr
              ? `${fact.tr.title} — ${fact.en.title}`
              : resolved?.content.title ?? fact.en.title;
            return (
              <li key={fact.id}>
                <Link href={factHref}>{factLabel}</Link>
              </li>
            );
          })}
        </ul>
        {isTr && initialVocabulary.length > 0 ? (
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
