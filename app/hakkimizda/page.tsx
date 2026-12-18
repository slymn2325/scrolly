import type { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, Compass, Cpu, HelpCircle, ShieldCheck, Sparkles } from 'lucide-react';
import TrustPageShell from '@/components/TrustPageShell';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

const CANONICAL_URL = 'https://scrolly.live/hakkimizda';
const PAGE_TITLE = fitDocumentTitle('Scrolly Hakkında — Editöryal İlke ve Doğrulama | Scrolly');
const PAGE_DESCRIPTION =
  'Scrolly’nin misyonunu, bilimsel kaynak doğrulama sürecini, Word Lab, Hızlı Tahmin ve Hikâye Stüdyosu editöryal standartlarını yakından inceleyin.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: CANONICAL_URL,
    languages: {
      tr: CANONICAL_URL,
      en: 'https://scrolly.live/about?lang=en',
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

const FAQ_ITEMS = [
  {
    question: 'Scrolly nedir ve neden kuruldu?',
    answer:
      'Scrolly (scrolly.live); kısa dikey akış deneyimini doğrulanmış bilimsel bilgi ve dil öğrenimiyle birleştiren ücretsiz mikro öğrenme platformudur. Amaç, sosyal medya kaydırma alışkanlığını rastgele gürültü yerine birincil kaynaklı merak ve aktif tahmin pratiğine dönüştürmektir.',
  },
  {
    question: 'Kartlardaki veriler nasıl doğrulanır?',
    answer:
      'Yayınlanan her keşif kartı; NASA, ESA, Nature, Science, NIH/PubMed, NOAA, Smithsonian veya hakemli akademik arşivlerden doğrulanır. Sayısal iddialar, ölçüm birimleri ve tarihsel kayıtlar birincil kaynaklarla karşılaştırılır ve her kartın altında açık kaynak bağlantısı paylaşılır.',
  },
  {
    question: 'Word Lab ve Hızlı Tahmin nasıl çalışır?',
    answer:
      'Word Lab B1–C2 düzeyindeki İngilizce kelimeleri IPA telaffuz, 1.0x/0.7x dinleme ve bağlam örnekleriyle sunar. Hızlı Tahmin ise kullanıcıdan önce sezgisel tahmin yapmasını ister, ardından bilimsel cevabı "Neden ve Nasıl?" bölümüyle açar.',
  },
  {
    question: 'Scrolly tamamen ücretsiz mi?',
    answer:
      'Evet. Tüm bilgi kartları, kategori arşivleri, günlük quizler, Word Lab kelime sayfaları ve Scrolla 1v1 düelloları ücretsizdir. İsteğe bağlı olarak şifresiz tek kullanımlık e-posta OTP koduyla ilerlemenizi cihazlar arasında senkronize edebilirsiniz.',
  },
] as const;

export default function HakkimizdaPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${CANONICAL_URL}#page`,
        name: 'Scrolly Hakkında',
        url: CANONICAL_URL,
        inLanguage: 'tr',
        description: PAGE_DESCRIPTION,
        isPartOf: {
          '@type': 'WebSite',
          name: 'Scrolly',
          url: 'https://scrolly.live',
        },
        publisher: {
          '@type': 'Organization',
          name: 'Scrolly',
          url: 'https://scrolly.live',
          email: 'contact@scrolly.live',
        },
      },
      {
        '@type': 'FAQPage',
        '@id': `${CANONICAL_URL}#faq`,
        mainEntity: FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: 'https://scrolly.live' },
          { '@type': 'ListItem', position: 2, name: 'Hakkımızda', item: CANONICAL_URL },
        ],
      },
    ],
  };

  return (
    <TrustPageShell
      routePath="/hakkimizda"
      lang="tr"
      badge="Editöryal Standartlar & Misyon"
      title="Scrolly Hakkında — Kaynaklı Mikro Öğrenme Platformu"
      updatedLabel="Güncelleme: Aralık 2026 • scrolly.live • contact@scrolly.live"
      breadcrumbLabel="Hakkımızda"
      jsonLd={jsonLd}
    >
      <p className="text-sm leading-relaxed text-cik-text sm:text-base">
        <strong>Scrolly (scrolly.live)</strong>, merak uyandıran bilimsel, tarihsel ve dilsel
        gerçekleri herkesin 30 saniyede kavrayıp test edebileceği etkileşimli kartlara dönüştüren
        bağımsız bir mikro öğrenme platformudur. İçeriklerimiz sadece pasif okuma sunmaz; okuru
        tahmin yapmaya, birincil kaynağı görmeye ve bilgiyi kalıcı hâle getirmeye davet eder.
      </p>

      <section className="space-y-2.5">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <ShieldCheck className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Editöryal Doğrulama ve Kaynak İlkesi</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Her bilgi kartı ve derinlemesine açıklama; NASA, ESA, Nature, Science, NIH/PubMed,
          Smithsonian, NOAA ve üniversite yayınları gibi birincil kurumsal arşivlere dayandırılır.
          İkinci el söylentiler veya kaynağı belirsiz popüler mitler yayın akışına alınmaz; düzeltme
          bildirimleri <Link href="/iletisim" className="font-bold text-cik-cta underline">İletişim</Link> sayfamız
          üzerinden editör incelemesine açılır.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Compass className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Temel Keşif Alanlarımız</span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            href="/kategori/bilim-evren"
            className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4 transition hover:border-cik-cta"
          >
            <p className="font-display text-sm font-bold text-cik-text">Bilim &amp; Evren →</p>
            <p className="mt-1 text-xs leading-relaxed text-cik-text-2">
              Uzay, doğa, insan vücudu, günlük fizik, teknoloji ve gıda bilimi kartları.
            </p>
          </Link>
          <Link
            href="/kategori/zihin-toplum"
            className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4 transition hover:border-cik-cta"
          >
            <p className="font-display text-sm font-bold text-cik-text">Zihin &amp; Toplum →</p>
            <p className="mt-1 text-xs leading-relaxed text-cik-text-2">
              Psikoloji deneyleri, tarih kırılmaları, ekonomi, felsefe ve istatistik paradoksları.
            </p>
          </Link>
          <Link
            href="/kategori/dil-kultur"
            className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4 transition hover:border-cik-cta"
          >
            <p className="font-display text-sm font-bold text-cik-text">Dil &amp; Kültür →</p>
            <p className="mt-1 text-xs leading-relaxed text-cik-text-2">
              Etimoloji, mitoloji, sanat tarihi ve kültürel söz varlığı keşifleri.
            </p>
          </Link>
          <Link
            href="/kategori/kelime-laboratuvari"
            className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4 transition hover:border-cik-cta"
          >
            <p className="font-display text-sm font-bold text-cik-text">Word Lab B1–C2 →</p>
            <p className="mt-1 text-xs leading-relaxed text-cik-text-2">
              IPA telaffuz, bağlam cümleleri ve 4 şıklı mini testlerle İngilizce kelime arşivi.
            </p>
          </Link>
        </div>
      </section>

      <section className="space-y-2.5">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <Cpu className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Öğrenme Mimarisi ve Hikâye Stüdyosu</span>
        </h2>
        <p className="text-sm leading-relaxed text-cik-text-2">
          Okurlar dikey akışın yanı sıra 5 soruluk Quiz Merkezi’nde, Günün 3’lü Tahmini’nde ve canlı
          Scrolla 1v1 düello odalarında bilgilerini sınayabilir. İçerik üreticileri ise{' '}
          <Link href="/studio" className="font-bold text-cik-cta underline">
            Scrolly Hikâye Stüdyosu
          </Link>{' '}
          aracıyla kendi eğitsel kart destelerini oluşturup web sitelerine gömebilir.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-cik-text sm:text-lg">
          <HelpCircle className="h-5 w-5 text-cik-cta" aria-hidden="true" />
          <span>Sıkça Sorulan Sorular</span>
        </h2>
        <div className="space-y-2.5">
          {FAQ_ITEMS.map((item) => (
            <div
              key={item.question}
              className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4"
            >
              <h3 className="font-display text-sm font-bold text-cik-text">{item.question}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-cik-text-2 sm:text-sm">
                {item.answer}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-cik-line pt-4">
        <Link
          href="/iletisim"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-pill bg-cik-cta px-4 py-2 text-xs font-extrabold text-cik-on-cta"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Editöryal Ekiple İletişime Geç</span>
        </Link>
        <Link
          href="/gizlilik-politikasi"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-bold text-cik-text"
        >
          <BookOpen className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
          <span>Gizlilik Politikası</span>
        </Link>
        <Link
          href="/cerez-politikasi"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-bold text-cik-text"
        >
          <span>Çerez Politikası</span>
        </Link>
        <Link
          href="/kullanim-kosullari"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-bold text-cik-text"
        >
          <span>Kullanım Koşulları</span>
        </Link>
      </div>
    </TrustPageShell>
  );
}
