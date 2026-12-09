import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import MainLandmark from '@/components/cikartma/MainLandmark';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Clock,
  Compass,
  Film,
  Home,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import HtmlLangSync from '@/components/HtmlLangSync';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import {
  CATEGORY_DESCRIPTIONS,
  getCategoryMeta,
  type Language,
} from '@/i18n/translations';
import { CATEGORY_PAGE_SIZE } from '@/lib/categoryPages';
import { getAllFactsServer } from '@/lib/db';
import {
  buildCategoryCanonicalUrlForLang,
  buildCategoryPathForLang,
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
  CATEGORY_ROUTE_SLUGS,
  categoryIdToRouteSlug,
  categoryRouteSlugToId,
  getFactPrimarySlug,
  getFactUrl,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import { CATEGORY_ILLUSTRATION_MAP, CATEGORY_SUB_ICON_MAP } from '@/utils/fluentAssets';

function selectCategoryTitle(label: string, lang: Language, pageLabel: string): string {
  const candidates =
    lang === 'tr'
      ? [
          `${label} Bilgi Kartları, Kaynaklı Arşiv & Quiz${pageLabel} | Scrolly`,
          `${label} Bilgi Kartları, Kaynaklı Arşiv${pageLabel} | Scrolly`,
          `${label} Bilgi Kartları & Quiz${pageLabel} | Scrolly`,
        ]
      : [
          `${label} Verified Fact Cards & Micro-Learning${pageLabel} | Scrolly`,
          `${label} Verified Fact Cards & Quiz${pageLabel} | Scrolly`,
          `${label} Verified Fact Cards${pageLabel} | Scrolly`,
        ];
  const fitting = candidates.find((c) => c.length <= 60);
  return fitting ?? fitDocumentTitle(candidates[0]);
}

export async function buildCategoryMetadata(
  categorySlug: string,
  lang: EnabledLanguageCode,
  page = 1
): Promise<Metadata> {
  const categoryId = categoryRouteSlugToId(categorySlug);
  if (!categoryId) {
    return {
      title: lang === 'tr' ? 'Kategori Bulunamadı | Scrolly' : 'Category Not Found | Scrolly',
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
  const title =
    lang === 'tr' || lang === 'en'
      ? selectCategoryTitle(label, lang, pageLabel)
      : fitDocumentTitle(`${label} — Verified Facts & Quiz${pageLabel} | Scrolly`);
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

interface CategoryArchiveViewProps {
  categorySlug: string;
  lang: EnabledLanguageCode;
  page?: number;
}

export default async function CategoryArchiveView({
  categorySlug,
  lang,
  page = 1,
}: CategoryArchiveViewProps) {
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
  const pageFacts = categoryFacts.slice((page - 1) * CATEGORY_PAGE_SIZE, page * CATEGORY_PAGE_SIZE);

  const isTrOrEn = lang === 'tr' || lang === 'en';
  const catMeta = getCategoryMeta(categoryId);
  const canonicalSlug = categoryIdToRouteSlug(categoryId);
  const hasTranslated = hasCategoryTranslatedContent(categoryFacts, lang);
  const canonicalUrl = buildCategoryCanonicalUrlForLang(canonicalSlug, lang, page);
  const label = catMeta.label[lang] ?? catMeta.label.en;
  const description = CATEGORY_DESCRIPTIONS[categoryId][lang] ?? CATEGORY_DESCRIPTIONS[categoryId].en;
  const uiStrings = getUiStringsSyncServer(lang);
  const dir = getLanguageMeta(lang)?.dir ?? 'ltr';
  const homeHref = isTrOrEn ? '/' : `/?lang=${lang}`;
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
            ? `https://scrolly.live${getFactUrl(fact, lang)}`
            : `https://scrolly.live${getFactUrl(fact, 'en')}`;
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
            name: lang === 'tr' ? 'Ana Sayfa' : lang === 'en' ? 'Home' : 'Scrolly',
            item: 'https://scrolly.live',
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
      <HtmlLangSync lang={lang} />
      {prevUrl && <link rel="prev" href={prevUrl} />}
      {nextUrl && <link rel="next" href={nextUrl} />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(jsonLd),
        }}
      />

      <div className="min-h-screen bg-cik-bg pb-16 text-cik-text" dir={dir}>
        {/* Sticky Top Bar */}
        <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
          <div className="mx-auto flex max-w-[42.5rem] items-center justify-between gap-3 px-4 py-3">
            <Link
              href={homeHref}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>
                {lang === 'tr'
                  ? 'İnteraktif Akışa Dön'
                  : lang === 'en'
                    ? 'Interactive Feed'
                    : uiStrings.backToFeed}
              </span>
            </Link>

            <div className="inline-flex items-center rounded-pill border border-cik-line bg-cik-surface p-0.5 shadow-e1">
              {!isTrOrEn && (
                <span className="rounded-pill bg-cik-cta px-3 py-1 text-xs font-black uppercase text-cik-on-cta">
                  {lang.toUpperCase()}
                </span>
              )}
              <Link
                href={buildCategoryPathForLang(canonicalSlug, 'tr')}
                className={`inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-3 py-1 text-xs font-extrabold uppercase ${
                  lang === 'tr'
                    ? 'bg-cik-cta text-cik-on-cta'
                    : 'text-cik-text hover:text-cik-cta'
                }`}
              >
                TR
              </Link>
              <Link
                href={buildCategoryPathForLang(canonicalSlug, 'en')}
                className={`inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-pill px-3 py-1 text-xs font-extrabold uppercase ${
                  lang === 'en'
                    ? 'bg-cik-cta text-cik-on-cta'
                    : 'text-cik-text hover:text-cik-cta'
                }`}
              >
                EN
              </Link>
            </div>
          </div>

          {/* 17-Category Navigation Strip */}
          <nav
            aria-label={lang === 'tr' ? 'Kategoriler' : 'Categories'}
            className="mx-auto flex max-w-[42.5rem] items-center gap-2 overflow-x-auto px-4 pb-3 no-scrollbar"
          >
            {CATEGORY_ROUTE_SLUGS.map((slugItem) => {
              const idItem = categoryRouteSlugToId(slugItem)!;
              const metaItem = getCategoryMeta(idItem);
              const isActive = idItem === categoryId;
              const href = buildCategoryPathForLang(slugItem, lang);
              return (
                <Link
                  key={slugItem}
                  href={href}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-pill border px-3.5 py-1.5 text-xs font-extrabold transition-colors ${
                    isActive
                      ? `${metaItem.borderClass} ${metaItem.pillBg} ${metaItem.accentText}`
                      : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                  }`}
                >
                  <img
                    src={CATEGORY_SUB_ICON_MAP[idItem]}
                    alt=""
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                  <span>{metaItem.label[lang] ?? metaItem.label.en}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        <MainLandmark className="mx-auto max-w-[42.5rem] scroll-mt-36 px-4 pt-6">
          {/* Semantic Breadcrumb */}
          <nav
            aria-label="Breadcrumb"
            className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-cik-text"
          >
            <Link
              href={homeHref}
              className="inline-flex items-center gap-1 hover:text-cik-cta hover:underline"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{lang === 'tr' ? 'Ana Sayfa' : lang === 'en' ? 'Home' : 'Scrolly'}</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-cik-text" aria-hidden="true" />
            <span className="font-bold text-cik-text">{label}</span>
          </nav>

          {/* Category Hero */}
          <section className="rounded-sticker border border-cik-line bg-cik-pink p-5 text-cik-text shadow-sticker">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl">
                <div className="inline-flex flex-wrap items-center gap-2 rounded-pill bg-cik-surface px-3 py-1 text-xs font-extrabold text-cik-text shadow-sm">
                  <Sparkles className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                  <span>
                    {lang === 'tr'
                      ? `${categoryFacts.length} Doğrulanmış Bilgi Kartı`
                      : lang === 'en'
                        ? `${categoryFacts.length} Verified Fact Cards`
                        : `${categoryFacts.length} · ${lang.toUpperCase()}`}
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <img
                    src={CATEGORY_SUB_ICON_MAP[categoryId]}
                    alt=""
                    aria-hidden="true"
                    className="h-8 w-8 shrink-0 object-contain sm:h-9 sm:w-9"
                  />
                  <h1 className="cik-title-1 text-cik-text">{label}</h1>
                </div>

                <p className="cik-body mt-3 text-cik-text">
                  {description}
                </p>

                {!isTrOrEn && !hasTranslated ? (
                  <p className="mt-2 rounded-xl border border-cik-line bg-cik-surface px-3 py-2 text-xs font-semibold text-cik-text-2">
                    {getLanguageMeta(lang)?.nativeName || lang.toUpperCase()} — English verified cards shown while localized archive entries are generated.
                  </p>
                ) : null}

                <div className="mt-4">
                  <Link
                    href={homeHref}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-pill bg-cik-bg px-5 py-3 font-display text-sm font-bold text-cik-text shadow-md hover:opacity-90"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {lang === 'tr'
                        ? 'Akışta Keşfet'
                        : lang === 'en'
                          ? 'Explore in Feed'
                          : uiStrings.navFeed}
                    </span>
                  </Link>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-center self-start rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm sm:self-center">
                <img
                  src={CATEGORY_ILLUSTRATION_MAP[categoryId]}
                  alt={label}
                  className="h-24 w-24 object-contain sm:h-28 sm:w-28"
                />
              </div>
            </div>
          </section>

          {/* Fact Articles Index Grid */}
          <section
            aria-labelledby="category-facts-list-heading"
            className="mt-8"
          >
            <h2
              id="category-facts-list-heading"
              className="mb-4 font-display text-lg font-bold text-cik-text sm:text-xl"
            >
              {lang === 'tr'
                ? `${catMeta.label.tr} Alanındaki Tüm Keşifler`
                : lang === 'en'
                  ? `All Verified Discoveries in ${catMeta.label.en}`
                  : label}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              {pageFacts.map((fact) => {
                const primarySlug = getFactPrimarySlug(fact);
                const factTranslated = hasFactTranslatedContent(fact, lang);
                const { content: factContent } = resolveFactLocalizedContent(fact, lang, primarySlug);
                const factHref = factTranslated
                  ? getFactUrl(fact, lang)
                  : getFactUrl(fact, 'en');
                const sourceName =
                  factContent.sourceName ||
                  fact.sourceName ||
                  factContent.sourceHint ||
                  'Scrolly Archive';
                const hasGifPreview = Boolean(fact.gifUrl);
                const hasInteractiveGuess = Boolean(factContent.guessChallenge);
                const readSec = Math.max(15, fact.readingTimeSec ?? 25);

                return (
                  <article
                    key={fact.id}
                    className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm transition-transform hover:-translate-y-0.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                        <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta">
                          <img
                            src={CATEGORY_SUB_ICON_MAP[categoryId]}
                            alt=""
                            aria-hidden="true"
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span>{factContent.tag || label}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 cik-caption-2 text-cik-mint-text">
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="max-w-[160px] truncate">{sourceName}</span>
                        </span>
                      </div>

                      <h3 className="mt-3 font-display text-lg font-bold leading-snug text-cik-text">
                        <Link
                          href={factHref}
                          className="hover:text-cik-cta hover:underline"
                        >
                          {factContent.title}
                        </Link>
                      </h3>

                      <p className="mt-2 text-sm leading-relaxed text-cik-text">
                        {factContent.factText}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 cik-caption-2 font-bold">
                        <span className="inline-flex items-center gap-1 rounded-pill bg-cik-surface-2 px-2 py-0.5 text-cik-text">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>{readSec}s</span>
                        </span>
                        {hasGifPreview && (
                          <span className="inline-flex items-center gap-1 rounded-pill bg-cik-pink px-2 py-0.5 text-cik-cta">
                            <Film className="h-3 w-3" aria-hidden="true" />
                            <span>{lang === 'tr' ? 'GIF Sahne' : 'GIF Scene'}</span>
                          </span>
                        )}
                        {hasInteractiveGuess && (
                          <span className="inline-flex items-center gap-1 rounded-pill bg-cik-butter px-2 py-0.5 text-cik-butter-text">
                            <Target className="h-3 w-3" aria-hidden="true" />
                            <span>{lang === 'tr' ? 'Tahmin Et' : 'Guess'}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-cik-line pt-3">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-cik-text">
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {lang === 'tr' ? 'Soru & Bilimsel Açıklama' : 'Q&A & Science'}
                        </span>
                      </span>

                      <Link
                        href={factHref}
                        className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-extrabold text-cik-cta hover:underline"
                      >
                        <span>
                          {lang === 'tr'
                            ? 'Kartı İncele'
                            : lang === 'en'
                              ? 'Read Fact'
                              : uiStrings.readFullPage}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>

            {pageCount > 1 && (
              <nav
                aria-label={lang === 'tr' ? 'Sayfalar' : 'Pages'}
                className="mt-8 flex flex-wrap items-center justify-center gap-2"
              >
                {prevUrl && (
                  <Link
                    href={prevUrl}
                    rel="prev"
                    className="inline-flex min-h-[44px] items-center rounded-pill border border-cik-line bg-cik-surface px-4 text-sm font-bold text-cik-text"
                  >
                    {lang === 'tr' ? 'Önceki' : lang === 'en' ? 'Previous' : '←'}
                  </Link>
                )}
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
                {nextUrl && (
                  <Link
                    href={nextUrl}
                    rel="next"
                    className="inline-flex min-h-[44px] items-center rounded-pill border border-cik-line bg-cik-surface px-4 text-sm font-bold text-cik-text"
                  >
                    {lang === 'tr' ? 'Sonraki' : lang === 'en' ? 'Next' : '→'}
                  </Link>
                )}
              </nav>
            )}
          </section>
        </MainLandmark>

        <SiteTrustFooter lang={lang === 'tr' ? 'tr' : 'en'} />
      </div>
    </>
  );
}
