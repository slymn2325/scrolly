import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import MainLandmark from '@/components/cikartma/MainLandmark';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Compass,
  ExternalLink,
  Home,
  Microscope,
  Swords,
} from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import KartGuessInteractive from '@/components/KartGuessInteractive';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import { getSampleArticleBody } from '@/data/sampleArticleBodies';
import { getCategoryMeta } from '@/i18n/translations';
import { buildDirectAnswerSummary } from '@/lib/factMultilingual';
import { formatValueWithUnit } from '@/lib/formatUnit';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { getIndexableTurkishFacts, resolveFactByKartSlug } from '@/lib/turkishSeoServer';
import { buildFactDocumentTitle, buildFactMetaDescription } from '@/utils/factSeo';
import { factHasLocale, getRelatedFactsFromPool } from '@/utils/factsData';
import { CATEGORY_SUB_ICON_MAP } from '@/utils/fluentAssets';
import { safeExternalHref } from '@/utils/phoneticDisplay';
import { buildFactDetailArticle } from '@/utils/topicMotif';
import {
  TURKISH_SITE_ORIGIN,
  categoryIdToTurkishSlug,
  getTurkishCategoryHref,
  getTurkishFactHref,
} from '@/utils/turkishSeo';

export const revalidate = 3600;

interface KartPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const entries = await getIndexableTurkishFacts();
  return entries.map((entry) => ({ slug: entry.kartSlug }));
}

