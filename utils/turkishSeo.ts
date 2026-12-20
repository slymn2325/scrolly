import { CATEGORIES, getCategoryMeta } from '@/i18n/categoryCatalog';
import type { FeedFactCard } from '@/lib/factProjection';
import type { CategoryId } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';

export const TURKISH_SITE_ORIGIN = 'https://scrolly.live';

export function slugifyTurkishAscii(input: string): string {
  const mapped = String(input || '')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'u')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90)
    .replace(/-+$/g, '');

  return mapped;
}

export function getTurkishFactSlug(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>
): string {
  const fromTitle = slugifyTurkishAscii(fact.tr?.title || '');
  if (fromTitle.length >= 4) return fromTitle;
  const fromTrSlug = slugifyTurkishAscii(fact.tr?.slug || '');
  if (fromTrSlug.length >= 4) return fromTrSlug;
  const fromSlug = slugifyTurkishAscii(fact.slug || fact.id);
  return fromSlug || slugifyTurkishAscii(fact.id) || 'kart';
}

export function getTurkishFactHref(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>
): string {
  return `/kart/${encodeURIComponent(getTurkishFactSlug(fact))}`;
}

export function getTurkishWordSlug(
  wordOrCard: string | Pick<VocabularyCard, 'word' | 'romanization' | 'id'>
): string {
  const raw =
    typeof wordOrCard === 'string'
      ? wordOrCard
      : wordOrCard.romanization || wordOrCard.word || wordOrCard.id;
  const clean = slugifyTurkishAscii(raw);
  if (clean) return clean;

  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `kelime-${(hash >>> 0).toString(36)}`;
}

export function getTurkishWordHref(
  wordOrCard: string | Pick<VocabularyCard, 'word' | 'romanization' | 'id'>
): string {
  return `/kelime/${encodeURIComponent(getTurkishWordSlug(wordOrCard))}`;
}

export interface TurkishCategoryHub {
  slug: string;
  kind: 'supergroup' | 'topic' | 'vocabulary';
  name: string;
  h1: string;
  seoTitle: string;
  seoDescription: string;
  introParagraphs: [string, string];
  iconPath: string;
  accentColor: string;
  categoryIds: readonly CategoryId[];
  includeVocabulary?: boolean;
  feedCategoryParam: string;
  aliases: readonly string[];
}

