import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, ChevronRight, Compass, Home, Sparkles } from 'lucide-react';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import MainLandmark from '@/components/cikartma/MainLandmark';
import { getCategoryMeta } from '@/i18n/translations';
import { buildThinGuardedCategoryHreflang } from '@/lib/factMultilingual';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { getAllTurkishWordEntries, getIndexableTurkishFacts } from '@/lib/turkishSeoServer';
import { fitDocumentTitle } from '@/utils/factSeo';
import { categoryIdToRouteSlug } from '@/utils/factsData';
import { CATEGORY_SUB_ICON_MAP } from '@/utils/fluentAssets';
import {
  MAIN_TURKISH_SUPER_GROUP_SLUGS,
  TURKISH_CATEGORY_HUBS,
  TURKISH_SITE_ORIGIN,
  findTurkishCategoryHub,
  getTurkishCategoryHref,
  getTurkishWordHref,
} from '@/utils/turkishSeo';

export const revalidate = 3600;

interface KategoriPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return TURKISH_CATEGORY_HUBS.map((hub) => ({ slug: hub.slug }));
}

export async function generateMetadata({ params }: KategoriPageProps): Promise<Metadata> {
  const { slug } = await params;
  const matched = findTurkishCategoryHub(slug);
  if (!matched) {
    return {
      title: 'Kategori Bulunamadı | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const { hub } = matched;
  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`;
  const title = fitDocumentTitle(hub.seoTitle);
  const description = hub.seoDescription;

  let languages: Record<string, string> = {
    tr: canonicalUrl,
    'x-default': canonicalUrl,
  };
  if (hub.kind === 'topic' && hub.categoryIds.length === 1) {
    const topicCategoryId = hub.categoryIds[0];
    const englishSlug = categoryIdToRouteSlug(topicCategoryId);
    const allFacts = await getIndexableTurkishFacts();
    const topicFacts = allFacts
      .filter((entry) => entry.fact.category === topicCategoryId)
      .map((entry) => entry.fact);
    const reciprocal = buildThinGuardedCategoryHreflang(topicFacts, englishSlug, 1);
    if (reciprocal) {
      languages = reciprocal;
    }
  }

  return {
    title,
    description,
    keywords: [hub.name, 'Scrolly', 'bilgi kartları', 'hızlı tahmin', 'quiz'],
    alternates: {
      canonical: canonicalUrl,
      languages,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'website',
      locale: 'tr_TR',
      images: [{ ...BRAND_OG_IMAGE, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [BRAND_OG_IMAGE.url],
    },
  };
}

export default async function KategoriHubPage({ params }: KategoriPageProps) {
  const { slug } = await params;
  const matched = findTurkishCategoryHub(slug);
  if (!matched) {
    notFound();
  }
  if (!matched.isCanonicalSlug) {
    permanentRedirect(getTurkishCategoryHref(matched.hub.slug));
  }

  const { hub } = matched;
  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kategori/${encodeURIComponent(hub.slug)}`;

  const [allFacts, allWords] = await Promise.all([
    hub.categoryIds.length > 0 ? getIndexableTurkishFacts() : Promise.resolve([]),
    hub.includeVocabulary ? getAllTurkishWordEntries() : Promise.resolve([]),
  ]);

  const hubCatSet = new Set(hub.categoryIds);
  const hubFacts = allFacts.filter((entry) => hubCatSet.has(entry.fact.category));

  const mainHubChips = MAIN_TURKISH_SUPER_GROUP_SLUGS.map((hubSlug) =>
    TURKISH_CATEGORY_HUBS.find((item) => item.slug === hubSlug)
  ).filter((item): item is NonNullable<typeof item> => Boolean(item));

  const childTopicHubs =
    hub.kind === 'supergroup'
      ? TURKISH_CATEGORY_HUBS.filter(
          (item) => item.kind === 'topic' && item.categoryIds.some((c) => hubCatSet.has(c))
        )
      : TURKISH_CATEGORY_HUBS.filter((item) => item.kind === 'topic');

  const itemListElements = [
    ...hubFacts.slice(0, 30).map((entry, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${TURKISH_SITE_ORIGIN}/kart/${encodeURIComponent(entry.kartSlug)}`,
      name: entry.fact.tr.title,
    })),
    ...allWords.slice(0, 20).map((wordEntry, idx) => ({
      '@type': 'ListItem',
      position: hubFacts.slice(0, 30).length + idx + 1,
      url: `${TURKISH_SITE_ORIGIN}/kelime/${encodeURIComponent(wordEntry.slug)}`,
      name: wordEntry.card.word,
    })),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#collection`,
        name: hub.h1,
        description: hub.seoDescription,
        url: canonicalUrl,
        inLanguage: 'tr-TR',
        isPartOf: {
          '@type': 'WebSite',
          name: 'Scrolly',
          url: TURKISH_SITE_ORIGIN,
        },
        mainEntity: {
          '@id': `${canonicalUrl}#itemlist`,
        },
      },
      {
        '@type': 'ItemList',
        '@id': `${canonicalUrl}#itemlist`,
        name: hub.name,
        numberOfItems: itemListElements.length,
        itemListElement: itemListElements,
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Ana Sayfa',
            item: TURKISH_SITE_ORIGIN,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: hub.name,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(jsonLd),
        }}
      />

      <div lang="tr" className="min-h-screen bg-cik-bg pb-16 text-cik-text">
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex max-w-[54rem] items-center justify-between gap-3 px-4 py-3">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Ana Akışa Dön</span>
            </Link>

            <Link
              href={`/?category=${encodeURIComponent(hub.feedCategoryParam)}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-pill bg-cik-cta px-3.5 py-1.5 text-xs font-extrabold text-cik-on-cta shadow-sm"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reels Akışında Aç</span>
            </Link>
          </div>
        </header>

        <MainLandmark className="mx-auto max-w-[54rem] space-y-6 px-4 pt-6">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-cik-text-2"
          >
            <Link href="/" className="inline-flex items-center gap-1 text-cik-text hover:text-cik-cta hover:underline">
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ana Sayfa</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-bold text-cik-text">{hub.name}</span>
          </nav>

          {/* Main Hub Intro Card */}
          <section className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1 sm:p-7">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cik-line bg-cik-surface-2">
                <img
                  src={hub.iconPath}
                  alt=""
                  aria-hidden="true"
                  width={32}
                  height={32}
                  decoding="async"
                  className="h-8 w-8 object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 rounded-pill bg-cik-pink px-3 py-0.5 text-xs font-extrabold text-cik-cta">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>{hub.name}</span>
                </span>
                <h1 className="cik-title-1 mt-1 text-cik-text">{hub.h1}</h1>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 text-sm leading-relaxed text-cik-text-2 sm:text-base">
              {hub.introParagraphs.map((paragraph, idx) => (
                <p key={`${hub.slug}-intro-${idx}`}>{paragraph}</p>
              ))}
            </div>

            {/* Quick Main Hub Tabs */}
            <div className="mt-5 flex flex-wrap gap-2 border-t border-cik-line pt-4">
              {mainHubChips.map((item) => {
                const active = item.slug === hub.slug;
                return (
                  <Link
                    key={item.slug}
                    href={`/kategori/${encodeURIComponent(item.slug)}`}
                    className={`inline-flex min-h-10 items-center rounded-pill border px-3.5 py-1.5 text-xs font-extrabold transition ${
                      active
                        ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text hover:border-cik-cta/50'
                    }`}
                  >
                    {item.name}
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Topic Sub-Hub Navigation */}
          <nav aria-label="Alt Konu Merkezleri" className="flex flex-wrap gap-2">
            {childTopicHubs.map((topic) => {
              const active = topic.slug === hub.slug;
              return (
                <Link
                  key={topic.slug}
                  href={`/kategori/${encodeURIComponent(topic.slug)}`}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border-cik-cta bg-cik-pink text-cik-cta'
                      : 'border-cik-line bg-cik-surface text-cik-text hover:border-cik-cta/50'
                  }`}
                >
                  <img
                    src={topic.iconPath}
                    alt=""
                    aria-hidden="true"
                    width={18}
                    height={18}
                    decoding="async"
                    className="h-[18px] w-[18px] object-contain"
                  />
                  <span>{topic.name}</span>
                </Link>
              );
            })}
          </nav>

          {/* Fact Cards Grid */}
          {hubFacts.length > 0 ? (
            <section aria-labelledby="kategori-kartlari-heading" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2
                  id="kategori-kartlari-heading"
                  className="font-display text-lg font-extrabold text-cik-text"
                >
                  Bilgi Kartları ({hubFacts.length})
                </h2>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                {hubFacts.map(({ fact, kartSlug }) => {
                  const catMeta = getCategoryMeta(fact.category);
                  const subIcon = CATEGORY_SUB_ICON_MAP[fact.category] || catMeta.iconPath;
                  return (
                    <Link
                      key={fact.id}
                      href={`/kart/${encodeURIComponent(kartSlug)}`}
                      className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-cik-cta/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <img
                            src={subIcon}
                            alt=""
                            aria-hidden="true"
                            width={24}
                            height={24}
                            decoding="async"
                            className="h-6 w-6 object-contain"
                          />
                          <span className="cik-caption-2 font-extrabold text-cik-cta">
                            {catMeta.label.tr}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-sm font-bold leading-snug text-cik-text sm:text-base">
                          {fact.tr.title}
                        </h3>
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-cik-text-2">
                          {fact.tr.factText}
                        </p>
                      </div>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta">
                        <span>Kartı Aç &amp; Tahmin Et</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Word Lab Vocabulary Grid (for dil-kultur & kelime-laboratuvari) */}
          {allWords.length > 0 ? (
            <section aria-labelledby="kategori-kelime-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="kategori-kelime-heading"
                  className="font-display text-lg font-extrabold text-cik-text"
                >
                  Word Lab Kelimeleri ({allWords.length})
                </h2>
                <Link
                  href="/kategori/kelime-laboratuvari"
                  className="text-xs font-extrabold text-cik-cta hover:underline"
                >
                  Tüm Word Lab Arşivi →
                </Link>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                {allWords.map(({ slug: wSlug, card }) => (
                  <Link
                    key={`${wSlug}-${card.id}`}
                    href={getTurkishWordHref(card)}
                    className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-cik-cta/50"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                        <span className="rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta">
                          {card.cefrLevel || 'B2'}
                        </span>
                        <span className="text-cik-text-3">{card.partOfSpeech}</span>
                      </div>
                      <h3 className="mt-2 font-display text-base font-extrabold text-cik-text">
                        {card.word}
                      </h3>
                      <p className="mt-1 text-xs font-semibold text-cik-text-2">
                        {card.meaningTr}
                      </p>
                    </div>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta">
                      <span>Telaffuz &amp; 4 Şıklı Test</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </MainLandmark>

        <SiteTrustFooter lang="tr" />
      </div>
    </>
  );
}
