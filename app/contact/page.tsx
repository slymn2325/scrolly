import type { Metadata } from 'next';
import Link from 'next/link';
import { Globe2, MessageSquareWarning } from 'lucide-react';
import ContactInteractiveSection from '@/components/ContactInteractiveSection';
import TrustPageShell from '@/components/TrustPageShell';
import type { Language } from '@/i18n/translations';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ lang?: string; from?: string }>;
}

function resolveLang(langParam?: string): Language {
  return langParam === 'en' ? 'en' : 'tr';
}

function buildLegalHref(
  target: 'about' | 'privacy' | 'cookies',
  lang: Language,
  returnToProfile: boolean
): string {
  const pathMap = {
    about: lang === 'en' ? '/about' : '/hakkimizda',
    privacy: lang === 'en' ? '/privacy' : '/gizlilik-politikasi',
    cookies: lang === 'en' ? '/cookies' : '/cerez-politikasi',
  } as const;
  const params = new URLSearchParams();
  if (lang === 'en') params.set('lang', 'en');
  if (returnToProfile) params.set('from', 'profile');
  const queryString = params.toString();
  return queryString ? `${pathMap[target]}?${queryString}` : pathMap[target];
}

const TR_CONTACT_URL = 'https://scrolly.live/iletisim';
const EN_CONTACT_URL = 'https://scrolly.live/contact?lang=en';

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const canonicalUrl = lang === 'en' ? EN_CONTACT_URL : TR_CONTACT_URL;
  const title = fitDocumentTitle(
    lang === 'en'
      ? 'Contact Scrolly & Report Source Corrections | scrolly.live'
      : 'İletişim ve Bilimsel Kaynak Düzeltme Bildirimi | Scrolly'
  );
  const description =
    lang === 'en'
      ? 'Contact the Scrolly editorial verification desk at contact@scrolly.live for primary scientific source corrections, copyright notices, or privacy help.'
      : 'Bilimsel kaynak düzeltmeleri, çeviri geri bildirimleri, telif bildirimleri veya gizlilik talepleri için Scrolly editöryal doğrulama masasına ulaşın.';
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: TR_CONTACT_URL,
        en: EN_CONTACT_URL,
        'x-default': TR_CONTACT_URL,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Scrolly',
      locale: lang === 'en' ? 'en_US' : 'tr_TR',
      type: 'website',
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

export default async function ContactPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const isEn = lang === 'en';
  const canonicalUrl = isEn ? EN_CONTACT_URL : TR_CONTACT_URL;
  const returnToProfile = query.from === 'profile';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ContactPage',
        '@id': `${canonicalUrl}#page`,
        name: isEn ? 'Contact Scrolly' : 'Scrolly İletişim',
        url: canonicalUrl,
        inLanguage: lang,
        mainEntity: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: 'https://scrolly.live',
          email: 'contact@scrolly.live',
          contactPoint: {
            '@type': 'ContactPoint',
            email: 'contact@scrolly.live',
            contactType: 'customer support',
            availableLanguage: ['English', 'Turkish'],
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: isEn ? 'Home' : 'Ana Sayfa',
            item: isEn ? 'https://scrolly.live/en' : 'https://scrolly.live',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: isEn ? 'Contact' : 'İletişim',
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/contact"
      lang={lang}
      returnToProfile={returnToProfile}
      badge={isEn ? 'Editorial & Support Desk' : 'Editöryal Destek ve İletişim'}
      title={
        isEn
          ? 'Contact Scrolly & Report Fact Corrections'
          : 'İletişim ve Kaynak Düzeltme Bildirimi'
      }
      updatedLabel="Scrolly • https://scrolly.live • contact@scrolly.live"
      breadcrumbLabel={isEn ? 'Contact' : 'İletişim'}
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        {isEn
          ? 'We welcome reader feedback, scientific citation updates, translation suggestions, copyright notices, and privacy inquiries. Every source correction message is reviewed against primary literature.'
          : 'Okuyucu geri bildirimlerini, bilimsel kaynak güncellemelerini, çeviri önerilerini, telif bildirimlerini ve gizlilik sorularınızı memnuniyetle karşılıyoruz. Gönderilen her kaynak düzeltmesi birincil literatürle karşılaştırılarak incelenir.'}
      </p>

      <ContactInteractiveSection lang={lang} />

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <MessageSquareWarning className="h-5 w-5 text-cik-cta" />
          <span>
            {isEn ? 'Privacy & Data Inquiries' : 'Gizlilik ve Yerel Veri Talepleri'}
          </span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          {isEn
            ? 'By default Scrolly stores anonymous reading progress locally in your browser, which you can clear anytime via "Reset Memory" inside your Explorer Diploma screen. If you linked an email via passwordless OTP, you can request account data removal at contact@scrolly.live. Full details are available on our Privacy Policy page.'
            : 'Scrolly varsayılan olarak anonim okuma geçmişinizi yalnızca tarayıcınızda saklar; bunu Kaşif Diploması ekranındaki "Hafızayı Sıfırla" seçeneğiyle anında silebilirsiniz. Şifresiz OTP ile bağladığınız hesapların silinmesi için contact@scrolly.live üzerinden talep iletebilirsiniz.'}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Globe2 className="h-5 w-5 text-cik-cta" />
          <span>
            {isEn ? 'Open Source & Technical Information' : 'Açık Kaynak ve Teknik Bilgiler'}
          </span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          {isEn
            ? 'For technical bug reports, Progressive Web App (PWA) compatibility issues, or broken diagram rendering on specific mobile devices, write to contact@scrolly.live with your browser version and device model.'
            : 'Teknik hata bildirimleri, PWA çevrimdışı mod sorunları veya mobil tarayıcı uyumsuzlukları için cihaz modeli ve tarayıcı bilgisiyle birlikte contact@scrolly.live adresine yazabilirsiniz.'}
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href={buildLegalHref('about', lang, returnToProfile)}
            className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
          >
            {isEn ? 'Editorial Standards →' : 'Editöryal Standartlar →'}
          </Link>
          <Link
            href={buildLegalHref('privacy', lang, returnToProfile)}
            className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
          >
            {isEn ? 'Privacy & Cookie Policy →' : 'Gizlilik ve Çerez Politikası →'}
          </Link>
          <Link
            href={buildLegalHref('cookies', lang, returnToProfile)}
            className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
          >
            {isEn ? 'Cookie Policy →' : 'Çerez Politikası →'}
          </Link>
        </div>
      </section>
    </TrustPageShell>
  );
}
