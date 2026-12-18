import type { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, Database, Settings, ShieldCheck } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const CANONICAL_URL = 'https://scrolly.live/cerez-politikasi';
const PAGE_TITLE = fitDocumentTitle('Çerez Politikası — Zorunlu, Analitik ve Reklam Çerezleri | Scrolly');
const PAGE_DESCRIPTION =
  'Scrolly (scrolly.live) çerez politikası: zorunlu işlevsel çerezler, localStorage, Google Tag Manager analitiği ve Google AdSense çerez tercihleri.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: CANONICAL_URL,
    languages: {
      tr: CANONICAL_URL,
      en: 'https://scrolly.live/cookies?lang=en',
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

const COOKIE_TABLE = [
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
] as const;

export default function CerezPolitikasiPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${CANONICAL_URL}#page`,
        name: 'Çerez Politikası — Scrolly',
        url: CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'Çerez Politikası', item: CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/cerez-politikasi"
      lang="tr"
      badge="KVKK / GDPR Uyumlu Çerez Bildirimi"
      title="Çerez Politikası"
      updatedLabel="Son güncelleme: Aralık 2026 • scrolly.live • contact@scrolly.live"
      breadcrumbLabel="Çerez Politikası"
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        <strong>Scrolly (https://scrolly.live)</strong> olarak tarayıcınızda hangi çerezlerin ve
        yerel depolama anahtarlarının kullanıldığını, bunların hangi amaçla saklandığını ve
        tercihlerinizi nasıl yönetebileceğinizi şeffaf biçimde açıklıyoruz.
      </p>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cookie className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>1. Çerez Nedir ve Neden Kullanılır?</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Çerezler, bir web sitesini ziyaret ettiğinizde tarayıcınız tarafından cihazınızda saklanan
          küçük metin dosyalarıdır. Scrolly’de çerezler; dil ve tema tercihlerinizi korumak,
          isteğe bağlı şifresiz e-posta OTP oturumunuzu güvenli tutmak, site performansını ölçmek ve
          ücretsiz bilimsel içerik erişimini sürdürmek amacıyla Google AdSense reklamlarını sunmak
          için kullanılır.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Database className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>2. Kullandığımız Çerez ve Depolama Kategorileri</span>
        </h2>
        <div className="space-y-2.5">
          {COOKIE_TABLE.map((item) => (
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
        <p className="text-sm leading-relaxed text-cik-text-2">
          Çerezlere ek olarak okunan kartlar, günlük seri, XP puanı, favoriler ve çevrimdışı PWA
          önbelleği tarayıcınızdaki <code>localStorage</code> (<code>merak_user_state_v1</code>,{' '}
          <code>scrolly_device_id</code>, <code>scrolly_offline_events</code>) içinde tutulur.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>3. Google AdSense ve Üçüncü Taraf Reklam Çerezleri</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Scrolly, Google AdSense (Yayıncı Kimliği: <code>ca-pub-1368005726792126</code>) ile
          çalışır. Google ve iş ortakları, bu siteye veya internetteki diğer sitelere yaptığınız
          önceki ziyaretlere dayalı reklamlar sunmak için DoubleClick / DART çerezlerini
          kullanabilir. Çevrimdışı PWA modunda reklam ağlarına istek gönderilmez.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Settings className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>4. Çerez Tercihlerini Yönetme ve Devre Dışı Bırakma</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Tarayıcı ayarlarınızdan çerezleri dilediğiniz zaman silebilir veya engelleyebilirsiniz.
          Kişiselleştirilmiş reklamları kapatmak için{' '}
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-cik-cta underline"
          >
            Google Reklam Ayarları
          </a>{' '}
          veya{' '}
          <a
            href="https://optout.aboutads.info/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-cik-cta underline"
          >
            aboutads.info
          </a>{' '}
          sayfalarını kullanabilirsiniz. Yerel misafir verilerini temizlemek için Profil
          ekranındaki “Hafızayı Sıfırla” düğmesini kullanabilir veya{' '}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>{' '}
          adresinden bize ulaşabilirsiniz.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-4">
        <Link
          href="/gizlilik-politikasi"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-cta"
        >
          Gizlilik Politikası
        </Link>
        <Link
          href="/kullanim-kosullari"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text"
        >
          Kullanım Koşulları
        </Link>
        <Link
          href="/iletisim"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text"
        >
          İletişim
        </Link>
      </div>
    </TrustPageShell>
  );
}
