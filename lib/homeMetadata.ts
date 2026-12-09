import type { Metadata } from 'next';
import {
  buildCategoryCanonicalUrlForLang,
  buildHomeCanonicalUrlForLang,
  buildThinGuardedHomeHreflang,
  getOgLocaleForLang,
  hasCategoryTranslatedContent,
  hasHomeTranslatedContent,
} from '@/lib/factMultilingual';
import type { EnabledLanguageCode } from '@/lib/languages';
import type { FactCard } from '@/types/fact';
import { fitDocumentTitle } from '@/utils/factSeo';
import { categoryIdToRouteSlug, categoryRouteSlugToId } from '@/utils/factsData';
import { findTurkishCategoryHub } from '@/utils/turkishSeo';

export const BRAND_OG_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'Scrolly',
} as const;

export interface HomeLocaleCopy {
  title: string;
  description: string;
  overview: string;
}

const HOME_COPY: Record<EnabledLanguageCode, HomeLocaleCopy> = {
  tr: {
    title: 'Scrolly — Kaydır, Öğren, Şaşır | Mikro Öğrenme & Quiz',
    description:
      'Uzay, doğa, insan vücudu, tarih, bilim ve B1–C2 İngilizce kelime kartlarını kaydır; Hızlı Tahmin, 5 soruluk Quiz ve Scrolla 1v1 düellosunda yarış!',
    overview:
      'Scrolly (https://scrolly.live); uzay, doğa, insan vücudu, tarih, bilim, garip rekorlar, istatistik ve B1–C2 İngilizce kelime (Word Lab) alanlarında birincil bilimsel kaynaklarla doğrulanmış dikey bilgi kartlarını kaydırarak keşfettiğiniz, Hızlı Tahmin kaydırıcıları ve 5 soruluk Hafıza Quizleri çözdüğünüz, canlı XP sıralamasında yarıştığınız ve Scrolla 1v1 düello odaları kurduğunuz ücretsiz mikro-öğrenme platformudur.',
  },
  en: {
    title: 'Scrolly — Scroll, Learn, Wonder | Micro-Learning & Quiz',
    description:
      'Explore verified space, nature, body, history, science, and B1–C2 Word Lab cards. Play Quick Guess sliders, 5-card quizzes, and Scrolla 1v1 duels.',
    overview:
      'Scrolly (https://scrolly.live) is a free reels-style micro-learning platform where you scroll through primary-source verified science, space, nature, human body, history, weird records, statistics, and B1–C2 Word Lab vocabulary cards, test your intuition with Quick Guess sliders, play 5-card memory quizzes, climb the live XP leaderboard, and challenge friends in Scrolla 1v1 live trivia duels.',
  },
  es: {
    title: 'Scrolly — Desliza, Aprende, Asómbrate | Microaprendizaje',
    description:
      'Explora tarjetas verificadas de espacio, naturaleza, cuerpo humano, historia, ciencia y vocabulario. Juega Adivinanza Rápida, quizzes y duelos 1v1.',
    overview:
      'Scrolly (https://scrolly.live) es una plataforma gratuita de microaprendizaje estilo reels donde descubres datos verificados de ciencia, espacio, naturaleza, cuerpo humano, historia, récords y vocabulario, juegas desafíos de estimación, quizzes de memoria y duelos Scrolla 1v1.',
  },
  de: {
    title: 'Scrolly — Wischen, Lernen, Staunen | Mikrolernen & Quiz',
    description:
      'Entdecke geprüfte Faktenkarten zu Weltraum, Natur, Körper, Geschichte, Wissenschaft und Vokabeln. Spiele Schnellschätzung, Quizzes und 1v1-Duelle.',
    overview:
      'Scrolly (https://scrolly.live) ist eine kostenlose Mikrolern-Plattform im Reels-Format mit geprüften Wissens- und Vokabelkarten aus Wissenschaft, Weltraum, Natur, Mensch, Geschichte und Statistik sowie Schnellschätzungen, Quizzes und Scrolla 1v1-Duellen.',
  },
  fr: {
    title: 'Scrolly — Faites défiler, Apprenez | Micro-apprentissage',
    description:
      'Découvrez des cartes vérifiées sur l’espace, la nature, le corps humain, l’histoire, la science et le vocabulaire. Jouez aux quiz et duels 1v1.',
    overview:
      'Scrolly (https://scrolly.live) est une plateforme gratuite de micro-apprentissage en format reels proposant des faits vérifiés en science, espace, nature, corps humain, histoire et vocabulaire, avec quiz rapides et duels Scrolla 1v1.',
  },
  it: {
    title: 'Scrolly — Scorri, Impara, Stupisciti | Micro-learning',
    description:
      'Esplora schede verificate su spazio, natura, corpo umano, storia, scienza e vocabolario. Gioca a Stima Rapida, quiz da 5 carte e duelli 1v1.',
    overview:
      'Scrolly (https://scrolly.live) è una piattaforma gratuita di micro-learning in stile reels con fatti verificati su scienza, spazio, natura, corpo umano, storia e vocabolario, quiz di memoria e duelli Scrolla 1v1.',
  },
  pt: {
    title: 'Scrolly — Deslize, Aprenda, Encante-se | Microaprendizado',
    description:
      'Explore cartões verificados de espaço, natureza, corpo humano, história, ciência e vocabulário. Jogue Palpite Rápido, quizzes e duelos 1v1.',
    overview:
      'Scrolly (https://scrolly.live) é uma plataforma gratuita de microaprendizado no estilo reels com fatos verificados de ciência, espaço, natureza, corpo humano, história e vocabulário, além de quizzes e duelos Scrolla 1v1.',
  },
  ja: {
    title: 'Scrolly — スクロールで学ぶ雑学・科学・クイズ',
    description:
      '宇宙・自然・人体・歴史・科学の検証済み知識カードと語彙カードをスワイプ。クイック予想、5問クイズ、1v1対戦を楽しもう。',
    overview:
      'Scrolly (https://scrolly.live) は、宇宙・自然・人体・歴史・科学・統計・語彙の検証済みマイクロ学習カードを縦スワイプで楽しみながら、クイック予想や記憶クイズ、Scrolla 1v1対戦に挑戦できる無料学習プラットフォームです。',
  },
  ko: {
    title: 'Scrolly — 스크롤하며 배우는 과학·상식·퀴즈',
    description:
      '우주, 자연, 인체, 역사, 과학의 검증된 지식 카드와 어휘 카드를 스와이프하고 퀵 추측, 5문제 퀴즈, Scrolla 1v1 대결에 도전하세요.',
    overview:
      'Scrolly (https://scrolly.live)는 과학, 우주, 자연, 인체, 역사, 통계 및 어휘의 검증된 지식 카드를 릴스 형식으로 탐색하고 퀵 추측, 기억력 퀴즈, Scrolla 1v1 대결을 즐길 수 있는 무료 마이크로러닝 플랫폼입니다.',
  },
  ar: {
    title: 'Scrolly — تصفّح، تعلّم، واندهش | تعلّم مصغّر واختبارات',
    description:
      'استكشف بطاقات معرفية موثّقة في الفضاء والطبيعة وجسم الإنسان والتاريخ والعلوم والمفردات، والعب التخمين السريع والاختبارات ومبارزات 1v1.',
    overview:
      'Scrolly (https://scrolly.live) منصة مجانية للتعلّم المصغّر بأسلوب الريلز تقدّم حقائق علمية موثّقة في الفضاء والطبيعة وجسم الإنسان والتاريخ والعلوم والمفردات مع تحديات التخمين السريع والاختبارات ومبارزات Scrolla 1v1.',
  },
  ru: {
    title: 'Scrolly — Листай, Узнавай, Удивляйся | Микрообучение',
    description:
      'Изучайте проверенные карточки о космосе, природе, теле человека, истории, науке и словаре. Играйте в Быструю оценку, квизы и дуэли 1v1.',
    overview:
      'Scrolly (https://scrolly.live) — бесплатная платформа микрообучения в формате карточек с проверенными фактами о науке, космосе, природе, человеке, истории и словарном запасе, а также квизами и дуэлями Scrolla 1v1.',
  },
  zh: {
    title: 'Scrolly — 滑动学习与探索 | 科学知识卡片与问答',
    description:
      '滑动浏览太空、自然、人体、历史、科学与词汇的权威知识卡片，体验快速估算、5题记忆测验与 Scrolla 1v1 对战。',
    overview:
      'Scrolly (https://scrolly.live) 是一个免费的短视频式微学习平台，汇集太空、自然、人体、历史、科学、统计与词汇的权威验证知识卡片，支持快速估算、记忆测验与 Scrolla 1v1 对战。',
  },
};

