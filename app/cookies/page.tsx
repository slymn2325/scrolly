import type { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, Database, Settings, ShieldCheck } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import type { Language } from '@/i18n/translations';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

interface PageProps {
  searchParams: Promise<{ lang?: string; from?: string }>;
}

interface CookieItem {
  name: string;
  category: string;
  duration: string;
  purpose: string;
}

interface CookiePageCopy {
  canonicalUrl: string;
  metaTitle: string;
  metaDescription: string;
  ogLocale: string;
  schemaName: string;
  homeLabel: string;
  breadcrumbLabel: string;
  badge: string;
  title: string;
  updatedLabel: string;
  intro: string;
  section1Heading: string;
  section1Body: string;
  section2Heading: string;
  section2Footer: string;
  section3Heading: string;
  section3Body: string;
  section4Heading: string;
  section4Prefix: string;
  adSettingsLabel: string;
  section4Or: string;
  aboutAdsUrl: string;
  aboutAdsLabel: string;
  section4Suffix: string;
  privacyCta: string;
  termsCta: string;
  contactCta: string;
  items: CookieItem[];
}

const COOKIE_PAGE_COPY: Record<Language, CookiePageCopy> = {
  tr: {
    canonicalUrl: 'https://scrolly.live/cookies',
    metaTitle: 'Çerez Politikası — Zorunlu, Analitik ve AdSense Çerezleri | Scrolly',
    metaDescription:
      'Scrolly (scrolly.live) zorunlu birinci taraf çerezleri, tarayıcı localStorage depolaması, Google Tag Manager ve Google AdSense çerez politikasını inceleyin.',
    ogLocale: 'tr_TR',
    schemaName: 'Çerez Politikası — Scrolly',
    homeLabel: 'Ana Sayfa',
    breadcrumbLabel: 'Çerez Politikası',
    badge: 'KVKK / GDPR Uyumlu Çerez Bildirimi',
    title: 'Çerez Politikası',
    updatedLabel: 'Son güncelleme: Aralık 2026 • scrolly.live • contact@scrolly.live',
    intro:
      'Scrolly (https://scrolly.live) olarak tarayıcınızda hangi çerezlerin ve yerel depolama anahtarlarının kullanıldığını, bunların hangi amaçla saklandığını ve tercihlerinizi nasıl yönetebileceğinizi şeffaf biçimde açıklıyoruz.',
    section1Heading: '1. Çerez Nedir ve Neden Kullanılır?',
    section1Body:
      'Çerezler, bir web sitesini ziyaret ettiğinizde tarayıcınız tarafından cihazınızda saklanan küçük metin dosyalarıdır. Scrolly’de çerezler; dil ve tema tercihlerinizi korumak, isteğe bağlı şifresiz e-posta OTP oturumunuzu güvenli tutmak, site performansını ölçmek ve ücretsiz bilimsel içerik erişimini sürdürmek amacıyla Google AdSense reklamlarını sunmak için kullanılır.',
    section2Heading: '2. Kullandığımız Çerez ve Depolama Kategorileri',
    section2Footer:
      'Çerezlere ek olarak okunan kartlar, günlük seri, XP puanı, favoriler ve çevrimdışı PWA önbelleği tarayıcınızdaki localStorage (merak_user_state_v1, scrolly_device_id, scrolly_offline_events) içinde tutulur.',
    section3Heading: '3. Google AdSense ve Üçüncü Taraf Reklam Çerezleri',
    section3Body:
      'Scrolly, Google AdSense (Yayıncı Kimliği: ca-pub-1368005726792126) ile çalışır. Google ve iş ortakları, bu siteye veya internetteki diğer sitelere yaptığınız önceki ziyaretlere dayalı reklamlar sunmak için DoubleClick / DART çerezlerini kullanabilir.',
    section4Heading: '4. Çerez Tercihlerini Yönetme ve Devre Dışı Bırakma',
    section4Prefix:
      'Tarayıcı ayarlarınızdan çerezleri dilediğiniz zaman silebilir veya engelleyebilirsiniz. Kişiselleştirilmiş reklamları kapatmak için ',
    adSettingsLabel: 'Google Reklam Ayarları',
    section4Or: ' veya ',
    aboutAdsUrl: 'https://optout.aboutads.info/',
    aboutAdsLabel: 'aboutads.info',
    section4Suffix: ' sayfalarını kullanabilirsiniz. Talepleriniz için ',
    privacyCta: 'Gizlilik Politikasını İncele →',
    termsCta: 'Kullanım Koşullarını İncele →',
    contactCta: 'İletişime Geç →',
    items: [
      {
        name: 'scrolly_ui_lang / scrolly_lang',
        category: 'Zorunlu İşlevsel',
        duration: '1 yıl',
        purpose: 'Seçtiğiniz arayüz dilini (TR/EN ve diğer aktif diller) hatırlamak.',
      },
      {
        name: 'merak_user_summary',
        category: 'İşlevsel Özet',
        duration: '1 yıl',
        purpose: 'Misafir ilerleme özetinin ve arayüz tercihlerinin korunması.',
      },
      {
        name: 'scrolly_attr',
        category: 'Birinci Taraf İlişkilendirme',
        duration: '30 gün',
        purpose: 'Kişisel veri içermeyen UTM kampanya etiketleri, açılış yolu ve yönlendiren alan adı.',
      },
      {
        name: 'scrolly_session (isteğe bağlı)',
        category: 'Güvenlik / Oturum',
        duration: 'Oturum süresi',
        purpose: 'Yalnızca e-posta OTP ile giriş yaptığınızda cihazlar arası güvenli eşitleme sağlar.',
      },
      {
        name: 'Google AdSense / DoubleClick (DART)',
        category: 'Üçüncü Taraf Reklam',
        duration: 'Google politikalarına tabi',
        purpose: 'Yayıncı kimliği ca-pub-1368005726792126 ile ücretsiz içeriği destekleyen reklam sunumu.',
      },
      {
        name: 'Google Tag Manager / Analytics (GTM-TQ6VVKM7)',
        category: 'Toplulaştırılmış Analitik',
        duration: 'Sağlayıcı politikalarına tabi',
        purpose: 'Sayfa hızı, hata oranı ve anonim etkileşim ölçümleri.',
      },
    ],
  },
  en: {
    canonicalUrl: 'https://scrolly.live/cookies?lang=en',
    metaTitle: 'Cookie Policy — Essential, Analytics & AdSense Cookies | Scrolly',
    metaDescription:
      'Learn how Scrolly (scrolly.live) uses essential first-party cookies, browser localStorage, Google Tag Manager analytics, and Google AdSense cookies.',
    ogLocale: 'en_US',
    schemaName: 'Cookie Policy — Scrolly',
    homeLabel: 'Home',
    breadcrumbLabel: 'Cookie Policy',
    badge: 'Cookie & Storage Transparency',
    title: 'Cookie Policy',
    updatedLabel: 'Effective: December 2026 • scrolly.live • contact@scrolly.live',
    intro:
      'This Cookie Policy explains how Scrolly (https://scrolly.live) uses cookies, browser localStorage, analytics tags, and Google AdSense advertising cookies, and how you can manage or disable them at any time.',
    section1Heading: '1. What Cookies Are & Why We Use Them',
    section1Body:
      'Cookies are small text files stored by your browser when you visit a website. On Scrolly, cookies keep your language and theme settings intact, secure optional passwordless email OTP sessions, measure aggregate site performance, and enable Google AdSense ads that keep micro-learning free.',
    section2Heading: '2. Cookie & Storage Categories',
    section2Footer:
      'In addition to cookies, reading history, streaks, XP, favorites, and offline PWA data are stored locally in browser localStorage (merak_user_state_v1, scrolly_device_id, scrolly_offline_events). Crawler files (/ads.txt, /robots.txt, /sitemap.xml) bypass Service Worker caching.',
    section3Heading: '3. Google AdSense & Third-Party Advertising Cookies',
    section3Body:
      'Scrolly participates in Google AdSense (Publisher ID: ca-pub-1368005726792126). Google and third-party vendors may use cookies (including the DoubleClick DART cookie) to serve personalized or non-personalized ads based on your prior visits to scrolly.live or other websites.',
    section4Heading: '4. Managing Cookies & Opting Out',
    section4Prefix:
      'You can clear or block cookies through your browser privacy settings at any time. To opt out of personalized advertising, visit ',
    adSettingsLabel: 'Google Ad Settings',
    section4Or: ' or ',
    aboutAdsUrl: 'https://www.aboutads.info/choices/',
    aboutAdsLabel: 'aboutads.info/choices',
    section4Suffix: '. To clear local guest data, use “Reset Memory” in your Profile screen, or email ',
    privacyCta: 'Read Privacy Policy →',
    termsCta: 'Read Terms of Use →',
    contactCta: 'Contact Scrolly →',
    items: [
      {
        name: 'scrolly_ui_lang / scrolly_lang',
        category: 'Strictly Necessary',
        duration: '1 year',
        purpose: 'Remembers your selected display language (TR, EN, and enabled locales).',
      },
      {
        name: 'merak_user_summary',
        category: 'Functional',
        duration: '1 year',
        purpose: 'Preserves anonymous guest progress summaries and reading preferences.',
      },
      {
        name: 'scrolly_attr',
        category: 'First-Party Attribution',
        duration: '30 days',
        purpose: 'Stores non-PII UTM campaign tags, landing path, and query-stripped referrer host.',
      },
      {
        name: 'scrolly_session (optional)',
        category: 'Security / Auth',
        duration: 'Session',
        purpose: 'Used only when you opt into passwordless email OTP sync across devices.',
      },
      {
        name: 'Google AdSense / DoubleClick (DART)',
        category: 'Third-Party Advertising',
        duration: 'Per Google policy',
        purpose: 'Supports free access to Scrolly under Publisher ID ca-pub-1368005726792126.',
      },
      {
        name: 'Google Tag Manager / Analytics (GTM-TQ6VVKM7)',
        category: 'Aggregate Analytics',
        duration: 'Per provider policy',
        purpose: 'Measures aggregate page performance, reliability, and interaction quality.',
      },
    ],
  },
};

