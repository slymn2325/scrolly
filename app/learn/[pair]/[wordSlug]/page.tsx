import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Home, Languages } from 'lucide-react';
import LearnWordCardInteractive from '@/components/LearnWordCardInteractive';
import MainLandmark from '@/components/cikartma/MainLandmark';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import { CANONICAL_ORIGIN } from '@/lib/factMultilingual';
import { getLanguageMeta } from '@/lib/languages';
import { getAllLearnPageEntries, resolveLearnPageEntry } from '@/lib/learnPages';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { resolveTurkishWordBySlug } from '@/lib/turkishSeoServer';
import { buildFactMetaDescription, fitDocumentTitle } from '@/utils/factSeo';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';

export const revalidate = 3600;

interface LearnPageProps {
  params: Promise<{ pair: string; wordSlug: string }>;
}

function buildLearnTitle(word: string, pairBadge: string, cefr: string): string {
  const candidates = [
    `${word} (${pairBadge}) — ${cefr} Meaning, Audio & Practice | Scrolly`,
    `${word} (${pairBadge}) — ${cefr} Meaning, Audio & Quiz | Scrolly`,
    `${word} (${pairBadge}) — ${cefr} Meaning & Audio | Scrolly`,
    `${word} (${pairBadge}) — Meaning & Audio | Scrolly`,
    `${word} — Language Lab Card | Scrolly`,
  ];
  const ideal = candidates.find((c) => c.length >= 50 && c.length <= 60);
  if (ideal) return ideal;
  const fitting = candidates.find((c) => c.length <= 60);
  return fitting ?? fitDocumentTitle(candidates[0]);
}

function buildLearnDescription(
  word: string,
  meaning: string,
  example: string,
  nativeName: string,
  targetName: string
): string {
  const base = `${word} (${nativeName} → ${targetName}) means "${meaning}". Example: "${example}"`;
  return buildFactMetaDescription(base, {
    deepDiveDetail:
      'Listen to 1.0x and 0.7x native pronunciation, study IPA phonetics, cultural nuance, and test recall on Scrolly Language Lab.',
    lang: 'en',
  });
}

export async function generateStaticParams() {
  const entries = await getAllLearnPageEntries();
  return entries
    .filter((entry) => entry.pair !== 'tr-en')
    .map((entry) => ({
      pair: entry.pair,
      wordSlug: entry.wordSlug,
    }));
}