export function getHomeCopy(lang: EnabledLanguageCode): HomeLocaleCopy {
  return HOME_COPY[lang] ?? HOME_COPY.en;
}

export function buildHomeMetadata(
  lang: EnabledLanguageCode,
  facts: FactCard[] = []
): Metadata {
  const copy = getHomeCopy(lang);
  const title = fitDocumentTitle(copy.title);
  const hasTranslated = hasHomeTranslatedContent(facts, lang);
  const canonical = hasTranslated
    ? buildHomeCanonicalUrlForLang(lang)
    : buildHomeCanonicalUrlForLang('en');
  const languages = buildThinGuardedHomeHreflang(facts);
  const image = { ...BRAND_OG_IMAGE, alt: title };
  return {
    title,
    description: copy.description,
    ...(!hasTranslated ? { robots: { index: false, follow: true } } : {}),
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
 * SPA query parameters (`/?tab=...`, `/?category=...`, `/?q=...`) and thin-content
 * protection for localized homepages lacking server-side translated facts.
 */
export function buildFeedRouteMetadata(
  lang: EnabledLanguageCode,
  searchParams?: Record<string, string | string[] | undefined>,
  facts: FactCard[] = []
): Metadata {
  const base = buildHomeMetadata(lang, facts);
  const hasTranslated = hasHomeTranslatedContent(facts, lang);
  if (!searchParams) {
    return { ...base, robots: { index: hasTranslated, follow: true } };
  }

  const hasAnyParam = Object.values(searchParams).some(
    (value) => firstQueryValue(value).length > 0
  );
  if (!hasAnyParam) {
    return { ...base, robots: { index: hasTranslated, follow: true } };
  }

  const categoryParam = firstQueryValue(searchParams.category);
  let canonical = hasTranslated
    ? buildHomeCanonicalUrlForLang(lang)
    : buildHomeCanonicalUrlForLang('en');

  if (categoryParam && categoryParam.toLowerCase() !== 'all') {
    if (lang === 'tr') {
      const trHub = findTurkishCategoryHub(categoryParam);
      if (trHub) {
        canonical = `https://scrolly.live/kategori/${encodeURIComponent(trHub.hub.slug)}`;
      }
    } else {
      const catId = categoryRouteSlugToId(categoryParam);
      if (catId) {
        const categoryFacts = facts.filter((fact) => fact.category === catId);
        const categoryLang: EnabledLanguageCode =
          lang === 'en' || hasCategoryTranslatedContent(categoryFacts, lang) ? lang : 'en';
        canonical = buildCategoryCanonicalUrlForLang(
          categoryIdToRouteSlug(catId),
          categoryLang
        );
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