function resolveLang(langParam?: string): Language {
  if (langParam === 'en') return 'en';
  return 'tr';
}

function buildLegalHref(
  pathname: '/privacy' | '/terms' | '/contact',
  lang: Language,
  returnToProfile: boolean
): string {
  const params = new URLSearchParams();
  if (lang === 'en') params.set('lang', 'en');
  if (returnToProfile) params.set('from', 'profile');
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const copy = COOKIE_PAGE_COPY[lang];
  const title = fitDocumentTitle(copy.metaTitle);
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description: copy.metaDescription,
    alternates: {
      canonical: copy.canonicalUrl,
      languages: {
        tr: 'https://scrolly.live/cerez-politikasi',
        en: 'https://scrolly.live/cookies?lang=en',
        'x-default': 'https://scrolly.live/cerez-politikasi',
      },
    },
    openGraph: {
      title,
      description: copy.metaDescription,
      url: copy.canonicalUrl,
      siteName: 'Scrolly',
      locale: copy.ogLocale,
      type: 'website',
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: copy.metaDescription,
      images: [image.url],
    },
  };
}

export default async function CookiesPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const copy = COOKIE_PAGE_COPY[lang];
  const returnToProfile = query.from === 'profile';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://scrolly.live/cookies#page',
        name: copy.schemaName,
        url: copy.canonicalUrl,
        inLanguage: ['tr', 'en'],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: copy.homeLabel,
            item: 'https://scrolly.live',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: copy.breadcrumbLabel,
            item: copy.canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/cookies"
      lang={lang}
      returnToProfile={returnToProfile}
      badge={copy.badge}
      title={copy.title}
      updatedLabel={copy.updatedLabel}
      breadcrumbLabel={copy.breadcrumbLabel}
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">{copy.intro}</p>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cookie className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.section1Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.section1Body}</p>
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Database className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.section2Heading}</span>
        </h2>
        <div className="space-y-2.5">
          {copy.items.map((item) => (
            <div
              key={item.name}
              className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-sm font-bold text-cik-text">{item.name}</span>
                <span className="cik-caption-2 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-0.5 text-cik-text-2">
                  {item.category} · {item.duration}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-cik-text-2 sm:text-sm">
                {item.purpose}
              </p>
            </div>
          ))}
        </div>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.section2Footer}</p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.section3Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.section3Body}</p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Settings className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.section4Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          {copy.section4Prefix}
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-cik-cta underline"
          >
            {copy.adSettingsLabel}
          </a>
          {copy.section4Or}
          <a
            href={copy.aboutAdsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-cik-cta underline"
          >
            {copy.aboutAdsLabel}
          </a>
          {copy.section4Suffix}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>
          .
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-5">
        <Link
          href={buildLegalHref('/privacy', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {copy.privacyCta}
        </Link>
        <Link
          href={buildLegalHref('/terms', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {copy.termsCta}
        </Link>
        <Link
          href={buildLegalHref('/contact', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {copy.contactCta}
        </Link>
      </div>
    </TrustPageShell>
  );
}
