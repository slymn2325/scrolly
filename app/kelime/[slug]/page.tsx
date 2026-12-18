import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Home } from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import DeferredAdSense from '@/components/DeferredAdSense';
import MainLandmark from '@/components/cikartma/MainLandmark';
import KelimeQuizInteractive from '@/components/KelimeQuizInteractive';
import SiteTrustFooter from '@/components/SiteTrustFooter';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import { getAllTurkishWordEntries, resolveTurkishWordBySlug } from '@/lib/turkishSeoServer';
import { buildFactMetaDescription, fitDocumentTitle } from '@/utils/factSeo';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import { TURKISH_SITE_ORIGIN, getTurkishWordHref } from '@/utils/turkishSeo';

export const revalidate = 3600;

interface KelimePageProps {
  params: Promise<{ slug: string }>;
}

function buildKelimeTitle(word: string, cefr: string): string {
  const candidates = [
    `${word} (${cefr}) Ne Demek? Telaffuz & Test | Scrolly`,
    `${word} (${cefr}) Ne Demek? Telaffuz & Örnek | Scrolly`,
    `${word} (${cefr}) Ne Demek? Anlamı & Mini Test | Scrolly`,
    `${word} (${cefr}) Ne Demek? Anlamı, Telaffuz & Test | Scrolly`,
    `${word} (${cefr}) İngilizce Ne Demek? Anlamı & Test | Scrolly`,
    `${word} Ne Demek? Telaffuz, Örnek & Test | Scrolly`,
    `${word} (${cefr}) Anlamı, Telaffuz & Örnek | Scrolly`,
    `${word} Kelimesi Ne Demek? Örnek & Test | Scrolly`,
    `${word} Ne Demek? Örnek & Test | Scrolly`,
  ];
  const ideal = candidates.find((c) => c.length >= 50 && c.length <= 60);
  if (ideal) return ideal;
  const fitting = candidates.find((c) => c.length <= 60);
  return fitting ?? fitDocumentTitle(candidates[1]);
}

