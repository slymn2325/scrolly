import type { Metadata } from 'next';
import Link from 'next/link';
import TrustPageShell from '@/components/TrustPageShell';
import type { Language } from '@/i18n/translations';
import { BRAND_OG_IMAGE } from '@/lib/homeMetadata';
import { fitDocumentTitle } from '@/utils/factSeo';

export const revalidate = 3600;

interface PageProps {
  searchParams: Promise<{ lang?: string; from?: string }>;
}

function resolveLang(langParam?: string): Language {
  return langParam === 'en' ? 'en' : 'tr';
}

function buildLegalHref(
  target: 'privacy' | 'cookies' | 'contact',
  lang: Language,
  returnToProfile: boolean
): string {
  const pathMap = {
    privacy: lang === 'en' ? '/privacy' : '/gizlilik-politikasi',
    cookies: lang === 'en' ? '/cookies' : '/cerez-politikasi',
    contact: lang === 'en' ? '/contact' : '/iletisim',
  } as const;
  const params = new URLSearchParams();
  if (lang === 'en') params.set('lang', 'en');
  if (returnToProfile) params.set('from', 'profile');
  const queryString = params.toString();
  return queryString ? `${pathMap[target]}?${queryString}` : pathMap[target];
}

const TR_TERMS_URL = 'https://scrolly.live/kullanim-kosullari';
const EN_TERMS_URL = 'https://scrolly.live/terms?lang=en';

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const canonicalUrl = lang === 'en' ? EN_TERMS_URL : TR_TERMS_URL;
  const title = fitDocumentTitle(
    lang === 'en'
      ? 'Terms of Use & Educational Disclaimer Policy | Scrolly'
      : 'Kullanım Koşulları ve Eğitim Sorumluluk Reddi | Scrolly'
  );
  const description =
    lang === 'en'
      ? 'Read Scrolly’s terms of service, educational content disclaimer, primary scientific citation policy, leaderboard fair-use rules, and copyright terms.'
      : 'Scrolly (scrolly.live) hizmet kullanım koşullarını, eğitim amaçlı içerik sorumluluk reddini, kaynak atıf ilkelerini ve adil kullanım kurallarını okuyun.';
  const image = { ...BRAND_OG_IMAGE, alt: title };

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        tr: TR_TERMS_URL,
        en: EN_TERMS_URL,
        'x-default': TR_TERMS_URL,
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