export const TURKISH_CATEGORY_HUBS: ReadonlyArray<TurkishCategoryHub> = [
  {
    slug: 'bilim-evren',
    kind: 'supergroup',
    name: 'Bilim & Evren',
    h1: 'Bilim & Evren Bilgi Kartları ve Tahminler',
    seoTitle: 'Bilim & Evren Bilgi Kartları ve Tahminler | Scrolly',
    seoDescription:
      'Uzay, doğa, fizik, teknoloji, gıda bilimi, coğrafya ve insan vücudu hakkında birincil kaynaklı mikro bilgi kartlarını ve tahmin oyunlarını keşfedin.',
    introParagraphs: [
      'Bilim & Evren koleksiyonu; astrofizik, gezegen bilimi, evrimsel biyoloji, insan fizyolojisi, günlük fizik ve yapay zekâ alanlarındaki en şaşırtıcı doğrulanmış gerçekleri tek merkezde bir araya getirir.',
      'Her kartta NASA, ESA, Nature, PubMed ve hakemli kurumlardan alınan sayısal verilerle kendi sezginizi Hızlı Tahmin kaydırıcısı üzerinden test edebilir, ardından “Neden ve Nasıl?” bölümünden bilimsel mekanizmayı okuyabilirsiniz.',
    ],
    iconPath: '/assets/fluent/ringed-planet.png',
    accentColor: '#7C3AED',
    categoryIds: [
      'space',
      'nature',
      'human_body',
      'science',
      'everyday_physics',
      'food_science',
      'tech_ai',
      'geography',
    ],
    feedCategoryParam: 'science_universe',
    aliases: ['science_universe', 'science-universe', 'bilim_evren'],
  },
  {
    slug: 'zihin-toplum',
    kind: 'supergroup',
    name: 'Zihin & Toplum',
    h1: 'Zihin & Toplum Bilgi Kartları ve Tahminler',
    seoTitle: 'Zihin & Toplum Bilgi Kartları ve Tahminler | Scrolly',
    seoDescription:
      'Psikoloji, tarih, ekonomi, felsefe, istatistik ve çarpıcı dünya rekorları üzerine doğrulanmış bilgi kartlarını okuyun; tahminlerle bilginizi test edin.',
    introParagraphs: [
      'Zihin & Toplum koleksiyonu; insan davranışlarının ardındaki bilişsel önyargılardan antik uygarlıkların beklenmedik buluşlarına, istatistik paradokslarından iktisat teorilerine uzanan derin bir arşiv sunar.',
      'Her kartın kalıcı sayfasında tarihsel veya deneysel bağlamı, birincil arşiv atıflarını ve benzer konulardaki tahmin sorularını inceleyerek genel kültürünüzü güçlendirebilirsiniz.',
    ],
    iconPath: '/assets/fluent/brain.png',
    accentColor: '#4F46E5',
    categoryIds: ['psychology', 'philosophy', 'economics', 'history', 'statistics', 'records'],
    feedCategoryParam: 'mind_society',
    aliases: ['mind_society', 'mind-society', 'zihin_toplum'],
  },
  {
    slug: 'dil-kultur',
    kind: 'supergroup',
    name: 'Dil & Kültür',
    h1: 'Dil & Kültür Bilgi Kartları ve Word Lab Kelimeleri',
    seoTitle: 'Dil & Kültür Kartları ve Word Lab Rehberi | Scrolly',
    seoDescription:
      'Etimoloji, sanat, tasarım, mitoloji kartları ve B1–C2 seviye Word Lab İngilizce kelimelerini IPA telaffuzu, örnek cümleler ve mini testlerle keşfedin.',
    introParagraphs: [
      'Dil & Kültür merkezi; günlük kullandığımız kelimelerin şaşırtıcı kökenlerini, dünya mitolojilerindeki sembolleri ve sanat-tasarım tarihindeki gizli ayrıntıları B1–C2 İngilizce kelime laboratuvarıyla birleştirir.',
      'Buradan hem etimoloji, mitoloji ve sanat bilgi kartlarının detaylı sayfalarına geçebilir hem de Word Lab kelimelerinin telaffuz, örnek cümle ve 4 şıklı test sayfalarına ulaşabilirsiniz.',
    ],
    iconPath: '/assets/fluent/globe-showing-europe-africa.png',
    accentColor: '#0284C7',
    categoryIds: ['etymology', 'art_design', 'mythology'],
    includeVocabulary: true,
    feedCategoryParam: 'language_culture',
    aliases: ['language_culture', 'language-culture', 'dil_kultur'],
  },
  {
    slug: 'kelime-laboratuvari',
    kind: 'vocabulary',
    name: 'Kelime Laboratuvarı (Word Lab)',
    h1: 'Word Lab B1–C2 İngilizce Kelime Kartları',
    seoTitle: 'Word Lab B1–C2 İngilizce Kelime Kartları | Scrolly',
    seoDescription:
      'İngilizce B1, B2, C1 ve C2 seviye akademik ve günlük kelimeleri IPA okunuşu, Türkçe anlamı, bağlam cümlesi ve 4 şıklı mini kelime testiyle öğrenin.',
    introParagraphs: [
      'Scrolly Word Lab arşivi; TOEFL, IELTS, YDS ve akademik İngilizce metinlerde sık karşılaşılan B1–C2 düzeyindeki ileri seviye kelimeleri bağlam içinde kalıcı biçimde öğretmek için tasarlanmıştır.',
      'Listeden dilediğiniz kelimeye tıklayarak IPA fonetik okunuşunu dinleyebilir, Türkçe ve İngilizce örnek cümleleri inceleyebilir ve 4 şıklı mini testle hafızanızı ölçebilirsiniz.',
    ],
    iconPath: '/assets/fluent/speech-balloon.png',
    accentColor: '#EC4899',
    categoryIds: [],
    includeVocabulary: true,
    feedCategoryParam: 'vocabulary',
    aliases: ['vocabulary', 'word-lab', 'word_lab', 'kelime'],
  },
  {
    slug: 'uzay',
    kind: 'topic',
    name: 'Uzay & Astronomi',
    h1: 'Uzay & Astronomi Bilgi Kartları ve Tahminler',
    seoTitle: 'Uzay ve Astronomi Bilgi Kartları ve Quiz | Scrolly',
    seoDescription:
      'Gezegenler, kara delikler, nötron yıldızları ve uzay keşifleri hakkında NASA ve ESA kaynaklı şaşırtıcı bilgi kartlarını ve tahmin sorularını keşfedin.',
    introParagraphs: [
      'Uzay & Astronomi merkezinde Venüs’ün geriye doğru dönüşünden nötron yıldızlarının yoğunluğuna, Ay’ın Dünya’dan uzaklaşma hızından Güneş Sistemi’nin uç koşullarına kadar pek çok olguyu keşfedeceksiniz.',
      'Her kart NASA, ESA ve hakemli astrofizik gözlem kayıtlarına dayanır; önce tahminde bulunup sonra bilimsel açıklamayı okuyabilirsiniz.',
    ],
    iconPath: getCategoryMeta('space').iconPath,
    accentColor: getCategoryMeta('space').accentColor,
    categoryIds: ['space'],
    feedCategoryParam: 'space',
    aliases: ['space'],
  },
  {
    slug: 'doga',
    kind: 'topic',
    name: 'Doğa & Yaban Hayatı',
    h1: 'Doğa & Biyoloji Bilgi Kartları ve Tahminler',
    seoTitle: 'Doğa ve Yaban Hayatı Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Okyanus planktonlarından göçmen kuşlara, kutup ekosistemlerinden bitki adaptasyonlarına kadar doğa dünyasına dair doğrulanmış bilgi kartlarını inceleyin.',
    introParagraphs: [
      'Doğa kategorisi; canlıların ekstrem çevre koşullarına uyum stratejilerini, okyanus biyosferinin oksijen döngüsündeki rolünü ve hayvanlar âlemindeki sıra dışı rekorları ele alır.',
      'National Geographic, NOAA, Smithsonian ve bilimsel biyoloji dergilerinden derlenen her kartta kanıta dayalı açıklamalar yer alır.',
    ],
    iconPath: getCategoryMeta('nature').iconPath,
    accentColor: getCategoryMeta('nature').accentColor,
    categoryIds: ['nature'],
    feedCategoryParam: 'nature',
    aliases: ['nature'],
  },
  {
    slug: 'bilim',
    kind: 'topic',
    name: 'Bilim & Keşif',
    h1: 'Bilim & Temel Araştırmalar Bilgi Kartları',
    seoTitle: 'Bilim Bilgi Kartları, Deneyler ve Quizler | Scrolly',
    seoDescription:
      'Fizik, kimya, malzeme bilimi ve biyoloji alanlarında çığır açan keşifleri birincil akademik kaynaklar, Neden/Nasıl notları ve tahminlerle keşfedin.',
    introParagraphs: [
      'Bilim kategorisi; laboratuvar deneylerinden maddenin aşırı hâllerine, kendi kendini onaran antik Roman betonundan modern fotonik ve kimya olgularına uzanan merak uyandırıcı bulguları kapsar.',
      'Her içeriğin detay sayfasında doğrulanmış deney verilerini, birincil dergi atıflarını ve pekiştirici quiz sorularını bulabilirsiniz.',
    ],
    iconPath: getCategoryMeta('science').iconPath,
    accentColor: getCategoryMeta('science').accentColor,
    categoryIds: ['science'],
    feedCategoryParam: 'science',
    aliases: ['science'],
  },
  {
    slug: 'tarih',
    kind: 'topic',
    name: 'Tarih & Arkeoloji',
    h1: 'Tarih & Arkeoloji Bilgi Kartları ve Kayıtlar',
    seoTitle: 'Tarih ve Arkeoloji Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Antik uygarlıklardan yakın tarih kırılmalarına, arkeolojik kazılardan kronolojik sürprizlere kadar belgelenmiş tarih kartlarını keşfedin ve test edin.',
    introParagraphs: [
      'Tarih & Arkeoloji arşivi; zaman algımızı değiştiren kronolojik karşılaştırmaları, antik mühendislik harikalarını ve müze arşivlerinden çıkan çarpıcı belgeleri bir araya getirir.',
      'Smithsonian, British Museum ve akademik tarih yayınlarından alınan tarihsel bağlamlar her kartın altında anlaşılır özetlerle sunulur.',
    ],
    iconPath: getCategoryMeta('history').iconPath,
    accentColor: getCategoryMeta('history').accentColor,
    categoryIds: ['history'],
    feedCategoryParam: 'history',
    aliases: ['history'],
  },
  {
    slug: 'insan-vucudu',
    kind: 'topic',
    name: 'İnsan Vücudu & Sağlık Bilimi',
    h1: 'İnsan Vücudu Bilgi Kartları ve Anatomi Verileri',
    seoTitle: 'İnsan Vücudu ve Anatomi Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'İnsan beyni, dolaşım sistemi, göz korneası, DNA ve duyular hakkında NIH ve PubMed kaynaklı şaşırtıcı biyolojik gerçekleri tahmin oyunlarıyla keşfedin.',
    introParagraphs: [
      'İnsan Vücudu bölümü; kendi bedenimizde her saniye gerçekleşen hücresel ve fizyolojik mucizeleri ölçülebilir sayılar ve anlaşılır anatomi notlarıyla açıklar.',
      'Yalnızca eğitim ve genel kültür amaçlı sunulan bu kartlar PubMed, NIH ve tıp literatürü referanslarıyla hazırlanır.',
    ],
    iconPath: getCategoryMeta('human_body').iconPath,
    accentColor: getCategoryMeta('human_body').accentColor,
    categoryIds: ['human_body'],
    feedCategoryParam: 'human_body',
    aliases: ['human-body', 'human_body'],
  },
  {
    slug: 'garip-rekorlar',
    kind: 'topic',
    name: 'Garip Rekorlar & Aşırı Uçlar',
    h1: 'Garip Rekorlar & İlginç Doğrulanmış Veriler',
    seoTitle: 'Garip Rekorlar ve İlginç Bilgiler Arşivi | Scrolly',
    seoDescription:
      'Dünyanın en ilginç bilimsel, doğal ve tarihsel rekorlarını gerçek ölçümler, Guinness/akademik kayıtlar ve interaktif tahmin oyunlarıyla keşfedin.',
    introParagraphs: [
      'Garip Rekorlar kategorisi; ilk bakışta inanması güç görünen ama ölçüm aletleri ve resmî kayıtlarla kanıtlanmış uç değerleri derler.',
      'Rekor rakamını doğrudan tahmin ettikten sonra kaydın arkasındaki fiziksel veya tarihsel nedeni derinlemesine okuyabilirsiniz.',
    ],
    iconPath: getCategoryMeta('records').iconPath,
    accentColor: getCategoryMeta('records').accentColor,
    categoryIds: ['records'],
    feedCategoryParam: 'records',
    aliases: ['records', 'weird-records', 'weird_records'],
  },
  {
    slug: 'istatistik',
    kind: 'topic',
    name: 'İstatistik & Olasılık',
    h1: 'İstatistik & Olasılık Paradoksları Kartları',
    seoTitle: 'İstatistik ve Olasılık Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Doğum Günü Paradoksu’ndan Benford Yasası’na, günlük sezgilerimizi şaşırtan matematik ve olasılık gerçeklerini interaktif tahminlerle öğrenin.',
    introParagraphs: [
      'İstatistik & Olasılık kategorisi, insan beyninin olasılık hesaplamalarında neden sıklıkla yanıldığını somut sayılar ve klasik paradokslar üzerinden gösterir.',
      'Önce oranı tahmin edip gerçek matematiksel dağılımla karşılaştırabilir, hemen altında anlaşılır formül ve neden-sonuç özetini bulabilirsiniz.',
    ],
    iconPath: getCategoryMeta('statistics').iconPath,
    accentColor: getCategoryMeta('statistics').accentColor,
    categoryIds: ['statistics'],
    feedCategoryParam: 'statistics',
    aliases: ['statistics'],
  },
  {
    slug: 'psikoloji',
    kind: 'topic',
    name: 'Psikoloji & Biliş',
    h1: 'Psikoloji & Bilişsel Önyargı Bilgi Kartları',
    seoTitle: 'Psikoloji ve Bilişsel Önyargı Bilgi Kartları | Scrolly',
    seoDescription:
      'Dikkat yanılgıları, hafıza mekanizmaları, karar alma süreçleri ve klasik psikoloji deneyleri üzerine kanıta dayalı bilgi kartlarını inceleyin.',
    introParagraphs: [
      'Psikoloji koleksiyonu; beynimizin bilgiyi nasıl filtrelediğini, karar alma kısayollarını ve sosyal psikolojinin temel deneylerini sade bir dille aktarır.',
      'Her kartta araştırma bulgularını günlük hayatla ilişkilendiren örnekler ve hızlı kavrama testleri bulunur.',
    ],
    iconPath: getCategoryMeta('psychology').iconPath,
    accentColor: getCategoryMeta('psychology').accentColor,
    categoryIds: ['psychology'],
    feedCategoryParam: 'psychology',
    aliases: ['psychology'],
  },
  {
    slug: 'teknoloji-yapay-zeka',
    kind: 'topic',
    name: 'Teknoloji & Yapay Zekâ',
    h1: 'Teknoloji & Yapay Zekâ Bilgi Kartları',
    seoTitle: 'Teknoloji ve Yapay Zekâ Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Bilgisayar tarihi, yarı iletkenler, algoritmalar ve modern yapay zekâ sistemleri hakkında çarpıcı teknik gerçekleri tahmin oyunlarıyla keşfedin.',
    introParagraphs: [
      'Teknoloji & Yapay Zekâ arşivi; ilk mikroişlemcilerden modern sinir ağlarına, internet altyapısından bilgi teorisinin kilometre taşlarına uzanan konuları inceler.',
      'Karmaşık mühendislik gerçeklerini herkesin anlayabileceği 1 dakikalık mikro özetlerle keşfedebilirsiniz.',
    ],
    iconPath: getCategoryMeta('tech_ai').iconPath,
    accentColor: getCategoryMeta('tech_ai').accentColor,
    categoryIds: ['tech_ai'],
    feedCategoryParam: 'tech_ai',
    aliases: ['tech-ai', 'tech_ai'],
  },
  {
    slug: 'ekonomi',
    kind: 'topic',
    name: 'Ekonomi & Oyun Teorisi',
    h1: 'Ekonomi & Davranışsal İktisat Kartları',
    seoTitle: 'Ekonomi ve Oyun Teorisi Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Enflasyon tarihinden oyun teorisine, piyasa teşviklerinden makroekonomik paradokslara kadar doğrulanmış ekonomik verileri ve tahmin kartlarını inceleyin.',
    introParagraphs: [
      'Ekonomi kategorisi; kıtlık, teşvik mekanizmaları, fiyat oluşumu ve tarihsel ticaret dönüşümleri hakkındaki çarpıcı gerçekleri somut verilerle açıklar.',
      'Teorik kavramları gerçek tarihsel olaylarla eşleştiren açıklamalarla ekonomik okuryazarlığınızı hızla artırabilirsiniz.',
    ],
    iconPath: getCategoryMeta('economics').iconPath,
    accentColor: getCategoryMeta('economics').accentColor,
    categoryIds: ['economics'],
    feedCategoryParam: 'economics',
    aliases: ['economics'],
  },
  {
    slug: 'sanat-tasarim',
    kind: 'topic',
    name: 'Sanat & Tasarım',
    h1: 'Sanat & Tasarım Tarihi Bilgi Kartları',
    seoTitle: 'Sanat ve Tasarım Tarihi Bilgi Kartları & Quiz | Scrolly',
    seoDescription:
      'Rönesans şaheserlerinden modern tipografiye, renk pigmentlerinin gizeminden mimari tasarım sırlarına uzanan doğrulanmış sanat kartlarını keşfedin.',
    introParagraphs: [
      'Sanat & Tasarım bölümü; ünlü tabloların X-ışını altındaki gizli katmanlarını, pigmentlerin kimyasal hikâyelerini ve zamansız tasarım ilkelerini inceler.',
      'Müze küratörlüğü ve sanat tarihi kaynaklarından derlenen özetlerle görsel kültürünüzü derinleştirin.',
    ],
    iconPath: getCategoryMeta('art_design').iconPath,
    accentColor: getCategoryMeta('art_design').accentColor,
    categoryIds: ['art_design'],
    feedCategoryParam: 'art_design',
    aliases: ['art-design', 'art_design'],
  },
  {
    slug: 'felsefe',
    kind: 'topic',
    name: 'Felsefe & Mantık',
    h1: 'Felsefe & Düşünce Deneyleri Bilgi Kartları',
    seoTitle: 'Felsefe ve Düşünce Deneyleri Bilgi Kartları | Scrolly',
    seoDescription:
      'Theseus’un Gemisi’nden Mağara Alegorisi’ne, mantık paradokslarından etik düşünce deneylerine uzanan doğrulanmış felsefe kartlarını hemen inceleyin.',
    introParagraphs: [
      'Felsefe kategorisi; binlerce yıldır tartışılan kimlik, bilgi, etik ve mantık problemlerini modern örneklerle anlaşılır bir formata dönüştürür.',
      'Kısa sorulara yanıt verip farklı felsefi yaklaşımların temel argümanlarını hemen altında okuyabilirsiniz.',
    ],
    iconPath: getCategoryMeta('philosophy').iconPath,
    accentColor: getCategoryMeta('philosophy').accentColor,
    categoryIds: ['philosophy'],
    feedCategoryParam: 'philosophy',
    aliases: ['philosophy'],
  },
  {
    slug: 'gida-bilimi',
    kind: 'topic',
    name: 'Gıda Bilimi & Mutfak Kimyası',
    h1: 'Gıda Bilimi & Mutfak Kimyası Kartları',
    seoTitle: 'Gıda Bilimi ve Mutfak Kimyası Bilgi Kartları | Scrolly',
    seoDescription:
      'Maillard tepkimesinden balın bozulmama sırrına, kahve kimyasından acı biber ölçeğine kadar şaşırtıcı gıda bilimi gerçeklerini tahminlerle öğrenin.',
    introParagraphs: [
      'Gıda Bilimi koleksiyonu; her gün tükettiğimiz yiyecek ve içeceklerin arkasındaki moleküler kimyayı, fermantasyonu ve duyusal biyolojiyi anlatır.',
      'Bilimsel ölçümlerle tat, koku ve koruma yöntemlerinin neden işe yaradığını eğlenceli bir şekilde keşfedin.',
    ],
    iconPath: getCategoryMeta('food_science').iconPath,
    accentColor: getCategoryMeta('food_science').accentColor,
    categoryIds: ['food_science'],
    feedCategoryParam: 'food_science',
    aliases: ['food-science', 'food_science'],
  },
  {
    slug: 'cografya',
    kind: 'topic',
    name: 'Coğrafya & Dünya Harikaları',
    h1: 'Coğrafya & Yer Bilimleri Bilgi Kartları',
    seoTitle: 'Coğrafya ve Dünya Harikaları Bilgi Kartları | Scrolly',
    seoDescription:
      'Kıta sınırlarından okyanus çukurlarına, saat dilimi anomalilerinden iklim rekorlarına kadar dünya coğrafyasına dair çarpıcı gerçekleri keşfedin.',
    introParagraphs: [
      'Coğrafya arşivi; haritalarda şaşırtıcı görünen sınırları, tektonik levhaların hareketlerini ve yeryüzünün uç noktalarındaki iklim sistemlerini inceler.',
      'Her kartta kesin koordinat ve coğrafi ölçüm değerlerini önce tahmin edip ardından bilimsel bağlamı okuyabilirsiniz.',
    ],
    iconPath: getCategoryMeta('geography').iconPath,
    accentColor: getCategoryMeta('geography').accentColor,
    categoryIds: ['geography'],
    feedCategoryParam: 'geography',
    aliases: ['geography'],
  },
  {
    slug: 'mitoloji',
    kind: 'topic',
    name: 'Mitoloji & Anlatılar',
    h1: 'Dünya Mitolojisi Bilgi Kartları ve Semboller',
    seoTitle: 'Dünya Mitolojisi Bilgi Kartları ve Quizler | Scrolly',
    seoDescription:
      'Yunan, İskandinav, Mısır ve Mezopotamya mitolojilerindeki efsanevi figürlerin kültürel kökenlerini ve tarihsel etkilerini bilgi kartlarıyla keşfedin.',
    introParagraphs: [
      'Mitoloji kategorisi; farklı kültürlerin evreni, doğa olaylarını ve insanlık durumunu açıklamak için ürettiği ortak sembolleri ve hikâyeleri ele alır.',
      'Mitolojik figürlerin günümüz diline, astronomi adlandırmalarına ve sanat eserlerine bıraktığı izleri inceleyebilirsiniz.',
    ],
    iconPath: getCategoryMeta('mythology').iconPath,
    accentColor: getCategoryMeta('mythology').accentColor,
    categoryIds: ['mythology'],
    feedCategoryParam: 'mythology',
    aliases: ['mythology'],
  },
  {
    slug: 'etimoloji',
    kind: 'topic',
    name: 'Etimoloji & Kelime Kökenleri',
    h1: 'Etimoloji & Kelime Kökenleri Bilgi Kartları',
    seoTitle: 'Etimoloji ve Kelime Kökenleri Bilgi Kartları | Scrolly',
    seoDescription:
      'Günlük kelimelerin Antik Yunanca, Latince, Arapça ve Türkçe üzerinden geçirdiği şaşırtıcı anlam yolculuklarını doğrulanmış kartlarla keşfedin.',
    introParagraphs: [
      'Etimoloji koleksiyonu; bugün sıradan görünen sözcüklerin yüzyıllar önce hangi mesleklerden, denizcilik terimlerinden veya kültürlerden doğduğunu ortaya çıkarır.',
      'Kelime tarihini takip ederek hem Türkçe hem İngilizce kelime dağarcığınızı kökten güçlendirebilirsiniz.',
    ],
    iconPath: getCategoryMeta('etymology').iconPath,
    accentColor: getCategoryMeta('etymology').accentColor,
    categoryIds: ['etymology'],
    feedCategoryParam: 'etymology',
    aliases: ['etymology'],
  },
  {
    slug: 'gunluk-fizik',
    kind: 'topic',
    name: 'Günlük Fizik & Doğa Yasaları',
    h1: 'Günlük Fizik Bilgi Kartları ve Olgular',
    seoTitle: 'Günlük Fizik Bilgi Kartları, Deney & Quizler | Scrolly',
    seoDescription:
      'Gündelik hayatta karşılaştığımız ses dalgaları, ışık kırılması, yüzey gerilimi ve termodinamik yasalarını anlaşılır bilgi kartlarıyla keşfedin.',
    introParagraphs: [
      'Günlük Fizik kategorisi; gökyüzünün renginden kahve fincanındaki akustiğe, buzun yüzme özelliğinden statik elektriğe kadar her gün gördüğümüz fizik yasalarını açıklar.',
      'Formül boğuntusu olmadan net mekanizma açıklamaları ve tahmin sorularıyla fizik bilgisini keyifli hâle getirir.',
    ],
    iconPath: getCategoryMeta('everyday_physics').iconPath,
    accentColor: getCategoryMeta('everyday_physics').accentColor,
    categoryIds: ['everyday_physics'],
    feedCategoryParam: 'everyday_physics',
    aliases: ['everyday-physics', 'everyday_physics'],
  },
];

