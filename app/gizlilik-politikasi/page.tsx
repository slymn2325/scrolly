import type { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, Database, Mail, ShieldCheck } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const CANONICAL_URL = 'https://scrolly.live/gizlilik-politikasi';
const PAGE_TITLE = fitDocumentTitle('Gizlilik Politikası, Çerezler ve Veri Koruma | Scrolly');
const PAGE_DESCRIPTION =
  'Scrolly gizlilik politikası; misafir tarayıcı depolaması, e-posta OTP hesabı, analitik ve Google AdSense reklam çerezleri hakkında KVKK uyumlu bilgi.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: CANONICAL_URL,
    languages: {
      tr: CANONICAL_URL,
      en: 'https://scrolly.live/privacy?lang=en',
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

export default function GizlilikPolitikasiPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${CANONICAL_URL}#page`,
        name: 'Gizlilik Politikası — Scrolly',
        url: CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'Gizlilik Politikası', item: CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/gizlilik-politikasi"
      lang="tr"
      badge="KVKK / GDPR Uyumlu Gizlilik Bildirimi"
      title="Gizlilik Politikası ve Çerez Açıklaması"
      updatedLabel="Son güncelleme: Aralık 2026 • Veri Sorumlusu: contact@scrolly.live"
      breadcrumbLabel="Gizlilik Politikası"
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        <strong>Scrolly (https://scrolly.live)</strong> kullanıcıların gizliliğine saygı duyar ve
        kişisel veri işleme süreçlerini 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) ile
        Avrupa Birliği Genel Veri Koruma Tüzüğü (GDPR) ilkelerine uygun olarak şeffaf biçimde yürütür.
      </p>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Database className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>1. Toplanan Veriler ve Yerel Depolama (localStorage)</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Scrolly’yi ziyaretçi olarak kullanmak için kayıt olmanız gerekmez. Okuduğunuz kartlar,
          günlük seri, XP puanı, dil tercihiniz ve favori kartlarınız yalnızca tarayıcınızdaki{' '}
          <code>localStorage</code> ve işlevsel özet çerezlerinde saklanır. İsteğe bağlı olarak
          “E-posta Bağla” adımını kullanırsanız, parola tutmadan tek kullanımlık 6 haneli doğrulama
          kodu (OTP) göndermek ve ilerlemenizi cihazlar arasında eşitlemek için yalnızca e-posta
          adresiniz ve anonim oturum çereziniz işlenir.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cookie className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>2. Çerezler ve Analitik Ölçümleri</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Tema (Açık/Koyu), dil seçimi ve oturum güvenliği için zorunlu işlevsel çerezler kullanılır.
          Site performansını, hata oranlarını ve içerik ilgisini anlamak için ise toplulaştırılmış
          ve kişisel kimlikten arındırılmış analitik ölçümler (Google Analytics / Google Tag Manager)
          uygulanır.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>3. Google AdSense ve Üçüncü Taraf Reklam Çerezleri</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Ücretsiz bilimsel mikro öğrenme hizmetini sürdürebilmek amacıyla sitemizde Google AdSense
          (Yayıncı Kimliği: <code>ca-pub-1368005726792126</code>) kullanılmaktadır. Google ve yetkili
          üçüncü taraf reklam satıcıları, kullanıcıların Scrolly veya internet üzerindeki diğer
          sitelere yaptığı önceki ziyaretlere göre kişiselleştirilmiş veya kişiselleştirilmemiş
          reklamlar göstermek için çerezler (DoubleClick / DART çerezi dahil) kullanabilir.
        </p>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Kullanıcılar{' '}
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
          üzerinden kişiselleştirilmiş reklam çerezlerini diledikleri zaman devre dışı bırakabilir.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Mail className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>4. Haklarınız ve Başvuru Kanalları</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Tarayıcınızda kayıtlı misafir verilerini Profil ekranındaki “Hafızayı Sıfırla” seçeneğiyle
          anında silebilirsiniz. Hesap verilerinizin silinmesi, güncellenmesi veya KVKK/GDPR
          kapsamındaki bilgi talepleriniz için{' '}
          <a href="mailto:contact@scrolly.live" className="font-bold text-cik-cta underline">
            contact@scrolly.live
          </a>{' '}
          adresinden ya da{' '}
          <Link href="/iletisim" className="font-bold text-cik-cta underline">
            İletişim
          </Link>{' '}
          sayfamızdan bize yazabilirsiniz.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-4">
        <Link
          href="/cerez-politikasi"
          className="inline-flex min-h-11 items-center rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-cta hover:bg-cik-pink"
        >
          Çerez Politikası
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
      </div>
    </TrustPageShell>
  );
}