export async function generateStaticParams() {
  const entries = await getAllTurkishWordEntries();
  return entries.map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({ params }: KelimePageProps): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolveTurkishWordBySlug(slug);
  if (!resolved) {
    return {
      title: 'Kelime Bulunamadı | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const { entry } = resolved;
  const card = entry.card;
  const cefr = (card.cefrLevel || 'B2').toUpperCase();
  const title = buildKelimeTitle(card.word, cefr);
  const rawBase = `${card.word} (${cefr}) İngilizce kelimesinin Türkçe karşılığı "${card.meaningTr}" anlamındadır. Örnek cümle: "${card.exampleEn}"`;
  const description = buildFactMetaDescription(rawBase, {
    deepDiveDetail:
      'IPA fonetik okunuşu, İngilizce tanımı, Türkçe çevirisi ve 4 şıklı kelime testi ile Word Lab üzerinde hemen pratik yapın.',
    lang: 'tr',
  });

  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`;
  const ogImageUrl = `${TURKISH_SITE_ORIGIN}/api/og/learn/tr-en/${encodeURIComponent(entry.slug)}`;

  return {
    title,
    description,
    keywords: [
      card.word,
      `${card.word} ne demek`,
      card.meaningTr,
      cefr,
      'Word Lab',
      'İngilizce kelime',
    ],
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: canonicalUrl,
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
          alt: `${card.word} — Scrolly Word Lab`,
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

export default async function KelimeDetailPage({ params }: KelimePageProps) {
  const { slug } = await params;
  const resolved = await resolveTurkishWordBySlug(slug);
  if (!resolved) {
    notFound();
  }
  if (!resolved.isCanonical) {
    permanentRedirect(getTurkishWordHref(resolved.entry.card));
  }

  const { entry, quiz, related } = resolved;
  const card = entry.card;
  const cefr = (card.cefrLevel || 'B2').toUpperCase();
  const phonetic = formatPhoneticForDisplay(card.phonetic);
  const canonicalUrl = `${TURKISH_SITE_ORIGIN}/kelime/${encodeURIComponent(entry.slug)}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'DefinedTerm',
        '@id': `${canonicalUrl}#term`,
        name: card.word,
        description: `${card.meaningTr} — ${card.definitionEn}`,
        termCode: cefr,
        inLanguage: 'en',
        url: canonicalUrl,
        inDefinedTermSet: {
          '@type': 'DefinedTermSet',
          name: 'Scrolly Word Lab B1–C2',
          url: `${TURKISH_SITE_ORIGIN}/kategori/kelime-laboratuvari`,
        },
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
            name: 'Kelime Laboratuvarı',
            item: `${TURKISH_SITE_ORIGIN}/kategori/kelime-laboratuvari`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: card.word,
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
              href="/?category=vocabulary"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-3.5 py-1.5 text-xs font-bold text-cik-text shadow-e1 hover:bg-cik-butter sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Word Lab Akışına Dön</span>
            </Link>

            <Link
              href="/kategori/kelime-laboratuvari"
              className="inline-flex min-h-[40px] items-center rounded-pill bg-cik-pink px-3.5 py-1.5 text-xs font-extrabold text-cik-cta"
            >
              Word Lab {cefr}
            </Link>
          </div>
        </header>

        <MainLandmark className="mx-auto max-w-[46rem] space-y-6 px-4 pt-6">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-cik-text-2"
          >
            <Link href="/" className="inline-flex items-center gap-1 text-cik-text hover:text-cik-cta hover:underline">
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ana Sayfa</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <Link
              href="/kategori/kelime-laboratuvari"
              className="text-cik-text hover:text-cik-cta hover:underline"
            >
              Kelime Laboratuvarı
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-bold text-cik-text">{card.word}</span>
          </nav>

          <article className="space-y-6">
            {/* Hero Word Definition Card (100% SSR readable without JS) */}
            <section className="rounded-sticker border border-cik-line bg-cik-surface p-5 shadow-e1 sm:p-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-pill bg-cik-cta px-3 py-1 text-xs font-black uppercase text-cik-on-cta">
                  CEFR {cefr}
                </span>
                <span className="rounded-pill bg-cik-pink px-3 py-1 text-xs font-extrabold text-cik-cta">
                  {card.partOfSpeech}
                </span>
                {phonetic ? (
                  <span
                    data-testid="kelime-phonetic"
                    className="rounded-pill bg-cik-surface-2 px-3 py-1 font-mono text-xs font-semibold text-cik-text"
                  >
                    {phonetic}
                  </span>
                ) : null}
              </div>

              <h1 className="cik-title-1 mt-4 text-cik-text">{card.word}</h1>

              <div className="mt-4 rounded-2xl border border-cik-line bg-cik-pink p-4">
                <p className="cik-caption-2 font-black uppercase tracking-wider text-cik-cta">
                  Türkçe Anlamı
                </p>
                <p className="mt-1 font-display text-lg font-extrabold text-cik-text sm:text-xl">
                  {card.meaningTr}
                </p>
                {card.definitionEn ? (
                  <p className="mt-1.5 text-sm text-cik-text-2">
                    <strong className="text-cik-text">İngilizce Tanım:</strong> {card.definitionEn}
                  </p>
                ) : null}
              </div>

              <div className="mt-4 space-y-2 rounded-2xl border border-cik-line bg-cik-surface-2 p-4">
                <p className="cik-caption-2 flex items-center gap-1.5 font-black uppercase tracking-wider text-cik-text-2">
                  <BookOpen className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                  <span>Örnek Cümleler</span>
                </p>
                <p className="text-sm font-bold text-cik-text sm:text-base">
                  &ldquo;{card.exampleEn}&rdquo;
                </p>
                <p className="text-sm text-cik-text-2">{card.exampleTr}</p>
                {card.synonyms && card.synonyms.length > 0 ? (
                  <p className="pt-1 text-xs font-semibold text-cik-text-2">
                    <strong className="text-cik-text">Eş Anlamlılar:</strong>{' '}
                    {card.synonyms.join(', ')}
                  </p>
                ) : null}
              </div>
            </section>

            {/* Pronunciation + 4-Option Mini Quiz */}
            <KelimeQuizInteractive
              word={card.word}
              exampleEn={card.exampleEn}
              options={quiz.options}
              correctIndex={quiz.correctIndex}
            />

            <AdSlot variant="result-banner" lang="tr" />

            {/* 5 Related Word Internal Links */}
            {related.length > 0 ? (
              <section aria-labelledby="ilgili-kelimeler-heading" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id="ilgili-kelimeler-heading"
                    className="font-display text-lg font-extrabold text-cik-text"
                  >
                    İlgili Kelimeler ({related.slice(0, 5).length})
                  </h2>
                  <Link
                    href="/kategori/kelime-laboratuvari"
                    className="text-xs font-extrabold text-cik-cta hover:underline"
                  >
                    Tüm Kelimeler →
                  </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {related.slice(0, 5).map((rel) => (
                    <Link
                      key={rel.slug}
                      href={getTurkishWordHref(rel.card)}
                      className="flex flex-col justify-between rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-cik-cta/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                          <span className="rounded-pill bg-cik-pink px-2.5 py-0.5 text-cik-cta">
                            {rel.card.cefrLevel || 'B2'}
                          </span>
                          <span className="font-mono text-cik-text-3">
                            {formatPhoneticForDisplay(rel.card.phonetic)}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-base font-extrabold text-cik-text">
                          {rel.card.word}
                        </h3>
                        <p className="mt-1 text-xs font-semibold text-cik-text-2">
                          {rel.card.meaningTr}
                        </p>
                      </div>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-cta">
                        <span>Kelimeyi İncele</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </MainLandmark>

        <SiteTrustFooter lang="tr" />
        <DeferredAdSense />
      </div>
    </>
  );
}