export const MAIN_TURKISH_SUPER_GROUP_SLUGS = [
  'bilim-evren',
  'zihin-toplum',
  'dil-kultur',
  'kelime-laboratuvari',
] as const;

export function findTurkishCategoryHub(
  rawSlug: string
): { hub: TurkishCategoryHub; isCanonicalSlug: boolean } | null {
  let decoded = String(rawSlug || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw string when malformed percent sequence appears
  }
  const clean = decoded.trim().toLowerCase();
  if (!clean) return null;

  const exact = TURKISH_CATEGORY_HUBS.find((hub) => hub.slug === clean);
  if (exact) return { hub: exact, isCanonicalSlug: true };

  const ascii = slugifyTurkishAscii(clean);
  const asciiExact = TURKISH_CATEGORY_HUBS.find((hub) => hub.slug === ascii);
  if (asciiExact) return { hub: asciiExact, isCanonicalSlug: asciiExact.slug === clean };

  const byAlias = TURKISH_CATEGORY_HUBS.find((hub) =>
    hub.aliases.some((alias) => alias.toLowerCase() === clean || slugifyTurkishAscii(alias) === ascii)
  );
  if (byAlias) return { hub: byAlias, isCanonicalSlug: false };

  return null;
}

export function categoryIdToTurkishSlug(categoryId: string): string {
  const clean = String(categoryId || '').trim().toLowerCase();
  if (!clean || clean === 'all') return 'bilim-evren';
  const matched = findTurkishCategoryHub(clean);
  if (matched) return matched.hub.slug;
  if (CATEGORIES.some((cat) => cat.id === clean)) {
    const fallback = TURKISH_CATEGORY_HUBS.find((hub) =>
      hub.categoryIds.includes(clean as CategoryId)
    );
    if (fallback) return fallback.slug;
  }
  return 'bilim';
}