export async function generateMetadata({ params }: LearnPageProps): Promise<Metadata> {
  const { pair, wordSlug } = await params;
  const { entry } = await resolveLearnPageEntry(pair, wordSlug);
  if (!entry) {
    return {
      title: 'Vocabulary Card Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const nativeMeta = getLanguageMeta(entry.nativeLang);
  const targetMeta = getLanguageMeta(entry.targetLang);
  const pairBadge = `${entry.nativeLang.toUpperCase()}→${entry.targetLang.toUpperCase()}`;
  const cefr = (entry.card.cefrLevel || 'B2').toUpperCase();
  const title = buildLearnTitle(entry.card.word, pairBadge, cefr);
  const description = buildLearnDescription(
    entry.card.word,
    entry.card.meaningTr,
    entry.card.exampleEn,
    nativeMeta?.englishName || entry.nativeLang,
    targetMeta?.englishName || entry.targetLang
  );
  const canonicalUrl = `${CANONICAL_ORIGIN}/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
  const ogImageUrl = `${CANONICAL_ORIGIN}/api/og/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;

  return {
    title,
    description,
    keywords: [
      entry.card.word,
      `${entry.nativeLang}-${entry.targetLang}`,
      ...(entry.card.examTags ?? []),
      'Language Lab',
      'Scrolly',
    ],
    alternates: {
      canonical: canonicalUrl,
      languages: {
        [entry.nativeLang]: canonicalUrl,
        'x-default': canonicalUrl,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'article',
      locale: (nativeMeta?.bcp47 || 'en-US').replace('-', '_'),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${entry.card.word} (${pairBadge}) — Scrolly Language Lab`,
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

export default async function LearnWordPage({ params }: LearnPageProps) {
  const { pair, wordSlug } = await params;
  if (pair.trim().toLowerCase() === 'tr-en') {
    const resolvedWord = await resolveTurkishWordBySlug(wordSlug);
    if (!resolvedWord) {
      notFound();
    }
    permanentRedirect(`/kelime/${encodeURIComponent(resolvedWord.entry.slug)}`);
  }
  const { entry, related } = await resolveLearnPageEntry(pair, wordSlug);
  if (!entry) {
    notFound();
  }

  const nativeMeta = getLanguageMeta(entry.nativeLang);
  const targetMeta = getLanguageMeta(entry.targetLang);
  const targetBcp47 = targetMeta?.bcp47 ?? 'en-US';
  const nativeBcp47 = nativeMeta?.bcp47 ?? 'tr-TR';
  const targetDir = targetMeta?.dir ?? 'ltr';
  const nativeDir = nativeMeta?.dir ?? 'ltr';
  const canonicalUrl = `${CANONICAL_ORIGIN}/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
  const ogImageUrl = `${CANONICAL_ORIGIN}/api/og/learn/${encodeURIComponent(entry.pair)}/${encodeURIComponent(entry.wordSlug)}`;
  const phoneticDisplay = formatPhoneticForDisplay(entry.card.phonetic);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'DefinedTerm',
        '@id': `${canonicalUrl}#term`,
        name: entry.card.word,
        description: `${entry.card.meaningTr} — ${entry.card.definitionEn}`,
        termCode: entry.card.cefrLevel || 'B2',
        inLanguage: targetBcp47,
        inDefinedTermSet: {
          '@type': 'DefinedTermSet',
          name: 'Scrolly Language Lab 2.0',
          url: `${CANONICAL_ORIGIN}/?category=vocabulary`,
        },
      },
      {
        '@type': 'LearningResource',
        '@id': `${canonicalUrl}#resource`,
        name: `${entry.card.word} (${entry.nativeLang.toUpperCase()} → ${entry.targetLang.toUpperCase()})`,
        description: entry.card.definitionEn || entry.card.meaningTr,
        educationalLevel: entry.card.cefrLevel || 'B2',
        learningResourceType: 'Vocabulary Card',
        inLanguage: [nativeBcp47, targetBcp47],
        teaches: entry.card.word,
        image: ogImageUrl,
        url: canonicalUrl,
        provider: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: CANONICAL_ORIGIN,
        },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: entry.nativeLang === 'tr' ? 'Ana Sayfa' : 'Home',
            item: CANONICAL_ORIGIN,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Language Lab 2.0',
            item: `${CANONICAL_ORIGIN}/?category=vocabulary`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: `${entry.card.word} (${entry.nativeLang.toUpperCase()}→${entry.targetLang.toUpperCase()})`,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  const footerLang = entry.nativeLang === 'tr' ? 'tr' : 'en';

  return (
    <>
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
              href={`/?category=vocabulary&nativeLang=${entry.nativeLang}&targetLang=${entry.targetLang}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Language Lab 2.0</span>
            </Link>

            <span className="inline-flex items-center gap-1.5 rounded-pill border border-cik-line bg-cik-pink px-3.5 py-1.5 text-xs font-black text-cik-cta">
              <Languages className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {nativeMeta?.nativeName || entry.nativeLang.toUpperCase()} →{' '}
                {targetMeta?.nativeName || entry.targetLang.toUpperCase()}
              </span>
            </span>
          </div>
        </header>

        <MainLandmark className="mx-auto max-w-[42.5rem] px-4 pt-6">
          <nav
            aria-label="Breadcrumb"
            className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-cik-text"
          >
            <Link
              href="/"
              className="inline-flex items-center gap-1 hover:text-cik-cta hover:underline"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{entry.nativeLang === 'tr' ? 'Ana Sayfa' : 'Home'}</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-cik-text" aria-hidden="true" />
            <Link href="/?category=vocabulary" className="hover:text-cik-cta hover:underline">
              Language Lab
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-cik-text" aria-hidden="true" />
            <span className="font-bold text-cik-text">{entry.card.word}</span>
          </nav>

          <article className="space-y-6">
            <LearnWordCardInteractive
              card={entry.card}
              targetBcp47={targetBcp47}
              targetDir={targetDir}
              nativeDir={nativeDir}
              nativeLang={entry.nativeLang}
            />

            <section
              aria-labelledby="linguistic-details-heading"
              className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-sm"
            >
              <h2
                id="linguistic-details-heading"
                className="flex items-center gap-2 font-display text-base font-bold text-cik-text"
              >
                <BookOpen className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                <span>
                  {entry.nativeLang === 'tr' ? 'Dilbilgisel Künye' : 'Linguistic Reference'}
                </span>
              </h2>

              <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <dt className="cik-caption-2 font-black uppercase tracking-wider text-cik-text-2">
                    {entry.nativeLang === 'tr' ? 'Dil Çifti' : 'Language Pair'}
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-cik-text">
                    {nativeMeta?.englishName || entry.nativeLang} →{' '}
                    {targetMeta?.englishName || entry.targetLang}
                  </dd>
                </div>

                <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <dt className="cik-caption-2 font-black uppercase tracking-wider text-cik-text-2">
                    {entry.nativeLang === 'tr' ? 'Telaffuz / IPA' : 'Phonetic / IPA'}
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-cik-text">
                    <span>{phoneticDisplay || entry.card.romanization || entry.card.word}</span>
                    {entry.card.romanization && phoneticDisplay ? (
                      <span className="ml-2 text-xs text-cik-text-2">
                        ({entry.card.romanization})
                      </span>
                    ) : null}
                  </dd>
                </div>

                <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <dt className="cik-caption-2 font-black uppercase tracking-wider text-cik-text-2">
                    CEFR
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-cik-text">
                    {entry.card.cefrLevel || 'B2'} · {entry.card.partOfSpeech}
                  </dd>
                </div>

                <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-3">
                  <dt className="cik-caption-2 font-black uppercase tracking-wider text-cik-text-2">
                    {entry.nativeLang === 'tr' ? 'Eş Anlamlılar' : 'Synonyms'}
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-cik-text">
                    {entry.card.synonyms && entry.card.synonyms.length > 0
                      ? entry.card.synonyms.join(', ')
                      : '—'}
                  </dd>
                </div>
              </dl>
            </section>
          </article>

          {related.length > 0 ? (
            <section aria-labelledby="related-learn-heading" className="mt-8">
              <h2
                id="related-learn-heading"
                className="mb-3 font-display text-lg font-bold text-cik-text"
              >
                {entry.nativeLang === 'tr'
                  ? 'Diğer Dil Kartlarını Keşfet'
                  : 'Explore More Language Lab Cards'}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {related.map((item) => (
                  <Link
                    key={`${item.pair}-${item.wordSlug}`}
                    href={`/learn/${encodeURIComponent(item.pair)}/${encodeURIComponent(item.wordSlug)}`}
                    className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm transition-transform hover:-translate-y-0.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                        <span className="rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta">
                          {item.nativeLang.toUpperCase()} → {item.targetLang.toUpperCase()}
                        </span>
                        <span className="text-cik-text-2">{item.card.cefrLevel || 'B2'}</span>
                      </div>
                      <h3 className="mt-2 font-display text-base font-bold text-cik-text">
                        {item.card.word}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs text-cik-text-2">
                        {item.card.meaningTr}
                      </p>
                    </div>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta">
                      <span>{entry.nativeLang === 'tr' ? 'Kartı Aç' : 'Open Card'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </MainLandmark>

        <SiteTrustFooter lang={footerLang} />
      </div>
    </>
  );
}