export async function generateMetadata({ params }: KartPageProps): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolveFactByKartSlug(slug);
  if (!resolved) {
    return {
      title: 'Kart Bulunamadı | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const { entry } = resolved;
  const { fact, kartSlug, primarySlug } = entry;
  const tr = fact.tr;
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label.tr;
  const resolvedSourceName =
    tr.sourceName || fact.sourceName || tr.sourceHint || 'Scrolly Bilim Arşivi';
  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kart/${encodeURIComponent(kartSlug)}`;
  const enAvailable = factHasLocale(fact, 'en');
  const enUrl = `${TURKISH_SITE_ORIGIN}/en/fact/${encodeURIComponent(primarySlug)}`;
  const ogImageUrl = `${TURKISH_SITE_ORIGIN}/api/og/fact/${encodeURIComponent(primarySlug)}`;

  const title = buildFactDocumentTitle(tr.title, {
    categoryLabel: catLabel,
    lang: 'tr',
  });
  const description = buildFactMetaDescription(tr.factText, {
    deepDiveDetail: tr.deepDiveDetail,
    sourceName: resolvedSourceName,
    lang: 'tr',
  });

  return {
    title,
    description,
    keywords: [catLabel, tr.tag, 'Scrolly', 'Hızlı Tahmin', resolvedSourceName].filter(
      (item): item is string => Boolean(item)
    ),
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: canonicalUrl,
        ...(enAvailable ? { en: enUrl } : {}),
        'x-default': canonicalUrl,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'article',
      locale: 'tr_TR',
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: tr.title,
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

export default async function KartDetailPage({ params }: KartPageProps) {
  const { slug } = await params;
  const resolved = await resolveFactByKartSlug(slug);
  if (!resolved) {
    notFound();
  }
  if (!resolved.isCanonical) {
    permanentRedirect(getTurkishFactHref(resolved.entry.fact));
  }

  const { entry, allEntries } = resolved;
  const { fact, kartSlug, primarySlug, updatedAt } = entry;
  const tr = fact.tr;
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label.tr;
  const categorySlug = categoryIdToTurkishSlug(fact.category);
  const categoryHref = getTurkishCategoryHref(fact.category);
  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kart/${encodeURIComponent(kartSlug)}`;
  const ogImageUrl = `${TURKISH_SITE_ORIGIN}/api/og/fact/${encodeURIComponent(primarySlug)}`;
  const resolvedSourceName =
    tr.sourceName || fact.sourceName || tr.sourceHint || 'Scrolly Doğrulanmış Arşivi';
  const resolvedSourceUrl = safeExternalHref(tr.sourceUrl || fact.sourceUrl);

  const guessChallenge = tr.guessChallenge ?? {
    type: 'binary' as const,
    prompt: tr.quiz.question,
    options: tr.quiz.options,
    correctOptionIndex: tr.quiz.correctIndex,
  };

  let realAnswerDisplay = '';
  if (guessChallenge.type === 'slider' && typeof guessChallenge.correctValue === 'number') {
    realAnswerDisplay = formatValueWithUnit(guessChallenge.correctValue, guessChallenge.unit, 'tr');
  } else if (
    Array.isArray(guessChallenge.options) &&
    typeof guessChallenge.correctOptionIndex === 'number'
  ) {
    realAnswerDisplay = guessChallenge.options[guessChallenge.correctOptionIndex] || '';
  }
  if (!realAnswerDisplay) {
    realAnswerDisplay = tr.quiz.options[tr.quiz.correctIndex] || '';
  }

  const sampleArticleBody = getSampleArticleBody(
    [fact.id, fact.slug, tr.slug, fact.en.slug],
    'tr'
  );
  const enrichedArticle = buildFactDetailArticle(
    {
      factText: tr.factText,
      deepDiveDetail: tr.deepDiveDetail,
      articleBody: sampleArticleBody,
      tag: tr.tag,
      sourceHint: tr.sourceHint,
      quiz: tr.quiz,
    },
    'tr'
  );
  const directAnswer = buildDirectAnswerSummary(tr, 'tr');

  const rawParagraphs = [
    directAnswer && directAnswer !== tr.factText ? tr.factText : '',
    tr.deepDiveDetail || '',
    enrichedArticle.article || '',
  ]
    .join('\n\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const dedupedParagraphs: string[] = [];
  const seenParagraphs = new Set<string>();
  for (const para of rawParagraphs) {
    const key = para.toLowerCase().replace(/\s+/g, ' ');
    if (seenParagraphs.has(key)) continue;
    seenParagraphs.add(key);
    dedupedParagraphs.push(para);
  }

  const kartSlugByFactId = new Map(allEntries.map((item) => [item.fact.id, item.kartSlug]));
  const sameCategoryRelated = getRelatedFactsFromPool(
    fact,
    allEntries.map((item) => item.fact),
    6,
    true
  );
  const relatedFacts =
    sameCategoryRelated.length >= 4
      ? sameCategoryRelated
      : getRelatedFactsFromPool(
          fact,
          allEntries.map((item) => item.fact),
          6,
          false
        );

  const heroPosterSrc =
    fact.posterUrl && /^https:\/\//i.test(fact.posterUrl)
      ? fact.posterUrl
      : fact.gifUrl &&
          /^https:\/\//i.test(fact.gifUrl) &&
          !/\.(mp4|webm|mov)(?:$|[?#])/i.test(fact.gifUrl)
        ? fact.gifUrl
        : null;

  const publishedIso = fact.createdAt || updatedAt.toISOString();
  const quizCorrectText =
    tr.quiz.options[tr.quiz.correctIndex] ?? tr.quiz.options[0] ?? realAnswerDisplay;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${canonicalUrl}#article`,
        headline: tr.title,
        description: directAnswer || tr.factText,
        articleBody: dedupedParagraphs.join('\n\n') || tr.factText,
        inLanguage: 'tr-TR',
        datePublished: publishedIso,
        dateModified: updatedAt.toISOString(),
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': canonicalUrl,
        },
        image: ogImageUrl,
        about: {
          '@type': 'Thing',
          name: catLabel,
        },
        author: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: TURKISH_SITE_ORIGIN,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: TURKISH_SITE_ORIGIN,
          logo: {
            '@type': 'ImageObject',
            url: `${TURKISH_SITE_ORIGIN}/icon-512.png?v=20261119`,
          },
        },
        citation: resolvedSourceUrl ? [resolvedSourceUrl] : [resolvedSourceName],
      },
      {
        '@type': 'Quiz',
        '@id': `${canonicalUrl}#quiz`,
        name: tr.title,
        description: tr.quiz.question,
        inLanguage: 'tr-TR',
        hasPart: [
          {
            '@type': 'Question',
            eduQuestionType: 'Multiple choice',
            text: tr.quiz.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: tr.quiz.explanation ? `${quizCorrectText}. ${tr.quiz.explanation}` : quizCorrectText,
            },
            suggestedAnswer: tr.quiz.options.map((opt) => ({
              '@type': 'Answer',
              text: opt,
            })),
          },
        ],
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
            name: catLabel,
            item: `${TURKISH_SITE_ORIGIN}/kategori/${encodeURIComponent(categorySlug)}`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: tr.title,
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
          <div className="mx-auto flex max-w-[46rem] items-center justify-between gap-3 px-4 py-3">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Akışa Dön</span>
            </Link>

            <Link
              href={categoryHref}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-pill border border-cik-line bg-cik-pink px-3.5 py-1.5 text-xs font-extrabold text-cik-cta hover:opacity-90"
            >
              <span>{catMeta.emoji}</span>
              <span>{catLabel}</span>
            </Link>
          </div>
        </header>

        <MainLandmark className="mx-auto max-w-[46rem] px-4 pt-6">
          <nav
            aria-label="Breadcrumb"
            className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-cik-text-2"
          >
            <Link href="/" className="inline-flex items-center gap-1 text-cik-text hover:text-cik-cta hover:underline">
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ana Sayfa</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <Link href={categoryHref} className="text-cik-text hover:text-cik-cta hover:underline">
              {catLabel}
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="truncate font-bold text-cik-text">{tr.title}</span>
          </nav>

          <article className="space-y-6">
            <div className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1 sm:p-7">
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span className="inline-flex items-center gap-1 rounded-pill bg-cik-cta px-3 py-1 text-cik-on-cta">
                  <span>{catMeta.emoji}</span>
                  <span>{catLabel}</span>
                </span>
                {tr.tag ? (
                  <span className="rounded-pill bg-cik-surface-2 px-3 py-1 text-cik-text-2">
                    {tr.tag}
                  </span>
                ) : null}
                <span className="rounded-pill bg-cik-surface-2 px-3 py-1 text-cik-text-2">
                  {fact.readingTimeSec ?? 20} sn okuma
                </span>
              </div>

              <h1 className="cik-title-1 mt-4 text-cik-text">{tr.title}</h1>

              <p className="cik-body mt-3 text-cik-text-2">{directAnswer || tr.factText}</p>

              {heroPosterSrc ? (
                <div className="relative mt-5 aspect-[16/9] w-full overflow-hidden rounded-2xl border border-cik-line bg-cik-surface-2">
                  <img
                    src={heroPosterSrc}
                    alt={tr.title}
                    width={960}
                    height={540}
                    loading="eager"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}
            </div>

            {/* Interactive Quick Guess & Mini Comprehension Check */}
            <KartGuessInteractive factId={fact.id} challenge={guessChallenge} quiz={tr.quiz} />

            {/* SSR Rich Explanation Section for Googlebot & Deep Reading */}
            <section
              aria-labelledby="neden-nasil-heading"
              className="space-y-4 rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1 sm:p-7"
            >
              <h2
                id="neden-nasil-heading"
                className="flex items-center gap-2 font-display text-lg font-extrabold text-cik-text sm:text-xl"
              >
                <Microscope className="h-5 w-5 text-cik-cta" aria-hidden="true" />
                <span>Neden ve Nasıl?</span>
              </h2>

              <div className="rounded-2xl border border-cik-mint-text/20 bg-cik-mint p-4">
                <p className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-cik-mint-text">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Gerçek Cevap</span>
                </p>
                <p className="mt-1 font-display text-lg font-extrabold text-cik-mint-text">
                  {realAnswerDisplay}
                </p>
              </div>

              <div className="space-y-3 text-sm leading-relaxed text-cik-text sm:text-base">
                {dedupedParagraphs.map((paragraph, idx) => (
                  <p key={`${fact.id}-p-${idx}`}>{paragraph}</p>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cik-line bg-cik-surface-2 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-cik-text-2">
                  <BookOpen className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                  <span>Doğrulanmış Birincil Kaynak:</span>
                  <strong className="text-cik-text">{resolvedSourceName}</strong>
                </div>
                {resolvedSourceUrl ? (
                  <a
                    href={resolvedSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="kart-primary-source-link"
                    className="inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta underline underline-offset-2"
                  >
                    <span>Kaynağı İncele</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </section>

            <AdSlot variant="result-banner" lang="tr" />

            {/* CTA Buttons: Ana Akış + Scrolla 1v1 */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/"
                className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-cik-cta px-6 py-2.5 text-sm font-extrabold text-cik-on-cta shadow-sm hover:opacity-95"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>Ana Akışta Kartları Keşfet</span>
              </Link>
              <Link
                href="/?tab=duel"
                className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-6 py-2.5 text-sm font-extrabold text-cik-text shadow-sm hover:border-cik-cta"
              >
                <Swords className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                <span>Scrolla 1v1 Düello Oyna</span>
              </Link>
            </div>

            {/* Benzer Tahminler (4-6 internal links) */}
            {relatedFacts.length > 0 ? (
              <section aria-labelledby="benzer-tahminler-heading" className="space-y-3 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id="benzer-tahminler-heading"
                    className="font-display text-lg font-extrabold text-cik-text"
                  >
                    Benzer Tahminler
                  </h2>
                  <Link
                    href={categoryHref}
                    className="text-xs font-extrabold text-cik-cta hover:underline"
                  >
                    {catLabel} Kategorisini Gör →
                  </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {relatedFacts.slice(0, 6).map((rel) => {
                    const relMeta = getCategoryMeta(rel.category);
                    const relKartSlug = kartSlugByFactId.get(rel.id);
                    const relHref = relKartSlug
                      ? `/kart/${encodeURIComponent(relKartSlug)}`
                      : getTurkishFactHref(rel);
                    const relIcon = CATEGORY_SUB_ICON_MAP[rel.category] || relMeta.iconPath;

                    return (
                      <Link
                        key={rel.id}
                        href={relHref}
                        className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-cik-cta/50"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <img
                              src={relIcon}
                              alt=""
                              aria-hidden="true"
                              width={24}
                              height={24}
                              decoding="async"
                              className="h-6 w-6 object-contain"
                            />
                            <span className="cik-caption-2 font-extrabold text-cik-cta">
                              {relMeta.label.tr}
                            </span>
                          </div>
                          <h3 className="mt-2 font-display text-sm font-bold leading-snug text-cik-text">
                            {rel.tr.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs text-cik-text-2">
                            {rel.tr.factText}
                          </p>
                        </div>
                        <span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta">
                          <span>Tahmin Et &amp; İncele</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </article>
        </MainLandmark>

        <SiteTrustFooter lang="tr" />
      </div>
    </>
  );
}
