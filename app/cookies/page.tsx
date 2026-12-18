import type { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, Database, Settings2, ShieldCheck } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import type { Language } from '@/i18n/translations';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

interface PageProps {
  searchParams: Promise<{ lang?: string; from?: string }>;
}

const TR_CANONICAL_URL = 'https://scrolly.live/cerez-politikasi';
const EN_CANONICAL_URL = 'https://scrolly.live/cookies?lang=en';

const COOKIE_COPY = {
  tr: {
    metaTitle: 'Çerez Politikası ve Reklam Tercihleri | Scrolly',
    metaDescription:
      'Scrolly çerez politikası: zorunlu depolama, Google Consent Mode v2, Google AdSense (DoubleClick) ve analitik çerezlerini nasıl yönetebileceğinizi öğrenin.',
    locale: 'tr_TR',
    homeName: 'Ana Sayfa',
    pageName: 'Çerez Politikası — Scrolly',
    badge: 'KVKK / GDPR Uyumlu Çerez Bildirimi',
    title: 'Çerez Politikası ve Tercih Yönetimi',
    updatedLabel: 'Son güncelleme: Aralık 2026 • Veri Sorumlusu: contact@scrolly.live',
    breadcrumbLabel: 'Çerez Politikası',
    introLead: 'Bu Çerez Politikası, ',
    introTail:
      ' platformunun hangi birinci taraf çerezleri, tarayıcı depolama anahtarlarını ve üçüncü taraf reklam/analitik teknolojilerini kullandığını ve tercihlerinizi nasıl yönetebileceğinizi açıklar.',
    sec1Heading: '1. Kullanılan Çerezler ve Depolama Anahtarları',
    sec2Heading: '2. Google Consent Mode v2',
    sec2Body:
      'Scrolly, ziyaretiniz başladığında ad_storage, analytics_storage, ad_user_data ve ad_personalization sinyallerini varsayılan olarak denied (reddedildi) durumunda başlatır. Yalnızca açık onay verdiğinizde bu tercih granted olarak güncellenir.',
    sec3Heading: '3. Google AdSense ve Üçüncü Taraf Reklam Çerezleri',
    sec3Body:
      'Ücretsiz bilimsel mikro öğrenme erişimini sürdürmek amacıyla Google AdSense (Yayıncı Kimliği: ca-pub-1368005726792126) kullanılır. Onay vermeniz hâlinde Google ve iş ortakları DoubleClick / DART reklam çerezleriyle kişiselleştirilmiş reklamlar gösterebilir. Onay vermediğinizde reklam betikleri yüklenmez.',
    sec4Heading: '4. Analitik Araçları ve Tercih Yönetimi',
    sec4Body:
      'Toplulaştırılmış ölçüm için Google Tag Manager (GTM-TQ6VVKM7) ve yalnızca onaydan sonra yüklenen Microsoft Clarity (zh55547w0a) kullanılır. Seçiminizi Profil > Ayarlar > Çerez Tercihleri bölümünden veya tarayıcı ayarlarınızdan dilediğiniz zaman değiştirebilirsiniz.',
    adSettingsLabel: 'Google Reklam Ayarları ↗',
    aboutAdsLabel: 'aboutads.info Tercihleri ↗',
    googleAdsPolicyLabel: 'Google Reklam Teknolojileri Politikası ↗',
    contactLead: 'Çerez veya gizlilik talepleriniz için: ',
    items: [
      {
        name: 'scrolly_ui_lang / scrolly_lang',
        purpose: 'Zorunlu (İşlevsel) — Seçtiğiniz arayüz dilini hatırlar.',
      },
      {
        name: 'scrolly_session',
        purpose: 'Zorunlu (Güvenlik) — Yalnızca e-posta OTP ile giriş yaptığınızda oturumunuzu korur.',
      },
      {
        name: 'merak_user_state_v1 / scrolly_device_id',
        purpose: 'Yerel Depolama (localStorage) — Okunan kartlar, XP, günlük seri, tema ve kayıtlı kelimeleri cihazınızda saklar.',
      },
      {
        name: 'scrolly_consent_v2',
        purpose: 'Onay Tercihi — Çerez ve reklam onayı seçiminizi (granted / denied) tutar.',
      },
      {
        name: 'merak_user_summary / scrolly_attr',
        purpose: 'Birinci Taraf İşlevsel Çerez — Anonim özet ve kişisel veri içermeyen ilk ziyaret UTM bilgisi (30 gün).',
      },
    ],
    links: {
      privacy: { href: '/gizlilik-politikasi', label: 'Gizlilik Politikası' },
      terms: { href: '/kullanim-kosullari', label: 'Kullanım Koşulları' },
      about: { href: '/hakkimizda', label: 'Hakkımızda' },
      contact: { href: '/iletisim', label: 'İletişim' },
    },
  },
  en: {
    metaTitle: 'Cookie Policy & Advertising Preferences | Scrolly',
    metaDescription:
      'Learn how Scrolly uses essential cookies, localStorage, Google Consent Mode v2, Google AdSense cookies, and analytics — and how to control your choices.',
    locale: 'en_US',
    homeName: 'Home',
    pageName: 'Cookie Policy — Scrolly',
    badge: 'GDPR / KVKK Cookie Notice',
    title: 'Cookie Policy & Consent Controls',
    updatedLabel: 'Last updated: December 2026 • Data Controller: contact@scrolly.live',
    breadcrumbLabel: 'Cookie Policy',
    introLead: 'This Cookie Policy explains which first-party cookies, browser storage keys, and third-party advertising or analytics technologies ',
    introTail:
      ' uses, along with how you can manage or withdraw your consent at any time.',
    sec1Heading: '1. Cookies & Local Storage Keys Used by Scrolly',
    sec2Heading: '2. Google Consent Mode v2',
    sec2Body:
      'Scrolly initializes ad_storage, analytics_storage, ad_user_data, and ad_personalization to denied by default. These signals are updated to granted only after you explicitly accept cookies via the notice or Settings.',
    sec3Heading: '3. Google AdSense & Third-Party Advertising Cookies',
    sec3Body:
      'Scrolly uses Google AdSense (Publisher ID: ca-pub-1368005726792126) to keep educational micro-learning free. Only when you grant consent may Google and its partners use cookies (including DoubleClick / DART cookies) to serve personalized ads based on prior visits. If you decline, ad scripts and personalized ad cookies are not loaded.',
    sec4Heading: '4. Analytics & How to Manage Cookies',
    sec4Body:
      'We use Google Tag Manager (GTM-TQ6VVKM7) for aggregate measurement and Microsoft Clarity (zh55547w0a), which only loads after explicit cookie consent. You can update or withdraw your choice anytime under Profile > Settings > Cookie choices or through your browser privacy controls.',
    adSettingsLabel: 'Google Ad Settings ↗',
    aboutAdsLabel: 'aboutads.info Choices ↗',
    googleAdsPolicyLabel: 'Google Advertising Technologies Policy ↗',
    contactLead: 'For cookie or privacy inquiries: ',
    items: [
      {
        name: 'scrolly_ui_lang / scrolly_lang',
        purpose: 'Essential (Functional) — Remembers your chosen interface language.',
      },
      {
        name: 'scrolly_session',
        purpose: 'Essential (Security) — Maintains your session only when you opt in to email OTP sign-in.',
      },
      {
        name: 'merak_user_state_v1 / scrolly_device_id',
        purpose: 'Local Storage (localStorage) — Keeps read cards, XP, streaks, theme, and saved words on your device.',
      },
      {
        name: 'scrolly_consent_v2',
        purpose: 'Consent Preference — Stores your cookie and ad consent choice (granted / denied).',
      },
      {
        name: 'merak_user_summary / scrolly_attr',
        purpose: 'First-Party Functional Cookie — Anonymous summary and non-PII first-touch UTM attribution (30 days).',
      },
    ],
    links: {
      privacy: { href: '/privacy?lang=en', label: 'Privacy Policy' },
      terms: { href: '/terms?lang=en', label: 'Terms of Use' },
      about: { href: '/about?lang=en', label: 'About Scrolly' },
      contact: { href: '/contact?lang=en', label: 'Contact' },
    },
  },
} as const;