export default async function TermsPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const lang = resolveLang(query?.lang);
  const isEn = lang === 'en';
  const canonicalUrl = isEn ? EN_TERMS_URL : TR_TERMS_URL;
  const returnToProfile = query.from === 'profile';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#page`,
        name: isEn ? 'Terms of Use — Scrolly' : 'Kullanım Koşulları — Scrolly',
        url: canonicalUrl,
        inLanguage: lang,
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
            name: isEn ? 'Terms of Use' : 'Kullanım Koşulları',
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  const sections = isEn
    ? [
        {
          heading: '1. Acceptance of Terms',
          body: 'By accessing or using Scrolly (https://scrolly.live), including our web application, Progressive Web App (PWA), topic pages, and quizzes, you agree to comply with these Terms of Use and our Privacy Policy. If you do not agree with these terms, please discontinue use of the service.',
        },
        {
          heading: '2. Educational & Informational Purpose Disclaimer',
          body: 'All discovery cards, diagrams, statistics, and quiz explanations published on Scrolly are provided strictly for general cultural enrichment and educational curiosity. Nothing on scrolly.live — particularly within Human Body, Science, or Records categories — constitutes medical, clinical, legal, or financial advice. Always consult qualified professionals for medical or personal health decisions.',
        },
        {
          heading: '3. Accuracy of Information & Primary Sources',
          body: 'While Scrolly endeavors to cite authoritative institutions (such as NASA, Nature, NIH/PubMed, Smithsonian, and academic journals) and review facts regularly, scientific knowledge evolves continuously. Scrolly provides content "as is" without warranties regarding absolute completeness or real-time updates.',
        },
        {
          heading: '4. Intellectual Property & Attribution',
          body: 'The Scrolly name, user interface design, custom bilingual editorial summaries, quiz questions, and interactive sketch components belong to Scrolly. Third-party scientific institutions and external sources retain all rights to their underlying publications referenced via citation links.',
        },
        {
          heading: '5. Fair Use, Leaderboards & Service Integrity',
          body: 'Users may participate freely in Quick Guesses, Daily Sprints, Weekly Marathons, and 1v1 Duels without account registration. Automated scraping of API endpoints for abuse, artificially inflating telemetry/XP scores, or attempting to bypass security protections is prohibited.',
        },
        {
          heading: '6. Third-Party Links & Advertising',
          body: 'Scrolly links to external verified scientific publishers for citation purposes and uses Google AdSense to keep educational access free. We are not responsible for the content, availability, or privacy practices of external third-party websites.',
        },
        {
          heading: '7. Copyright, Content Use & Legal Notices',
          body: 'For any copyright notices, intellectual property inquiries, content usage permissions, or official legal correspondence regarding Scrolly (scrolly.live), please contact our sole official email channel at contact@scrolly.live.',
        },
      ]
    : [
        {
          heading: '1. Koşulların Kabulü',
          body: 'Scrolly (https://scrolly.live) web platformuna, PWA uygulamasına, kategori merkezlerine, tekil kart sayfalarına ve quiz modlarına erişerek bu Kullanım Koşullarını ve Gizlilik Politikamızı kabul etmiş olursunuz.',
        },
        {
          heading: '2. Eğitim Amaçlı İçerik ve Sorumluluk Reddi',
          body: 'Scrolly platformunda yayımlanan tüm bilgi kartları, eskiz diyagramları, istatistikler ve quiz açıklamaları yalnızca genel kültür ve eğitim amaçlıdır. Özellikle İnsan Vücudu ve Bilim kategorilerindeki hiçbir içerik tıbbi tanı, tedavi, hukuki danışmanlık veya finansal tavsiye niteliği taşımaz; sağlık konularında daima yetkili uzmanlara danışılmalıdır.',
        },
        {
          heading: '3. Bilimsel Doğruluk ve Kaynak Atıfları',
          body: 'İçerikler NASA, Nature, NIH/PubMed, Smithsonian ve hakemli akademik yayınlar referans alınarak hazırlanmaktadır. Bununla birlikte bilimsel bulgular zaman içinde güncellenebilir; Scrolly içerikleri "olduğu gibi" sunar ve mutlak hatasızlık garantisi vermez.',
        },
        {
          heading: '4. Fikri Mülkiyet Hakları',
          body: 'Scrolly markası, arayüz tasarımı, özgün iki dilli özet metinleri, quiz kurguları ve interaktif görsel bileşenler Scrolly’ye aittir. Kaynak bağlantısıyla atıf yapılan dış kurumların yayın hakları ilgili kuruluşlara aittir.',
        },
        {
          heading: '5. Adil Kullanım ve Sıralama Bütünlüğü',
          body: 'Kullanıcılar kayıt gerektirmeden Hızlı Tahmin, Günlük Sprint ve 1v1 Düello modlarına katılabilir. API uç noktalarının kötüye kullanımı, telemetri veya XP puanlarının otomatik botlarla manipüle edilmesi yasaktır.',
        },
        {
          heading: '6. Üçüncü Taraf Bağlantılar ve Reklamlar',
          body: 'Platformumuz doğrulama amaçlı dış bilimsel kaynaklara bağlantılar içerir ve ücretsiz erişimi sürdürmek için Google AdSense kullanır. Dış bağlantı verilen web sitelerinin içerik veya gizlilik uygulamalarından Scrolly sorumlu değildir.',
        },
        {
          heading: '7. Telif, İçerik Kullanımı ve Hukuki Bildirimler',
          body: 'Telif hakları, içerik kullanımı, fikri mülkiyet bildirimleri ve resmi hukuki yazışmalar için tek yetkili iletişim kanalımız olan contact@scrolly.live adresi üzerinden bizimle iletişime geçebilirsiniz.',
        },
      ];

  return (
    <TrustPageShell
      routePath="/terms"
      lang={lang}
      returnToProfile={returnToProfile}
      badge={isEn ? 'Service Guidelines' : 'Hizmet Kuralları'}
      title={
        isEn
          ? 'Terms of Use & Educational Disclaimer'
          : 'Kullanım Koşulları ve Sorumluluk Reddi'
      }
      updatedLabel={
        isEn
          ? 'Effective: December 2026 • scrolly.live • contact@scrolly.live'
          : 'Yürürlük: Aralık 2026 • scrolly.live • contact@scrolly.live'
      }
      breadcrumbLabel={isEn ? 'Terms of Use' : 'Kullanım Koşulları'}
      jsonLd={jsonLd}
    >
      <div className="space-y-5">
        {sections.map((section) => (
          <section key={section.heading} className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-cik-text sm:text-lg">
              {section.heading}
            </h2>
            <p className="text-sm leading-relaxed text-cik-text-2">
              {section.body}
            </p>
          </section>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-cik-line pt-5">
        <Link
          href={buildLegalHref('privacy', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {isEn ? 'Read Privacy Policy →' : 'Gizlilik Politikasını İncele →'}
        </Link>
        <Link
          href={buildLegalHref('cookies', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {isEn ? 'Cookie Policy →' : 'Çerez Politikası →'}
        </Link>
        <Link
          href={buildLegalHref('contact', lang, returnToProfile)}
          className="text-xs font-extrabold text-cik-cta underline underline-offset-4 hover:opacity-80"
        >
          {isEn ? 'Contact Scrolly →' : 'İletişime Geç →'}
        </Link>
        <a
          href="mailto:contact@scrolly.live"
          className="text-xs font-extrabold text-cik-mint-text underline underline-offset-4 hover:opacity-80"
        >
          contact@scrolly.live
        </a>
      </div>
    </TrustPageShell>
  );
}
