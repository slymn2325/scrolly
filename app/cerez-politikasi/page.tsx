import type { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, Database, Settings2, ShieldCheck } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const TR_CANONICAL_URL = 'https://scrolly.live/cerez-politikasi';
const EN_ALTERNATE_URL = 'https://scrolly.live/cookies?lang=en';
const PAGE_TITLE = fitDocumentTitle('Çerez Politikası ve Reklam Tercihleri | Scrolly');
const PAGE_DESCRIPTION =
  'Scrolly çerez politikası: zorunlu depolama, Google Consent Mode v2, Google AdSense (DoubleClick) ve analitik çerezlerini nasıl yönetebileceğinizi öğrenin.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: TR_CANONICAL_URL,
    languages: {
      tr: TR_CANONICAL_URL,
      en: EN_ALTERNATE_URL,
      'x-default': TR_CANONICAL_URL,
    },
  },
  openGraph: {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: TR_CANONICAL_URL,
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

const STORAGE_ITEMS = [
  {
    name: 'scrolly_ui_lang / scrolly_lang',
    purpose: 'Zorunlu (İşlevsel) — Seçtiğiniz arayüz dilini (TR/EN ve desteklenen diller) hatırlar.',
  },
  {
    name: 'scrolly_session',
    purpose: 'Zorunlu (Güvenlik) — Yalnızca e-posta OTP ile giriş yaptığınızda cihaz oturumunuzu korur.',
  },
  {
    name: 'merak_user_state_v1 / scrolly_device_id',
    purpose: 'Yerel Depolama (localStorage) — Okunan kartlar, XP, günlük seri, tema ve kayıtlı kelimeler cihazınızda tutulur.',
  },
  {
    name: 'scrolly_consent_v2',
    purpose: 'Onay Tercihi — Çerez ve reklam onayı seçiminizi (granted / denied) saklar.',
  },
  {
    name: 'merak_user_summary / scrolly_attr',
    purpose: 'Birinci Taraf İşlevsel Çerez — Anonim özet ve kişisel veri içermeyen ilk ziyaret UTM kaynak bilgisi (30 gün).',
  },
] as const;

export default function CerezPolitikasiPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${TR_CANONICAL_URL}#page`,
        name: 'Çerez Politikası — Scrolly',
        url: TR_CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'Çerez Politikası', item: TR_CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/cerez-politikasi"
      lang="tr"
      badge="KVKK / GDPR Uyumlu Çerez Bildirimi"
      title="Çerez Politikası ve Tercih Yönetimi"
      updatedLabel="Son güncelleme: Aralık 2026 • Veri Sorumlusu: contact@scrolly.live"
      breadcrumbLabel="Çerez Politikası"
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        Bu Çerez Politikası, <strong>Scrolly (https://scrolly.live)</strong> platformunun hangi
        birinci taraf çerezleri, tarayıcı depolama anahtarlarını (<code>localStorage</code>) ve
        üçüncü taraf reklam/analitik teknolojilerini neden kullandığını ve tercihlerinizi nasıl
        yönetebileceğinizi açıklar.
      </p>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Database className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>1. Scrolly Tarafından Kullanılan Çerezler ve Depolama Anahtarları</span>
        </h2>
        <div className="space-y-2.5">
          {STORAGE_ITEMS.map((item) => (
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
          <span>2. Google Consent Mode v2</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Scrolly, ziyaretiniz başladığında <code>ad_storage</code>, <code>analytics_storage</code>,{' '}
          <code>ad_user_data</code> ve <code>ad_personalization</code> izinlerini varsayılan olarak{' '}
          <strong>denied (reddedildi)</strong> durumunda başlatır. Yalnızca çerez bildiriminde veya
          Profil &gt; Ayarlar ekranında açık onay verdiğinizde bu sinyaller{' '}
          <code>granted</code> olarak güncellenir.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cookie className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>3. Google AdSense ve Üçüncü Taraf Reklam Çerezleri</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Ücretsiz bilimsel mikro öğrenme erişimini sürdürebilmek amacıyla Google AdSense (Yayıncı
          Kimliği: <code>ca-pub-1368005726792126</code>) kullanılır. Onay vermeniz hâlinde Google ve
          yetkili iş ortakları, scrolly.live veya diğer sitelere yaptığınız önceki ziyaretlere dayalı
          kişiselleştirilmiş reklamlar sunmak için DoubleClick / DART çerezleri kullanabilir.
          Onay vermediğinizde reklam betikleri ve kişiselleştirilmiş reklam çerezleri yüklenmez.
        </p>
        <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold">
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            Google Reklam Ayarları ↗
          </a>
          <a
            href="https://optout.aboutads.info/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            aboutads.info Tercihleri ↗
          </a>
          <a
            href="https://policies.google.com/technologies/ads"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cik-cta underline underline-offset-2"
          >
            Google Reklam Teknolojileri Politikası ↗
          </a>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Settings2 className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>4. Analitik Araçları ve Çerezleri Yönetme</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Toplulaştırılmış kullanım ve hata analizi için Google Tag Manager (
          <code>GTM-TQ6VVKM7</code>) ve yalnızca açık çerez onayınızdan sonra yüklenen Microsoft
          Clarity (<code>zh55547w0a</code>) kullanılır. Tercihinizi istediğiniz zaman uygulama
          içindeki <strong>Profil &gt; Ayarlar &gt; Çerez Tercihleri</strong> bölümünden veya
          tarayıcınızın gizlilik ayarlarından değiştirebilir ve çerezleri silebilirsiniz.
        </p>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Sorularınız için{' '}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>{' '}
          adresinden bize ulaşabilirsiniz.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-4">
        <Link
          href="/gizlilik-politikasi"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-cta hover:bg-cik-pink"
        >
          Gizlilik Politikası
        </Link>
        <Link
          href="/kullanim-kosullari"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
        >
          Kullanım Koşulları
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
          İletişim
        </Link>
      </div>
    </TrustPageShell>
  );
}