const CANONICAL_URLS: Record<Language, string> = {
  tr: TR_CANONICAL_URL,
  en: EN_CANONICAL_URL,
};

function resolveLang(langParam?: string): Language {
  return langParam === 'en' ? 'en' : 'tr';
}

function withProfileParam(href: string, returnToProfile: boolean): string {
  if (!returnToProfile) return href;
  return href.includes('?') ? `${href}&from=profile` : `${href}?from=profile`;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const copy = COOKIE_COPY[lang];
  const canonicalUrl = CANONICAL_URLS[lang];
  const title = fitDocumentTitle(copy.metaTitle);
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description: copy.metaDescription,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: TR_CANONICAL_URL,
        en: EN_CANONICAL_URL,
        'x-default': TR_CANONICAL_URL,
      },
    },
    openGraph: {
      title,
      description: copy.metaDescription,
      url: canonicalUrl,
      siteName: 'Scrolly',
      locale: copy.locale,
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
  const copy = COOKIE_COPY[lang];
  const canonicalUrl = CANONICAL_URLS[lang];
  const returnToProfile = query.from === 'profile';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#page`,
        name: copy.pageName,
        url: canonicalUrl,
        inLanguage: lang,
        description: copy.metaDescription,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: copy.homeName, item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: copy.breadcrumbLabel, item: canonicalUrl },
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
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        {copy.introLead}
        <strong>Scrolly (https://scrolly.live)</strong>
        {copy.introTail}
      </p>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Database className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.sec1Heading}</span>
        </h2>
        <div className="space-y-2.5">
          {copy.items.map((item) => (
            <div
              key={item.name}
              className="rounded-2xl border border-cik-line bg-cik-surface-2 p-3.5"
            >
              <p className="font-mono text-xs font-bold text-cik-text">{item.name}</p>
              <p className="mt-1 text-xs leading-relaxed text-cik-text-2 sm:text-sm">
                {item.purpose}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.sec2Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.sec2Body}</p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cookie className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.sec3Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.sec3Body}</p>
        <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold">
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            {copy.adSettingsLabel}
          </a>
          <a
            href="https://optout.aboutads.info/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            {copy.aboutAdsLabel}
          </a>
          <a
            href="https://policies.google.com/technologies/ads"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            {copy.googleAdsPolicyLabel}
          </a>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Settings2 className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>{copy.sec4Heading}</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">{copy.sec4Body}</p>
        <p className="text-sm leading-relaxed text-cik-text-2">
          {copy.contactLead}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-4">
        <Link
          href={withProfileParam(copy.links.privacy.href, returnToProfile)}
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-cta hover:bg-cik-pink"
        >
          {copy.links.privacy.label}
        </Link>
        <Link
          href={withProfileParam(copy.links.terms.href, returnToProfile)}
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          {copy.links.terms.label}
        </Link>
        <Link
          href={withProfileParam(copy.links.about.href, returnToProfile)}
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          {copy.links.about.label}
        </Link>
        <Link
          href={withProfileParam(copy.links.contact.href, returnToProfile)}
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          {copy.links.contact.label}
        </Link>
      </div>
    </TrustPageShell>
  );
}
