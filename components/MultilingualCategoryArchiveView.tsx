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
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import MainLandmark from '@/components/cikartma/MainLandmark';
import { CATEGORY_DESCRIPTIONS, getCategoryMeta } from '@/i18n/translations';
import { CATEGORY_PAGE_SIZE } from '@/lib/categoryPages';
import { getAllFactsServer } from '@/lib/db';
import {
  buildCategoryCanonicalUrlForLang,
  buildCategoryPathForLang,
  buildFactPathForLang,
  buildThinGuardedCategoryHreflang,
  getBcp47ForLang,
  getOgLocaleForLang,
  getUiStringsSyncServer,
  hasCategoryTranslatedContent,
  hasFactTranslatedContent,
  resolveFactLocalizedContent,
} from '@/lib/factMultilingual';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { getLanguageMeta, type EnabledLanguageCode } from '@/lib/languages';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { fitDocumentTitle } from '@/utils/factSeo';
import {
  buildCategoryHref,
  CATEGORY_ROUTE_SLUGS,
  categoryIdToRouteSlug,
  categoryRouteSlugToId,
  getFactPrimarySlug,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import { CATEGORY_ILLUSTRATION_MAP, CATEGORY_SUB_ICON_MAP } from '@/utils/fluentAssets';

export async function buildMultilingualCategoryMetadata(
  categorySlug: string,
  lang: EnabledLanguageCode,
  page = 1
): Promise<Metadata> {
  const categoryId = categoryRouteSlugToId(categorySlug);
  if (!categoryId) {
    return {
      title: 'Category Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const allFacts = await getAllFactsServer();
  const categoryFacts = allFacts.filter(
    (fact) => fact.category === categoryId && !isRetiredDuplicateFact(fact)
  );
  const catMeta = getCategoryMeta(categoryId);
  const canonicalSlug = categoryIdToRouteSlug(categoryId);
  const hasTranslated = hasCategoryTranslatedContent(categoryFacts, lang);
  const canonicalUrl = hasTranslated
    ? buildCategoryCanonicalUrlForLang(canonicalSlug, lang, page)
    : buildCategoryCanonicalUrlForLang(canonicalSlug, 'en', page);
  const label = catMeta.label[lang] ?? catMeta.label.en;
  const description = CATEGORY_DESCRIPTIONS[categoryId][lang] ?? CATEGORY_DESCRIPTIONS[categoryId].en;
  const pageLabel = page > 1 ? ` (${page})` : '';
  const title = fitDocumentTitle(`${label} — Verified Facts & Quiz${pageLabel} | Scrolly`);
  const languages = buildThinGuardedCategoryHreflang(categoryFacts, canonicalSlug, page);
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description,
    ...(!hasTranslated ? { robots: { index: false, follow: true } } : {}),
    alternates: {
      canonical: canonicalUrl,
      ...(languages ? { languages } : {}),
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'website',
      locale: getOgLocaleForLang(lang),
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image.url],
    },
  };
}

interface MultilingualCategoryArchiveViewProps {
  categorySlug: string;
  lang: EnabledLanguageCode;
  page?: number;
}

export default async function MultilingualCategoryArchiveView({
  categorySlug,
  lang,
  page = 1,
}: MultilingualCategoryArchiveViewProps) {
  const categoryId = categoryRouteSlugToId(categorySlug);
  if (!categoryId) {
    notFound();
  }

  const allFacts = await getAllFactsServer();
  const categoryFacts = allFacts.filter(
    (fact) => fact.category === categoryId && !isRetiredDuplicateFact(fact)
  );
  if (categoryFacts.length === 0) {
    notFound();
  }

  const pageCount = Math.max(1, Math.ceil(categoryFacts.length / CATEGORY_PAGE_SIZE));
  if (page > pageCount) {
    notFound();
  }

  const pageFacts = categoryFacts.slice(
    (page - 1) * CATEGORY_PAGE_SIZE,
    page * CATEGORY_PAGE_SIZE
  );
  const catMeta = getCategoryMeta(categoryId);
  const canonicalSlug = categoryIdToRouteSlug(categoryId);
  const hasTranslated = hasCategoryTranslatedContent(categoryFacts, lang);
  const canonicalUrl = buildCategoryCanonicalUrlForLang(canonicalSlug, lang, page);
  const label = catMeta.label[lang] ?? catMeta.label.en;
  const description = CATEGORY_DESCRIPTIONS[categoryId][lang] ?? CATEGORY_DESCRIPTIONS[categoryId].en;
  const uiStrings = getUiStringsSyncServer(lang);
  const dir = getLanguageMeta(lang)?.dir ?? 'ltr';
  const prevUrl = page > 1 ? buildCategoryPathForLang(canonicalSlug, lang, page - 1) : null;
  const nextUrl = page < pageCount ? buildCategoryPathForLang(canonicalSlug, lang, page + 1) : null;
  const schemaListFacts = page === 1 ? categoryFacts.slice(0, 20) : pageFacts;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#collection`,
        name: `${label} | Scrolly`,
        description,
        url: canonicalUrl,
        inLanguage: getBcp47ForLang(lang),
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
        name: `${label} (${categoryFacts.length})`,
        numberOfItems: schemaListFacts.length,
        itemListElement: schemaListFacts.map((fact, idx) => {
          const primarySlug = getFactPrimarySlug(fact);
          const factTranslated = hasFactTranslatedContent(fact, lang);
          const resolved = resolveFactLocalizedContent(fact, lang, primarySlug);
          const factUrl = factTranslated
            ? `https://scrolly.live${buildFactPathForLang(primarySlug, lang)}`
            : `https://scrolly.live${buildFactPathForLang(primarySlug, 'en')}`;
          return {
            '@type': 'ListItem',
            position: idx + 1,
            url: factUrl,
            name: resolved.content.title,
          };
        }),
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Scrolly',
            item: `https://scrolly.live/${lang}`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: label,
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

      <div className="min-h-screen bg-cik-bg pb-16 text-cik-text" dir={dir}>
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex max-w-[42.5rem] items-center justify-between gap-3 px-4 py-3">
            <Link
              href={`/${lang}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{uiStrings.backToFeed}</span>
            </Link>

            <div className="inline-flex items-center rounded-pill border border-cik-line bg-cik-surface p-0.5 shadow-e1">
              <span className="rounded-pill bg-cik-cta px-3 py-1 text-xs font-black uppercase text-cik-on-cta">
                {lang.toUpperCase()}
              </span>
              <Link
                href={buildCategoryHref(canonicalSlug, 'tr')}
                className="inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-2.5 py-1 text-xs font-extrabold uppercase text-cik-text hover:text-cik-cta"
              >
                TR
              </Link>
              <Link
                href={buildCategoryHref(canonicalSlug, 'en')}
                className="inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-2.5 py-1 text-xs font-extrabold uppercase text-cik-text hover:text-cik-cta"
              >
                EN
              </Link>
            </div>
          </div>

          <nav
            aria-label="Categories"
            className="mx-auto flex max-w-[42.5rem] items-center gap-2 overflow-x-auto px-4 pb-3 no-scrollbar"
          >
            {CATEGORY_ROUTE_SLUGS.map((slugItem) => {
              const idItem = categoryRouteSlugToId(slugItem)!;
              const metaItem = getCategoryMeta(idItem);
              const isActive = idItem === categoryId;
              return (
                <Link
                  key={slugItem}
                  href={buildCategoryPathForLang(slugItem, lang)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-pill border px-3.5 py-1.5 text-xs font-extrabold transition-colors ${
                    isActive
                      ? 'border-cik-line bg-cik-pink text-cik-cta'
                      : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                  }`}
                >
                  <img
                    src={CATEGORY_SUB_ICON_MAP[idItem]}
                    alt=""
                    aria-hidden="true"
                    width={16}
                    height={16}
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                  <span>{metaItem.label[lang] ?? metaItem.label.en}</span>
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
              href={`/${lang}`}
              className="inline-flex items-center gap-1 hover:text-cik-cta hover:underline"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Scrolly</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-cik-text" aria-hidden="true" />
            <span className="font-bold text-cik-text">{label}</span>
          </nav>

          <section className="rounded-sticker border border-cik-line bg-cik-pink p-5 text-cik-text shadow-sticker">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl">
                <div className="inline-flex flex-wrap items-center gap-2 rounded-pill bg-cik-surface px-3 py-1 text-xs font-extrabold text-cik-text shadow-sm">
                  <Sparkles className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                  <span>{categoryFacts.length} · {lang.toUpperCase()}</span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <img
                    src={CATEGORY_SUB_ICON_MAP[categoryId]}
                    alt=""
                    aria-hidden="true"
                    width={36}
                    height={36}
                    className="h-8 w-8 shrink-0 object-contain sm:h-9 sm:w-9"
                  />
                  <h1 className="cik-title-1 text-cik-text">{label}</h1>
                </div>

                <p className="cik-body mt-3 text-cik-text">{description}</p>

                {!hasTranslated ? (
                  <p className="mt-2 rounded-xl border border-cik-line bg-cik-surface px-3 py-2 text-xs font-semibold text-cik-text-2">
                    {getLanguageMeta(lang)?.nativeName || lang.toUpperCase()} — English verified cards shown while localized archive entries are generated.
                  </p>
                ) : null}

                <div className="mt-4">
                  <Link
                    href={`/${lang}`}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-pill bg-cik-cta px-5 py-3 font-display text-sm font-bold text-cik-on-cta shadow-md hover:opacity-90"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    <span>{uiStrings.navFeed}</span>
                  </Link>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-center self-start rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm sm:self-center">
                <img
                  src={CATEGORY_ILLUSTRATION_MAP[categoryId]}
                  alt={label}
                  width={112}
                  height={112}
                  className="h-24 w-24 object-contain sm:h-28 sm:w-28"
                />
              </div>
            </div>
          </section>

          <section aria-labelledby="multilingual-category-grid" className="mt-8">
            <h2
              id="multilingual-category-grid"
              className="mb-4 font-display text-lg font-bold text-cik-text sm:text-xl"
            >
              {label}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              {pageFacts.map((fact) => {
                const primarySlug = getFactPrimarySlug(fact);
                const factTranslated = hasFactTranslatedContent(fact, lang);
                const { content } = resolveFactLocalizedContent(fact, lang, primarySlug);
                const factHref = factTranslated
                  ? buildFactPathForLang(primarySlug, lang)
                  : buildFactPathForLang(primarySlug, 'en');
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
                          <span>{content.tag || label}</span>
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

                      <div className="mt-3 flex items-center gap-2 cik-caption-2 font-bold">
                        <span className="inline-flex items-center gap-1 rounded-pill bg-cik-surface-2 px-2 py-0.5 text-cik-text">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>{Math.max(15, fact.readingTimeSec ?? 25)}s</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-end border-t border-cik-line pt-3">
                      <Link
                        href={factHref}
                        className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-extrabold text-cik-cta hover:underline"
                      >
                        <span>{uiStrings.readFullPage}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>

            {pageCount > 1 && (
              <nav
                aria-label="Pages"
                className="mt-8 flex flex-wrap items-center justify-center gap-2"
              >
                {prevUrl ? (
                  <Link
                    href={prevUrl}
                    rel="prev"
                    className="inline-flex min-h-[44px] items-center rounded-pill border border-cik-line bg-cik-surface px-4 text-sm font-bold text-cik-text"
                  >
                    ←
                  </Link>
                ) : null}
                {Array.from({ length: pageCount }, (_, index) => {
                  const pageNumber = index + 1;
                  const href = buildCategoryPathForLang(canonicalSlug, lang, pageNumber);
                  const current = pageNumber === page;
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={current ? 'page' : undefined}
                      className={`inline-flex h-11 min-w-11 items-center justify-center rounded-pill px-3 text-sm font-extrabold ${
                        current
                          ? 'bg-cik-cta text-cik-on-cta'
                          : 'border border-cik-line bg-cik-surface text-cik-text'
                      }`}
                    >
                      {pageNumber}
                    </Link>
                  );
                })}
                {nextUrl ? (
                  <Link
                    href={nextUrl}
                    rel="next"
                    className="inline-flex min-h-[44px] items-center rounded-pill border border-cik-line bg-cik-surface px-4 text-sm font-bold text-cik-text"
                  >
                    →
                  </Link>
                ) : null}
              </nav>
            )}
          </section>
        </MainLandmark>

        <SiteTrustFooter lang="en" />
      </div>
    </>
  );
}
