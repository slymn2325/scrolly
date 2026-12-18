import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  Compass,
  Home,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import HtmlLangSync from '@/components/HtmlLangSync';
import MainLandmark from '@/components/cikartma/MainLandmark';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import {
  COLLECTION_SLUGS,
  THEMATIC_COLLECTIONS,
  getCollectionBySlug,
  selectFactsForCollection,
} from '@/lib/collections';
import { getAllFactsServer } from '@/lib/db';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { fitDocumentTitle } from '@/utils/factSeo';
import { getFactPrimarySlug, getFactUrl } from '@/utils/factsData';
import { CATEGORY_SUB_ICON_MAP } from '@/utils/fluentAssets';

export const revalidate = 3600;

interface CollectionPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}

function resolveCollectionLang(raw?: string): Language {
  return raw === 'en' ? 'en' : 'tr';
}

export async function generateStaticParams() {
  return COLLECTION_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: CollectionPageProps): Promise<Metadata> {
  const { slug } = await params;
  const collection = getCollectionBySlug(slug);
  if (!collection) {
    return {
      title: 'Collection Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const query = await searchParams;
  const lang = resolveCollectionLang(query?.lang);
  const trUrl = `https://scrolly.live/collections/${collection.slug}`;
  const enUrl = `${trUrl}?lang=en`;
  const canonicalUrl = lang === 'en' ? enUrl : trUrl;
  const title = fitDocumentTitle(collection.documentTitle[lang]);
  const description = collection.description[lang];
  const allFacts = await getAllFactsServer();
  const collectionFacts = selectFactsForCollection(collection, allFacts, 12);
  const firstSlug = collectionFacts[0] ? getFactPrimarySlug(collectionFacts[0]) : null;
  const ogImageUrl = firstSlug
    ? `https://scrolly.live/api/og/fact/${encodeURIComponent(firstSlug)}?lang=${lang}`
    : `https://scrolly.live${BRAND_OG_IMAGE.url}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: trUrl,
        en: enUrl,
        'x-default': trUrl,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'website',
      locale: lang === 'en' ? 'en_US' : 'tr_TR',
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: collection.title[lang],
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function CollectionPage({
  params,
  searchParams,
}: CollectionPageProps) {
  const { slug } = await params;
  const collection = getCollectionBySlug(slug);
  if (!collection) {
    notFound();
  }

  const query = await searchParams;
  const lang = resolveCollectionLang(query?.lang);
  const allFacts = await getAllFactsServer();
  const facts = selectFactsForCollection(collection, allFacts, 20);
  if (facts.length === 0) {
    notFound();
  }

  const trUrl = `https://scrolly.live/collections/${collection.slug}`;
  const canonicalUrl = lang === 'en' ? `${trUrl}?lang=en` : trUrl;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#collection`,
        name: collection.title[lang],
        description: collection.description[lang],
        url: canonicalUrl,
        inLanguage: lang === 'en' ? 'en-US' : 'tr-TR',
        dateModified: collection.updatedAt,
        isPartOf: {
          '@type': 'WebSite',
          name: 'Scrolly',
          url: 'https://scrolly.live',
        },
        mainEntity: {
          '@id': `${canonicalUrl}#itemlist`,
        },
      },
      {
        '@type': 'ItemList',
        '@id': `${canonicalUrl}#itemlist`,
        name: collection.title[lang],
        numberOfItems: facts.length,
        itemListElement: facts.map((fact, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `https://scrolly.live${getFactUrl(fact, lang)}`,
          name: fact[lang].title,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: lang === 'tr' ? 'Ana Sayfa' : 'Home',
            item: lang === 'en' ? 'https://scrolly.live/en' : 'https://scrolly.live',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: collection.title[lang],
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <>
      <HtmlLangSync lang={lang} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(jsonLd),
        }}
      />

      <div className="min-h-screen bg-cik-bg pb-16 text-cik-text">
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex max-w-[42.5rem] items-center justify-between gap-3 px-4 py-3">
            <Link
              href={lang === 'en' ? '/en' : '/'}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{lang === 'tr' ? 'İnteraktif Akışa Dön' : 'Interactive Feed'}</span>
            </Link>

            <div className="inline-flex items-center rounded-pill border border-cik-line bg-cik-surface p-0.5 shadow-e1">
              <Link
                href={`/collections/${collection.slug}`}
                className={`inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-3 py-1 text-xs font-extrabold uppercase ${
                  lang === 'tr' ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text'
                }`}
              >
                TR
              </Link>
              <Link
                href={`/collections/${collection.slug}?lang=en`}
                className={`inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-3 py-1 text-xs font-extrabold uppercase ${
                  lang === 'en' ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text'
                }`}
              >
                EN
              </Link>
            </div>
          </div>

          <nav
            aria-label={lang === 'tr' ? 'Tematik Koleksiyonlar' : 'Thematic Collections'}
            className="mx-auto flex max-w-[42.5rem] items-center gap-2 overflow-x-auto px-4 pb-3 no-scrollbar"
          >
            {THEMATIC_COLLECTIONS.map((item) => {
              const active = item.slug === collection.slug;
              return (
                <Link
                  key={item.slug}
                  href={`/collections/${item.slug}${lang === 'en' ? '?lang=en' : ''}`}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-pill border px-3.5 py-1.5 text-xs font-extrabold ${
                    active
                      ? 'border-cik-line bg-cik-pink text-cik-cta'
                      : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                  }`}
                >
                  <span>{item.emoji}</span>
                  <span>{item.title[lang].split(':')[0].split('—')[0].trim()}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        <MainLandmark className="mx-auto max-w-[42.5rem] scroll-mt-36 px-4 pt-6">
          <nav
            aria-label="Breadcrumb"
            className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-cik-text"
          >
            <Link
              href={lang === 'en' ? '/en' : '/'}
              className="inline-flex items-center gap-1 hover:text-cik-cta hover:underline"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{lang === 'tr' ? 'Ana Sayfa' : 'Home'}</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-cik-text" aria-hidden="true" />
            <span className="font-bold text-cik-text">{collection.title[lang]}</span>
          </nav>

          <section className="rounded-sticker border border-cik-line bg-cik-pink p-6 text-cik-text shadow-sticker">
            <div className="inline-flex items-center gap-2 rounded-pill bg-cik-surface px-3 py-1 text-xs font-extrabold text-cik-cta shadow-sm">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {facts.length}{' '}
                {lang === 'tr' ? 'Seçilmiş Kartlık Koleksiyon' : 'Curated Verified Cards'}
              </span>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <span className="text-3xl" aria-hidden="true">
                {collection.emoji}
              </span>
              <h1 className="cik-title-1 text-cik-text">{collection.title[lang]}</h1>
            </div>

            <p className="cik-body mt-3 text-cik-text">{collection.leadBluf[lang]}</p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                href={lang === 'en' ? '/en' : '/'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-pill bg-cik-cta px-5 py-2.5 font-display text-sm font-bold text-cik-on-cta shadow-md hover:opacity-90"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>{lang === 'tr' ? 'Akışta Keşfet' : 'Explore in Feed'}</span>
              </Link>
              <Link
                href="/daily"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-4 py-2.5 text-xs font-extrabold text-cik-text hover:bg-cik-butter"
              >
                <span>{lang === 'tr' ? "Günün 3'lü Tahmini →" : 'Daily Triple Guess →'}</span>
              </Link>
            </div>
          </section>

          <section aria-labelledby="collection-cards-heading" className="mt-8">
            <h2
              id="collection-cards-heading"
              className="mb-4 font-display text-lg font-bold text-cik-text sm:text-xl"
            >
              {lang === 'tr' ? 'Koleksiyondaki Doğrulanmış Kartlar' : 'Verified Cards in This Collection'}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              {facts.map((fact) => {
                const factHref = getFactUrl(fact, lang);
                const catMeta = getCategoryMeta(fact.category);
                const content = fact[lang];
                const sourceName =
                  content.sourceName || fact.sourceName || content.sourceHint || 'Scrolly Archive';

                return (
                  <article
                    key={fact.id}
                    className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm transition-transform hover:-translate-y-0.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                        <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta">
                          <img
                            src={CATEGORY_SUB_ICON_MAP[fact.category]}
                            alt=""
                            aria-hidden="true"
                            width={14}
                            height={14}
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span>{catMeta.label[lang]}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 cik-caption-2 text-cik-mint-text">
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="max-w-[160px] truncate">{sourceName}</span>
                        </span>
                      </div>

                      <h3 className="mt-3 font-display text-lg font-bold leading-snug text-cik-text">
                        <Link href={factHref} className="hover:text-cik-cta hover:underline">
                          {content.title}
                        </Link>
                      </h3>

                      <p className="mt-2 text-sm leading-relaxed text-cik-text">
                        {content.factText}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-cik-line pt-3">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-cik-text-2">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{Math.max(15, fact.readingTimeSec ?? 25)}s</span>
                      </span>
                      <Link
                        href={factHref}
                        className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-extrabold text-cik-cta hover:underline"
                      >
                        <span>{lang === 'tr' ? 'Kartı İncele' : 'Read Fact'}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </MainLandmark>

        <SiteTrustFooter lang={lang} />
      </div>
    </>
  );
}
