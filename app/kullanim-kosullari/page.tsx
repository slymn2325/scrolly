import type { Metadata } from 'next';
import Link from 'next/link';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const CANONICAL_URL = 'https://scrolly.live/kullanim-kosullari';
const PAGE_TITLE = fitDocumentTitle('Kullanım Koşulları ve Eğitim İçerik İlkeleri | Scrolly');
const PAGE_DESCRIPTION =
  'Scrolly kullanım şartlarını, eğitim amaçlı içerik sorumluluk sınırlarını, Hikâye Stüdyosu telif kurallarını ve AdSense reklam politikasını okuyun.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: CANONICAL_URL,
    languages: {
      tr: CANONICAL_URL,
      en: 'https://scrolly.live/terms?lang=en',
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

const SECTIONS = [
  {
    heading: '1. Koşulların Kabulü',
    body: 'Scrolly (https://scrolly.live) ana akışını, kategori ve bilgi kartı sayfalarını, Word Lab kelimelerini, Quiz/Scrolla 1v1 modlarını ve Hikâye Stüdyosunu kullanarak bu Kullanım Koşullarını ve Gizlilik Politikamızı kabul etmiş sayılırsınız.',
  },
  {
    heading: '2. Eğitim ve Bilgilendirme Amaçlı İçerik Sınırı',
    body: 'Platformdaki tüm mikro bilgi kartları, bilimsel açıklamalar, tahmin soruları ve istatistikler yalnızca genel kültür ve eğitim amaçlı hazırlanır. İnsan Vücudu, Bilim veya Psikoloji kategorilerindeki hiçbir içerik tıbbi tanı, tedavi, hukuki danışmanlık ya da yatırım tavsiyesi yerine geçmez.',
  },
  {
    heading: '3. Kullanıcı Üretimi İçerikler (Hikâye Stüdyosu)',
    body: 'Scrolly Hikâye Stüdyosu (/studio) aracılığıyla oluşturulan ve /embed/[id] adreslerinden paylaşılan kart destelerinin doğruluğundan, telif haklarından ve üçüncü taraf kaynak izinlerinden ilgili içeriği yayınlayan kullanıcı sorumludur. Yasalara aykırı, nefret söylemi içeren veya fikri mülkiyet hakkı ihlal eden desteler uyarı yapılmaksızın yayından kaldırılabilir.',
  },
  {
    heading: '4. Fikri Mülkiyet ve Kaynak Atıfları',
    body: 'Scrolly arayüzü, özgün iki dilli özet metinleri, quiz soruları ve illüstrasyon düzenlemeleri Scrolly’ye aittir. Kaynak bağlantısı verilen NASA, Nature, PubMed, Smithsonian gibi kurumların yayın hakları ilgili kuruluşlarda saklıdır.',
  },
  {
    heading: '5. Adil Kullanım ve Hizmet Güvenliği',
    body: 'Sıralama ve düello puanlarını botlarla yapay şekilde artırmak, otomatik veri kazıma (scraping) araçlarıyla altyapıyı aşırı yüklemek veya güvenlik politikalarını aşmaya çalışmak yasaktır.',
  },
  {
    heading: '6. Sorumluluk Sınırları ve Reklam Bildirimi',
    body: 'Scrolly içerikleri "olduğu gibi" sunulur; bilimsel gelişmeler doğrultusunda bilgiler zamanla güncellenebilir. Ücretsiz erişimin finansmanı için sayfalarımızda Google AdSense reklam alanları gösterilebilir. Harici kaynak bağlantılarındaki içeriklerden ilgili üçüncü taraf siteler sorumludur.',
  },
] as const;

export default function KullanimKosullariPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${CANONICAL_URL}#page`,
        name: 'Kullanım Koşulları — Scrolly',
        url: CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'Kullanım Koşulları', item: CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/kullanim-kosullari"
      lang="tr"
      badge="Hizmet Şartları ve Yasal Uyarılar"
      title="Kullanım Koşulları"
      updatedLabel="Son güncelleme: Aralık 2026 • scrolly.live"
      breadcrumbLabel="Kullanım Koşulları"
      jsonLd={jsonLd}
    >
      {SECTIONS.map((sec) => (
        <section key={sec.heading} className="space-y-2">
          <h2 className="font-display text-base font-bold text-cik-text sm:text-lg">
            {sec.heading}
          </h2>
          <p className="text-sm leading-relaxed text-cik-text-2">{sec.body}</p>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-4">
        <Link
          href="/gizlilik-politikasi"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-cta hover:bg-cik-pink"
        >
          Gizlilik Politikası
        </Link>
        <Link
          href="/cerez-politikasi"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          Çerez Politikası
        </Link>
        <Link
          href="/hakkimizda"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          Hakkımızda
        </Link>
        <Link
          href="/iletisim"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          İletişim (contact@scrolly.live)
        </Link>
      </div>
    </TrustPageShell>
  );
}
