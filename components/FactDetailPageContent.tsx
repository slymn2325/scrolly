import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SingleFactView from '@/components/SingleFactView';
import { getSampleArticleBody } from '@/data/sampleArticleBodies';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import { getAllFactsServer, getFactBySlugServer } from '@/lib/db';
import {
  buildCategoryPathForLang,
  buildDirectAnswerSummary,
  buildFactCanonicalUrlForLang,
  buildFactPathForLang,
  buildThinGuardedFactHreflang,
  getBcp47ForLang,
  getOgLocaleForLang,
  getUiStringsSyncServer,
  hasFactTranslatedContent,
  resolveFactLocalizedContent,
} from '@/lib/factMultilingual';
import type { EnabledLanguageCode } from '@/lib/languages';
import { safeJsonLdStringify } from '@/lib/originPolicy';
import type { FactCard } from '@/types/fact';
import { buildFactDocumentTitle, buildFactMetaDescription } from '@/utils/factSeo';
import {
  categoryIdToRouteSlug,
  getFactPrimarySlug,
  getRelatedFactsFromPool,
  isRetiredDuplicateFact,
} from '@/utils/factsData';
import { buildFactDetailArticle } from '@/utils/topicMotif';
import { getTurkishFactSlug } from '@/utils/turkishSeo';

async function resolveFactFromServer(slug: string): Promise<{
  fact: FactCard | null;
  allFacts: FactCard[];
}> {
  const allFacts = await getAllFactsServer();
  const matched =
    allFacts.find(
      (item) =>
        item.slug === slug ||
        getFactPrimarySlug(item) === slug ||
        item.en.slug === slug ||
        item.tr.slug === slug ||
        item.id === slug
    ) ?? (await getFactBySlugServer(slug));

  return {
    fact: matched ?? null,
    allFacts,
  };
}