export function getTurkishCategoryHref(categoryIdOrSlug: string): string {
  return `/kategori/${encodeURIComponent(categoryIdToTurkishSlug(categoryIdOrSlug))}`;
}

function stableHash32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildFourOptionWordQuiz(
  card: VocabularyCard,
  allCards: ReadonlyArray<VocabularyCard>
): { options: string[]; correctIndex: number } {
  const correctMeaning = (card.quizOptions?.[card.correctIndex] || card.meaningTr || '').trim();
  const seen = new Set<string>();
  const distractors: string[] = [];

  const pushDistractor = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (norm === correctMeaning.toLowerCase() || seen.has(norm)) return;
    seen.add(norm);
    distractors.push(clean);
  };

  for (const opt of card.quizOptions || []) {
    pushDistractor(opt);
  }

  if (distractors.length < 3 && allCards.length > 0) {
    const seed = stableHash32(card.id || card.word);
    const pool = allCards.filter((item) => item.id !== card.id && item.meaningTr);
    if (pool.length > 0) {
      const stride = 7;
      for (let step = 0; step < pool.length && distractors.length < 3; step += 1) {
        const candidate = pool[(seed + step * stride) % pool.length];
        pushDistractor(candidate?.meaningTr);
      }
    }
  }

  const fallbackPool = [
    'geçici, kısa süreli',
    'belirsiz, yoruma açık',
    'kaçınılmaz, zorunlu',
    'dikkatli, ayrıntıya önem veren',
  ];
  for (const fb of fallbackPool) {
    if (distractors.length >= 3) break;
    pushDistractor(fb);
  }

  const baseOptions = [correctMeaning || 'Temel Anlam', ...distractors.slice(0, 3)];
  const indexed = baseOptions.map((text, idx) => ({
    text,
    isCorrect: idx === 0,
    weight: stableHash32(`${card.id}:${idx}:${text}`),
  }));
  indexed.sort((a, b) => a.weight - b.weight);

  const correctIndex = Math.max(
    0,
    indexed.findIndex((item) => item.isCorrect)
  );
  return {
    options: indexed.map((item) => item.text),
    correctIndex,
  };
}
