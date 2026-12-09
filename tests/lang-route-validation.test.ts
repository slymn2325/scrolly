import { beforeEach, describe, expect, test, vi } from 'vitest';

const { notFoundMock, permanentRedirectMock, resolveFactByKartSlugMock } = vi.hoisted(() => ({
  notFoundMock: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  permanentRedirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  resolveFactByKartSlugMock: vi.fn(async (slug: string) =>
    slug === 'blue-whale-heartbeat'
      ? { entry: { kartSlug: 'blue-whale-heartbeat' } }
      : null,
  ),
}));

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
  permanentRedirect: permanentRedirectMock,
}));

vi.mock('@/lib/turkishSeoServer', () => ({
  resolveFactByKartSlug: resolveFactByKartSlugMock,
}));

vi.mock('@/components/FactDetailPageContent', () => ({
  default: vi.fn((props: unknown) => ({ component: 'FactDetailPageContent', props })),
  buildFactMetadata: vi.fn(async (slug: string, lang: string) => ({
    title: `${slug} (${lang})`,
  })),
}));

vi.mock('@/components/MultilingualCategoryArchiveView', () => ({
  default: vi.fn((props: unknown) => ({ component: 'MultilingualCategoryArchiveView', props })),
  buildMultilingualCategoryMetadata: vi.fn(
    async (category: string, lang: string, page: number) => ({
      title: `${category} (${lang}) p${page}`,
    }),
  ),
}));

import MultilingualCategoryPage, {
  dynamic as categoryDynamic,
  generateMetadata as generateCategoryMetadata,
} from '@/app/[lang]/category/[category]/page';
import MultilingualFactPage, {
  dynamic as factDynamic,
  generateMetadata as generateFactMetadata,
} from '@/app/[lang]/fact/[slug]/page';
import {
  buildFactPathForLang,
  buildThinGuardedFactHreflang,
} from '@/lib/factMultilingual';
import { isEnabledLanguage, normalizeEnabledLanguage } from '@/lib/languages';
import type { FactCard } from '@/types/fact';

beforeEach(() => {
  notFoundMock.mockClear();
  permanentRedirectMock.mockClear();
  resolveFactByKartSlugMock.mockClear();
});

describe('[lang] route validation and dynamic rendering guards', () => {
  test('[lang] dynamic routes export force-dynamic so invalid locales return 404', () => {
    expect(factDynamic).toBe('force-dynamic');
    expect(categoryDynamic).toBe('force-dynamic');
  });

  test('[lang]/fact/[slug] returns 404 and noindex metadata for invalid locales', async () => {
    await expect(
      MultilingualFactPage({
        params: Promise.resolve({ lang: 'zz', slug: 'blue-whale-heartbeat' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);

    const meta = await generateFactMetadata({
      params: Promise.resolve({ lang: 'zz', slug: 'blue-whale-heartbeat' }),
    });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  test('[lang]/fact/[slug] permanently redirects tr and en to canonical routes', async () => {
    await expect(
      MultilingualFactPage({
        params: Promise.resolve({ lang: 'tr', slug: 'blue-whale-heartbeat' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/kart/blue-whale-heartbeat');

    await expect(
      MultilingualFactPage({
        params: Promise.resolve({ lang: 'tr', slug: 'unknown-fact-slug' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      MultilingualFactPage({
        params: Promise.resolve({ lang: 'en', slug: 'blue-whale-heartbeat' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/en/fact/blue-whale-heartbeat');
  });

  test('[lang]/fact/[slug] renders for enabled non-tr/en locales', async () => {
    const element = await MultilingualFactPage({
      params: Promise.resolve({ lang: 'ES', slug: 'blue-whale-heartbeat' }),
    });
    expect(element).toBeTruthy();
    expect(notFoundMock).not.toHaveBeenCalled();
    expect(permanentRedirectMock).not.toHaveBeenCalled();
  });

  test('[lang]/category/[category] rejects invalid locale, category, and page number', async () => {
    await expect(
      MultilingualCategoryPage({
        params: Promise.resolve({ lang: 'zz', category: 'space' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    const badLangMeta = await generateCategoryMetadata({
      params: Promise.resolve({ lang: 'zz', category: 'space' }),
      searchParams: Promise.resolve({}),
    });
    expect(badLangMeta.robots).toEqual({ index: false, follow: false });

    await expect(
      MultilingualCategoryPage({
        params: Promise.resolve({ lang: 'es', category: 'not-a-category' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      MultilingualCategoryPage({
        params: Promise.resolve({ lang: 'es', category: 'space' }),
        searchParams: Promise.resolve({ page: '0' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  test('[lang]/category/[category] redirects tr/en and accepts valid enabled locales', async () => {
    await expect(
      MultilingualCategoryPage({
        params: Promise.resolve({ lang: 'tr', category: 'space' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/kategori/uzay');

    await expect(
      MultilingualCategoryPage({
        params: Promise.resolve({ lang: 'en', category: 'space' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/en/category/space');

    const element = await MultilingualCategoryPage({
      params: Promise.resolve({ lang: 'de', category: 'space' }),
      searchParams: Promise.resolve({ page: '1' }),
    });
    expect(element).toBeTruthy();
  });
});

describe('language helpers and thin-guarded hreflang', () => {
  test('validates enabled languages and normalizes locale variants', () => {
    expect(isEnabledLanguage('tr')).toBe(true);
    expect(isEnabledLanguage('en')).toBe(true);
    expect(isEnabledLanguage('es')).toBe(true);
    expect(isEnabledLanguage('zz')).toBe(false);
    expect(normalizeEnabledLanguage('de-DE')).toBe('de');
    expect(normalizeEnabledLanguage('xx-XX')).toBeNull();
  });

  test('buildFactPathForLang and buildThinGuardedFactHreflang emit canonical URLs only for translated locales', () => {
    expect(buildFactPathForLang('sample-fact', 'tr')).toBe('/kart/sample-fact');
    expect(buildFactPathForLang('sample-fact', 'en')).toBe('/en/fact/sample-fact');
    expect(buildFactPathForLang('sample-fact', 'es')).toBe('/es/fact/sample-fact');

    const fact: FactCard = {
      id: 'f-1',
      slug: 'sample-fact',
      category: 'space',
      accentColor: '#7C3AED',
      iconName: 'Orbit',
      sourceName: 'NASA',
      sourceUrl: 'https://example.com',
      tr: {
        slug: 'sample-fact',
        title: 'TR Title',
        factText: 'TR Summary',
        deepDiveDetail: 'TR Detail',
        sourceHint: 'NASA',
        tag: 'Uzay',
        quiz: { question: 'Q?', options: ['A', 'B', 'C'], correctIndex: 0 },
      },
      en: {
        slug: 'sample-fact',
        title: 'EN Title',
        factText: 'EN Summary',
        deepDiveDetail: 'EN Detail',
        sourceHint: 'NASA',
        tag: 'Space',
        quiz: { question: 'Q?', options: ['A', 'B', 'C'], correctIndex: 0 },
      },
      translations: {
        es: { title: 'ES Title', factText: 'ES Summary' },
        de: { title: '', factText: '' },
      },
    };

    const hreflang = buildThinGuardedFactHreflang(fact, 'sample-fact');
    expect(hreflang).toEqual({
      tr: 'https://scrolly.live/kart/tr-title',
      en: 'https://scrolly.live/en/fact/sample-fact',
      es: 'https://scrolly.live/es/fact/sample-fact',
      'x-default': 'https://scrolly.live/kart/tr-title',
    });
  });
});
