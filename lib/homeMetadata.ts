import type { Metadata } from 'next';
import { CANONICAL_ORIGIN, getIndexableFactLanguages, getOgLocaleForLang } from '@/lib/factMultilingual';
import type { EnabledLanguageCode } from '@/lib/languages';
import { getAllFacts } from '@/utils/factsServerData';
import { fitDocumentTitle } from '@/utils/factSeo';
import { categoryIdToRouteSlug, categoryRouteSlugToId } from '@/utils/factsData';
import { findTurkishCategoryHub } from '@/utils/turkishSeo';

export const BRAND_OG_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'Scrolly',
} as const;

export const HOME_COPY: Record<
  EnabledLanguageCode,
  { title: string; description: string }
> = {
  tr: {
    title: 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
    description:
      'Uzay, doğa, insan vücudu, tarih, bilim ve B1–C2 İngilizce kelime kartlarını kaydır; Hızlı Tahmin, 5 soruluk Quiz ve Scrolla 1v1 düellosunda yarış!',
  },
  en: {
    title: 'Scrolly — Scroll, Learn, Wonder | Micro-Learning & Quiz',
    description:
      'Explore verified space, nature, body, history, science, and B1–C2 Word Lab cards. Play Quick Guess sliders, 5-card quizzes, and Scrolla 1v1 duels.',
  },
  es: {
    title: 'Scrolly — Desliza, Aprende, Sorpréndete | Microaprendizaje y Quiz',
    description:
      'Explora datos verificados de ciencia, espacio, naturaleza, historia y cuerpo humano. Juega a Estimación Rápida, cuestionarios y duelos Scrolla 1v1.',
  },
  de: {
    title: 'Scrolly — Scrollen, Lernen, Staunen | Mikro-Lernen & Quiz',
    description:
      'Entdecke geprüfte Fakten aus Wissenschaft, Weltraum, Natur, Geschichte und Mensch. Spiele Schnell-Schätzen, 5-Karten-Quizze und Scrolla 1v1-Duelle.',
  },
  fr: {
    title: 'Scrolly — Scrollez, Apprenez, Étonnez-vous | Micro-apprentissage & Quiz',
    description:
      'Découvrez des faits vérifiés sur la science, l’espace, la nature, l’histoire et le corps humain. Jouez aux estimations, quiz et duels Scrolla 1v1.',
  },
  it: {
    title: 'Scrolly — Scorri, Impara, Stupisciti | Micro-apprendimento e Quiz',
    description:
      'Esplora fatti verificati su scienza, spazio, natura, storia e corpo umano. Gioca a Stima Rapida, quiz di memoria e duelli Scrolla 1v1.',
  },
  pt: {
    title: 'Scrolly — Deslize, Aprenda, Surpreenda-se | Microaprendizagem e Quiz',
    description:
      'Explore fatos verificados sobre ciência, espaço, natureza, história e corpo humano. Jogue Palpite Rápido, quizzes e duelos Scrolla 1v1.',
  },
  ja: {
    title: 'Scrolly — スクロールして学ぶ、驚く | マイクロ学習＆クイズ',
    description:
      '宇宙・自然・人体・歴史・科学の検証済み雑学カードをスワイプして学び、クイック予想や5問クイズ、Scrolla 1対1対戦に挑戦しよう。',
  },
  ko: {
    title: 'Scrolly — 스크롤하며 배우고 놀라다 | 마이크로 러닝 & 퀴즈',
    description:
      '우주, 자연, 인체, 역사, 과학 분야의 검증된 지식 카드를 넘기며 배우고 빠른 추측, 5문제 퀴즈, Scrolla 1대1 대결에 도전하세요.',
  },
  ar: {
    title: 'Scrolly — تصفّح وتعلّم واندهش | التعلّم المصغّر والاختبارات',
    description:
      'استكشف حقائق علمية موثّقة في الفضاء والطبيعة وجسم الإنسان والتاريخ والعلوم، واختبر حدسك في التخمين السريع والاختبارات ومبارزات Scrolla.',
  },
  ru: {
    title: 'Scrolly — Листай, узнавай, удивляйся | Микрообучение и викторины',
    description:
      'Изучайте проверенные факты о космосе, природе, теле человека, истории и науке. Играйте в быстрые оценки, викторины и дуэли Scrolla 1 на 1.',
  },
  zh: {
    title: 'Scrolly — 滑动学习，发现惊奇 | 微学习与趣味测验',
    description:
      '滑动探索太空、自然、人体、历史与科学领域的权威验证知识卡片，参与快速竞猜、5题记忆测验和 Scrolla 1v1 知识对决。',
  },
};