export async function buildFactMetadata(
  slug: string,
  lang: EnabledLanguageCode
): Promise<Metadata> {
  const { fact } = await resolveFactFromServer(slug);
  if (!fact || isRetiredDuplicateFact(fact)) {
    return {
      title: lang === 'tr' ? 'Kart Bulunamadı | Scrolly' : 'Fact Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const isBase = lang === 'tr' || lang === 'en';
  const hasRealTranslation = hasFactTranslatedContent(fact, lang);
  if (isBase && !hasRealTranslation) {
    return {
      title: lang === 'tr' ? 'Kart Bulunamadı | Scrolly' : 'Fact Not Found | Scrolly',
      robots: { index: false, follow: false },
    };
  }

  const primarySlug = getFactPrimarySlug(fact);
  const kartSlug = getTurkishFactSlug(fact);
  const { content, effectiveLang } = resolveFactLocalizedContent(fact, lang, primarySlug);
  const seoLang: Language = effectiveLang === 'tr' ? 'tr' : 'en';
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label[effectiveLang] ?? catMeta.label.en;
  const resolvedSourceName =
    content.sourceName || fact.sourceName || content.sourceHint || 'Scrolly Research Archive';

  const canonicalUrl = hasRealTranslation
    ? buildFactCanonicalUrlForLang(primarySlug, lang, kartSlug)
    : buildFactCanonicalUrlForLang(primarySlug, 'en', kartSlug);
  const ogImageUrl = `https://scrolly.live/api/og/fact/${encodeURIComponent(primarySlug)}${lang === 'tr' ? '' : `?lang=${lang}`}`;
  const title = content.title;
  const documentTitle = buildFactDocumentTitle(title, {
    categoryLabel: catLabel,
    lang: seoLang,
  });
  const description = buildFactMetaDescription(content.factText, {
    deepDiveDetail: content.deepDiveDetail,
    sourceName: resolvedSourceName,
    lang: seoLang,
  });
  const languages = buildThinGuardedFactHreflang(fact, primarySlug, kartSlug);

  return {
    title: documentTitle,
    description,
    ...(!hasRealTranslation ? { robots: { index: false, follow: true } } : {}),
    keywords: [catLabel, content.tag, 'Scrolly', 'Scrolla'].filter(
      (item): item is string => Boolean(item)
    ),
    alternates: {
      canonical: canonicalUrl,
      ...(languages ? { languages } : {}),
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      type: 'article',
      locale: getOgLocaleForLang(effectiveLang),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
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

interface FactDetailPageContentProps {
  slug: string;
  lang: EnabledLanguageCode;
}

export default async function FactDetailPageContent({
  slug,
  lang,
}: FactDetailPageContentProps) {
  const { fact, allFacts } = await resolveFactFromServer(slug);
  const isBase = lang === 'tr' || lang === 'en';
  const hasRealTranslation = fact ? hasFactTranslatedContent(fact, lang) : false;

  if (!fact || isRetiredDuplicateFact(fact) || (isBase && !hasRealTranslation)) {
    notFound();
  }

  const primarySlug = getFactPrimarySlug(fact);
  const { content, isTranslated, effectiveLang } = resolveFactLocalizedContent(
    fact,
    lang,
    primarySlug
  );
  const baseLang: Language = effectiveLang === 'tr' ? 'tr' : 'en';
  const categoryRouteSlug = categoryIdToRouteSlug(fact.category);
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label[effectiveLang] ?? catMeta.label.en;
  const resolvedSourceName =
    content.sourceName || fact.sourceName || content.sourceHint || 'Scrolly Research Archive';
  const resolvedSourceUrl = content.sourceUrl || fact.sourceUrl;

  const relatedFacts = getRelatedFactsFromPool(fact, allFacts, 8, true);

  const kartSlug = getTurkishFactSlug(fact);
  const canonicalUrl = buildFactCanonicalUrlForLang(primarySlug, effectiveLang, kartSlug);
  const categoryPath = buildCategoryPathForLang(categoryRouteSlug, effectiveLang);
  const categoryUrl = `https://scrolly.live${categoryPath}`;
  const ogImageUrl = `https://scrolly.live/api/og/fact/${encodeURIComponent(primarySlug)}${lang === 'tr' ? '' : `?lang=${lang}`}`;
  const publishedIso = fact.createdAt || '2026-01-01T00:00:00.000Z';
  const sampleArticleBody = getSampleArticleBody(
    [fact.id, fact.slug, content.slug, fact.tr.slug, fact.en.slug],
    baseLang
  );
  const enrichedArticle = buildFactDetailArticle(
    {
      factText: content.factText,
      deepDiveDetail: content.deepDiveDetail,
      articleBody: sampleArticleBody,
      tag: content.tag,
      sourceHint: content.sourceHint,
      quiz: content.quiz,
    },
    baseLang
  );
  const directAnswerSummary = buildDirectAnswerSummary(content, effectiveLang);
  const lead = directAnswerSummary || content.factText.trim();
  const articleCopy = enrichedArticle.article.trim();
  const articleBody =
    articleCopy && articleCopy.toLowerCase() !== lead.toLowerCase()
      ? `${lead}\n\n${articleCopy}`
      : lead || articleCopy;

  const correctQuizAnswer =
    content.quiz.options[content.quiz.correctIndex] ?? content.quiz.options[0];
  const quizAnswerFull = content.quiz.explanation
    ? `${correctQuizAnswer}. ${content.quiz.explanation}`
    : `${correctQuizAnswer}. ${content.deepDiveDetail}`;

  const faqEntries: Array<Record<string, unknown>> = [
    {
      '@type': 'Question',
      name: content.quiz.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: quizAnswerFull,
      },
    },
  ];

  const gc = content.guessChallenge;
  if (gc) {
    let guessValText = '';
    if (gc.type === 'slider' && typeof gc.correctValue === 'number') {
      guessValText = gc.unit ? `${gc.correctValue} ${gc.unit}` : String(gc.correctValue);
    } else if (
      gc.type === 'binary' &&
      gc.options &&
      typeof gc.correctOptionIndex === 'number'
    ) {
      guessValText = gc.options[gc.correctOptionIndex] ?? '';
    }
    if (guessValText && gc.prompt !== content.quiz.question) {
      faqEntries.push({
        '@type': 'Question',
        name: gc.prompt,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `${guessValText}. ${content.factText}`,
        },
      });
    }
  }

  const inLanguageCode = getBcp47ForLang(effectiveLang);
  const homeUrl =
    effectiveLang === 'tr'
      ? 'https://scrolly.live'
      : effectiveLang === 'en'
        ? 'https://scrolly.live/en'
        : `https://scrolly.live/?lang=${effectiveLang}`;
  const uiStrings = getUiStringsSyncServer(lang);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['Article', 'LearningResource'],
        '@id': `${canonicalUrl}#article`,
        headline: content.title,
        description: directAnswerSummary || content.factText,
        articleBody,
        inLanguage: inLanguageCode,
        educationalLevel: 'Beginner to Intermediate',
        learningResourceType: 'Micro-learning Fact Card',
        datePublished: publishedIso,
        dateModified: publishedIso,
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
          url: 'https://scrolly.live',
        },
        publisher: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: 'https://scrolly.live',
          logo: {
            '@type': 'ImageObject',
            url: 'https://scrolly.live/icon.svg?v=20261117b',
          },
        },
        citation: resolvedSourceUrl ? [resolvedSourceUrl] : [resolvedSourceName],
        isBasedOn: {
          '@type': 'CreativeWork',
          name: resolvedSourceName,
          ...(resolvedSourceUrl ? { url: resolvedSourceUrl } : {}),
        },
      },
      {
        '@type': 'FAQPage',
        '@id': `${canonicalUrl}#faq`,
        mainEntity: faqEntries,
      },
      {
        '@type': 'Quiz',
        '@id': `${canonicalUrl}#quiz`,
        name: content.title,
        description: content.quiz.question,
        inLanguage: inLanguageCode,
        educationalLevel: 'Beginner to Intermediate',
        about: {
          '@type': 'Thing',
          name: catLabel,
        },
        hasPart: [
          {
            '@type': 'Question',
            eduQuestionType: 'Multiple choice',
            text: content.quiz.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: quizAnswerFull,
            },
            suggestedAnswer: content.quiz.options.map((option) => ({
              '@type': 'Answer',
              text: option,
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
            name: effectiveLang === 'tr' ? 'Ana Sayfa' : 'Home',
            item: homeUrl,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: catLabel,
            item: categoryUrl,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: content.title,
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
      <SingleFactView
        fact={fact}
        relatedFacts={relatedFacts}
        initialLang={lang}
        uiStrings={uiStrings}
        translatedOverride={isTranslated && !isBase ? content : undefined}
        isUntranslatedFallback={!isTranslated}
        directAnswerSummary={directAnswerSummary}
        hasExplicitLang
        catalogCount={allFacts.length}
        articleBody={sampleArticleBody}
      />
    </>
  );
}

export { buildFactPathForLang };
