import type { Metadata } from 'next';
import Link from 'next/link';
import { Globe2, Mail, MessageSquareWarning, ShieldCheck } from 'lucide-react';
import ContactInteractiveSection from '@/components/ContactInteractiveSection';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const CANONICAL_URL = 'https://scrolly.live/iletisim';
const PAGE_TITLE = fitDocumentTitle('İletişim ve Editöryal Kaynak Düzeltme Masası | Scrolly');
const PAGE_DESCRIPTION =
  'Bilimsel kaynak düzeltmeleri, telif bildirimleri, gizlilik talepleri ve iş birliği mesajlarınız için Scrolly editöryal ekibine doğrudan ulaşın.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: CANONICAL_URL,
    languages: {
      tr: CANONICAL_URL,
      en: 'https://scrolly.live/contact?lang=en',
      'x-default': CANONICAL_URL,
    },
  },
  openGraph: {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: CANONICAL_URL,
    siteName: 'Scrolly',
    locale: 'tr_TR',
    type: 'website',
    images: [{ ...BRAND_OG_IMAGE, alt: PAGE_TITLE }],
  },
  twitter: {
    card: 'summary_large_image',
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    images: [BRAND_OG_IMAGE.url],
  },
};

export default function IletisimPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ContactPage',
        '@id': `${CANONICAL_URL}#page`,
        name: 'Scrolly İletişim',
        url: CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
        mainEntity: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: 'https://scrolly.live',
          email: 'contact@scrolly.live',
          contactPoint: {
            '@type': 'ContactPoint',
            email: 'contact@scrolly.live',
            contactType: 'customer support',
            availableLanguage: ['Turkish', 'English'],
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'İletişim', item: CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/iletisim"
      lang="tr"
      badge="Editöryal Destek ve İletişim"
      title="İletişim ve Bilimsel Kaynak Düzeltme Masası"
      updatedLabel="Scrolly • scrolly.live • Resmi E-posta: contact@scrolly.live"
      breadcrumbLabel="İletişim"
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        Okuyucu önerilerini, birincil bilimsel kaynak güncellemelerini, Türkçe/İngilizce çeviri
        düzeltmelerini, reklam iş birliklerini ve telif veya gizlilik bildirimlerini doğrudan editör
        masamızda değerlendiriyoruz.
      </p>

      <section className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="cik-caption-2 font-black uppercase tracking-wider text-cik-cta">
              Resmi İletişim E-postası
            </p>
            <p className="font-display text-base font-bold text-cik-text">
              <a href="mailto:contact@scrolly.live" className="underline underline-offset-2">
                contact@scrolly.live
              </a>
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-3 py-1.5 text-xs font-bold text-cik-text-2">
            <Mail className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
            <span>Ortalama yanıt: 24–48 saat</span>
          </span>
        </div>
      </section>

      <ContactInteractiveSection lang="tr" />

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <MessageSquareWarning className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Gizlilik, OTP Hesap ve Veri Talepleri</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Misafir olarak saklanan yerel verilerinizi Profil ekranındaki “Hafızayı Sıfırla” düğmesiyle
          silebilirsiniz. E-posta OTP ile bağlanmış hesabınızın verilerine erişim veya silme talebi
          için{' '}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>{' '}
          üzerinden iletişime geçebilir, detaylar için{' '}
          <Link href="/gizlilik-politikasi" className="font-bold text-cik-cta underline">
            Gizlilik Politikamızı
          </Link>{' '}
          inceleyebilirsiniz.
        </p>
      </section>

      <section className="space-y-2 border-t border-cik-line pt-4">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Diğer Kurumsal Sayfalar</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/hakkimizda"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:border-cik-cta"
          >
            <Globe2 className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
            <span>Hakkımızda</span>
          </Link>
          <Link
            href="/kullanim-kosullari"
            className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:border-cik-cta"
          >
            Kullanım Koşulları
          </Link>
          <Link
            href="/cerez-politikasi"
            className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:border-cik-cta"
          >
            Çerez Politikası
          </Link>
        </div>
      </section>
    </TrustPageShell>
  );
}