export function buildHomeCanonicalUrl(lang: EnabledLanguageCode): string {
  return lang === 'tr' ? CANONICAL_ORIGIN : `${CANONICAL_ORIGIN}/${lang}`;
}

export function buildHomeHreflangMap(
  activeLangs?: EnabledLanguageCode[]
): Record<string, string> {
  const langs = activeLangs ?? getIndexableFactLanguages(getAllFacts());
  const map: Record<string, string> = {
    tr: CANONICAL_ORIGIN,
    en: `${CANONICAL_ORIGIN}/en`,
  };
  for (const code of langs) {
    map[code] = buildHomeCanonicalUrl(code);
  }
  map['x-default'] = CANONICAL_ORIGIN;
  return map;
}

export function buildHomeMetadata(
  lang: EnabledLanguageCode,
  activeLangs?: EnabledLanguageCode[]
): Metadata {
  const copy = HOME_COPY[lang] ?? HOME_COPY.en;
  const title = fitDocumentTitle(copy.title);
  const canonical = buildHomeCanonicalUrl(lang);
  const image = { ...BRAND_OG_IMAGE, alt: title };
  const languages = buildHomeHreflangMap(activeLangs);
  return {
    title,
    description: copy.description,
    alternates: {
      canonical,
      languages,
    },
    openGraph: {
      title,
      description: copy.description,
      url: canonical,
      siteName: 'Scrolly',
      locale: getOgLocaleForLang(lang),
      type: 'website',
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: copy.description,
      images: [image.url],
    },
  };
}

function firstQueryValue(
  raw: string | string[] | undefined
): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * Generates home metadata with clean canonical & noindex handling for duplicate
 * SPA query parameters (`/?tab=...`, `/?category=...`, `/?q=...`).
 */
export function buildFeedRouteMetadata(
  lang: EnabledLanguageCode,
  searchParams?: Record<string, string | string[] | undefined>,
  activeLangs?: EnabledLanguageCode[]
): Metadata {
  const base = buildHomeMetadata(lang, activeLangs);
  if (!searchParams) {
    return { ...base, robots: { index: true, follow: true } };
  }

  const hasAnyParam = Object.values(searchParams).some(
    (value) => firstQueryValue(value).length > 0
  );
  if (!hasAnyParam) {
    return { ...base, robots: { index: true, follow: true } };
  }

  const categoryParam = firstQueryValue(searchParams.category);
  let canonical = buildHomeCanonicalUrl(lang);

  if (categoryParam && categoryParam.toLowerCase() !== 'all') {
    if (lang === 'tr') {
      const trHub = findTurkishCategoryHub(categoryParam);
      if (trHub) {
        canonical = `${CANONICAL_ORIGIN}/kategori/${encodeURIComponent(trHub.hub.slug)}`;
      }
    } else {
      const catId = categoryRouteSlugToId(categoryParam);
      if (catId) {
        canonical = `${CANONICAL_ORIGIN}/${lang}/category/${encodeURIComponent(
          categoryIdToRouteSlug(catId)
        )}`;
      }
    }
  }

  return {
    ...base,
    robots: { index: false, follow: true },
    alternates: {
      ...base.alternates,
      canonical,
    },
  };
}
