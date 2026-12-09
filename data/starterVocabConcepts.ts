import {
  ENABLED_LANG_CODES,
  type EnabledLanguageCode,
} from '@/lib/languages';
import type { VocabPartOfSpeech, VocabularyCard } from '@/types/vocabulary';

export interface ConceptLocaleEntry {
  word: string;
  phonetic: string;
  /** Required for languages with `needsRomanization: true` (`ja`, `ko`, `ar`, `ru`, `zh`). */
  romanization?: string;
  example: string;
  synonyms?: string[];
}

export interface StarterVocabConcept {
  conceptId: string;
  partOfSpeech: VocabPartOfSpeech;
  cefrLevel: 'A1' | 'A2';
  definitionEn: string;
  gifQuery: string;
  locales: Record<EnabledLanguageCode, ConceptLocaleEntry>;
}

export const STARTER_VOCAB_CONCEPTS: readonly StarterVocabConcept[] = [
  {
    conceptId: 'water',
    partOfSpeech: 'isim',
    cefrLevel: 'A1',
    definitionEn: 'A clear liquid essential for all forms of life, drinking, and washing.',
    gifQuery: 'fresh clear drinking water glass',
    locales: {
      tr: {
        word: 'su',
        phonetic: '/su/',
        example: 'Sabahları uyanınca bir bardak soğuk su içerim.',
        synonyms: ['içme suyu'],
      },
      en: {
        word: 'water',
        phonetic: '/ˈwɔː.tər/',
        example: 'I drink a glass of cold water every morning.',
        synonyms: ['H2O', 'freshwater'],
      },
      es: {
        word: 'agua',
        phonetic: '/ˈa.ɣwa/',
        example: 'Bebo un vaso de agua fría cada mañana.',
        synonyms: ['agua potable'],
      },
      de: {
        word: 'Wasser',
        phonetic: '/ˈvas.ɐ/',
        example: 'Ich trinke jeden Morgen ein Glas kaltes Wasser.',
        synonyms: ['Trinkwasser'],
      },
      fr: {
        word: 'eau',
        phonetic: '/o/',
        example: "Je bois un verre d'eau fraîche chaque matin.",
        synonyms: ['eau potable'],
      },
      it: {
        word: 'acqua',
        phonetic: '/ˈak.kwa/',
        example: "Bevo un bicchiere d'acqua fresca ogni mattina.",
        synonyms: ['acqua potabile'],
      },
      pt: {
        word: 'água',
        phonetic: '/ˈa.ɡwɐ/',
        example: 'Eu bebo um copo de água gelada todas as manhãs.',
        synonyms: ['água potável'],
      },
      ja: {
        word: '水',
        phonetic: '/mi.zɯ/',
        romanization: 'mizu',
        example: '毎朝冷たい水をコップ一杯飲みます。',
        synonyms: ['お水 (omizu)'],
      },
      ko: {
        word: '물',
        phonetic: '/mul/',
        romanization: 'mul',
        example: '나는 매일 아침 시원한 물 한 잔을 마신다.',
        synonyms: ['생수 (saengsu)'],
      },
      ar: {
        word: 'ماء',
        phonetic: '/maːʔ/',
        romanization: 'maa',
        example: 'أشرب كوباً من الماء البارد كل صباح.',
        synonyms: ['مياه (miyah)'],
      },
      ru: {
        word: 'вода',
        phonetic: '/vɐˈda/',
        romanization: 'voda',
        example: 'Каждое утро я выпиваю стакан холодной воды.',
        synonyms: ['питьевая вода'],
      },
      zh: {
        word: '水',
        phonetic: '/ʂweɪ˨˩˦/',
        romanization: 'shui',
        example: '我每天早上都会喝一杯凉水。',
        synonyms: ['饮用水 (yǐnyòngshuǐ)'],
      },
    },
  },
  {
    conceptId: 'book',
    partOfSpeech: 'isim',
    cefrLevel: 'A1',
    definitionEn: 'A written or printed work consisting of pages bound together for reading.',
    gifQuery: 'open book cozy reading desk',
    locales: {
      tr: {
        word: 'kitap',
        phonetic: '/ciˈtap/',
        example: 'Yatmadan önce her gece on sayfa kitap okurum.',
        synonyms: ['eser', 'roman'],
      },
      en: {
        word: 'book',
        phonetic: '/bʊk/',
        example: 'I read ten pages of a book before going to sleep.',
        synonyms: ['volume', 'novel'],
      },
      es: {
        word: 'libro',
        phonetic: '/ˈli.βɾo/',
        example: 'Leo diez páginas de un libro antes de dormir.',
        synonyms: ['obra', 'volumen'],
      },
      de: {
        word: 'Buch',
        phonetic: '/buːx/',
        example: 'Ich lese jeden Abend zehn Seiten in einem Buch.',
        synonyms: ['Werk', 'Band'],
      },
      fr: {
        word: 'livre',
        phonetic: '/livʁ/',
        example: 'Je lis dix pages de ce livre avant de dormir.',
        synonyms: ['ouvrage', 'roman'],
      },
      it: {
        word: 'libro',
        phonetic: '/ˈli.bro/',
        example: 'Leggo dieci pagine di un libro prima di dormire.',
        synonyms: ['volume', 'testo'],
      },
      pt: {
        word: 'livro',
        phonetic: '/ˈli.vɾu/',
        example: 'Eu leio dez páginas de um livro antes de dormir.',
        synonyms: ['obra', 'volume'],
      },
      ja: {
        word: '本',
        phonetic: '/hoɴ/',
        romanization: 'hon',
        example: '寝る前に毎晩本を十ページ読みます。',
        synonyms: ['書物 (shomotsu)'],
      },
      ko: {
        word: '책',
        phonetic: '/tɕʰɛk/',
        romanization: 'chaek',
        example: '나는 자기 전에 매일 책 열 쪽을 읽는다.',
        synonyms: ['도서 (doseo)'],
      },
      ar: {
        word: 'كتاب',
        phonetic: '/kiˈtaːb/',
        romanization: 'kitab',
        example: 'أقرأ عشر صفحات من كتاب قبل النوم.',
        synonyms: ['مؤلَّف (muallaf)'],
      },
      ru: {
        word: 'книга',
        phonetic: '/ˈknʲi.ɡə/',
        romanization: 'kniga',
        example: 'Перед сном я читаю десять страниц интересной книги.',
        synonyms: ['издание', 'том'],
      },
      zh: {
        word: '书',
        phonetic: '/ʂu˥/',
        romanization: 'shu',
        example: '我每天睡觉前都会读十页书。',
        synonyms: ['书籍 (shūjí)'],
      },
    },
  },
  {
    conceptId: 'house',
    partOfSpeech: 'isim',
    cefrLevel: 'A1',
    definitionEn: 'A building where people live as a home.',
    gifQuery: 'warm cozy house garden',
    locales: {
      tr: {
        word: 'ev',
        phonetic: '/ev/',
        example: 'Küçük bahçeli bu ev çok güneş alıyor.',
        synonyms: ['konut', 'yuva'],
      },
      en: {
        word: 'house',
        phonetic: '/haʊs/',
        example: 'This small house with a garden gets lots of sunlight.',
        synonyms: ['home', 'residence'],
      },
      es: {
        word: 'casa',
        phonetic: '/ˈka.sa/',
        example: 'Esta casa pequeña con jardín recibe mucha luz.',
        synonyms: ['hogar', 'vivienda'],
      },
      de: {
        word: 'Haus',
        phonetic: '/haʊ̯s/',
        example: 'Dieses kleine Haus mit Garten bekommt viel Sonne.',
        synonyms: ['Zuhause', 'Wohnhaus'],
      },
      fr: {
        word: 'maison',
        phonetic: '/mɛ.zɔ̃/',
        example: 'Cette petite maison avec jardin est très lumineuse.',
        synonyms: ['foyer', 'demeure'],
      },
      it: {
        word: 'casa',
        phonetic: '/ˈka.za/',
        example: 'Questa piccola casa con giardino è molto soleggiata.',
        synonyms: ['abitazione', 'dimora'],
      },
      pt: {
        word: 'casa',
        phonetic: '/ˈka.zɐ/',
        example: 'Esta casa pequena com jardim recebe bastante sol.',
        synonyms: ['lar', 'residência'],
      },
      ja: {
        word: '家',
        phonetic: '/i.e/',
        romanization: 'ie',
        example: '庭のあるこの小さな家は日当たりがとてもいいです。',
        synonyms: ['うち (uchi)'],
      },
      ko: {
        word: '집',
        phonetic: '/tɕip/',
        romanization: 'jip',
        example: '작은 정원이 있는 이 집은 햇볕이 잘 든다.',
        synonyms: ['주택 (jutaek)'],
      },
      ar: {
        word: 'بيت',
        phonetic: '/bajt/',
        romanization: 'bayt',
        example: 'هذا البيت الصغير ذو الحديقة مشمس جداً.',
        synonyms: ['منزل (manzil)'],
      },
      ru: {
        word: 'дом',
        phonetic: '/dom/',
        romanization: 'dom',
        example: 'Этот небольшой дом с садом очень светлый.',
        synonyms: ['жилище'],
      },
      zh: {
        word: '房子',
        phonetic: '/fɑŋ˧˥ tsɨ/',
        romanization: 'fangzi',
        example: '这栋带小花园的房子阳光很充足。',
        synonyms: ['家 (jiā)'],
      },
    },
  },
  {
    conceptId: 'friend',
    partOfSpeech: 'isim',
    cefrLevel: 'A1',
    definitionEn: 'A person whom you know well, trust, and enjoy spending time with.',
    gifQuery: 'two friends laughing coffee',
    locales: {
      tr: {
        word: 'arkadaş',
        phonetic: '/aɾ.kaˈdaʃ/',
        example: 'En yakın arkadaşım ile hafta sonu kahve içeceğiz.',
        synonyms: ['dost'],
      },
      en: {
        word: 'friend',
        phonetic: '/frend/',
        example: 'I am meeting my best friend for coffee this weekend.',
        synonyms: ['companion', 'pal'],
      },
      es: {
        word: 'amigo',
        phonetic: '/aˈmi.ɣo/',
        example: 'Voy a tomar un café con mi mejor amigo este fin de semana.',
        synonyms: ['compañero'],
      },
      de: {
        word: 'Freund',
        phonetic: '/fʁɔʏ̯nt/',
        example: 'Am Wochenende treffe ich meinen besten Freund auf einen Kaffee.',
        synonyms: ['Kamerad'],
      },
      fr: {
        word: 'ami',
        phonetic: '/a.mi/',
        example: 'Je retrouve mon meilleur ami pour un café ce week-end.',
        synonyms: ['copain', 'camarade'],
      },
      it: {
        word: 'amico',
        phonetic: '/aˈmi.ko/',
        example: 'Questo fine settimana prendo un caffè con il mio migliore amico.',
        synonyms: ['compagno'],
      },
      pt: {
        word: 'amigo',
        phonetic: '/aˈmi.ɡu/',
        example: 'Vou tomar um café com meu melhor amigo neste fim de semana.',
        synonyms: ['companheiro'],
      },
      ja: {
        word: '友達',
        phonetic: '/to.mo.da.tɕi/',
        romanization: 'tomodachi',
        example: '週末に一番の友達とコーヒーを飲みます。',
        synonyms: ['友人 (yūjin)'],
      },
      ko: {
        word: '친구',
        phonetic: '/tɕʰin.ɡu/',
        romanization: 'chingu',
        example: '이번 주말에 가장 친한 친구와 커피를 마실 것이다.',
        synonyms: ['벗 (beot)'],
      },
      ar: {
        word: 'صديق',
        phonetic: '/sˤaˈdiːq/',
        romanization: 'sadiq',
        example: 'سألتقي بأفضل صديق لي لتناول القهوة في نهاية الأسبوع.',
        synonyms: ['رفيق (rafiq)'],
      },
      ru: {
        word: 'друг',
        phonetic: '/druk/',
        romanization: 'drug',
        example: 'В выходные я встречусь с лучшим другом за чашкой кофе.',
        synonyms: ['товарищ', 'приятель'],
      },
      zh: {
        word: '朋友',
        phonetic: '/pʰəŋ˧˥ joʊ/',
        romanization: 'pengyou',
        example: '这个周末我要和最好的朋友一起喝咖啡。',
        synonyms: ['好友 (hǎoyǒu)'],
      },
    },
  },
  {
    conceptId: 'eat',
    partOfSpeech: 'fiil',
    cefrLevel: 'A1',
    definitionEn: 'To put food into the mouth, chew it, and swallow it for nourishment.',
    gifQuery: 'family eating fresh meal table',
    locales: {
      tr: {
        word: 'yemek',
        phonetic: '/jeˈmec/',
        example: 'Her gün saat birde birlikte öğle yemeği yeriz.',
        synonyms: ['beslenmek'],
      },
      en: {
        word: 'eat',
        phonetic: '/iːt/',
        example: 'We eat lunch together every day at one o’clock.',
        synonyms: ['dine', 'consume'],
      },
      es: {
        word: 'comer',
        phonetic: '/koˈmeɾ/',
        example: 'Solemos comer juntos todos los días a la una.',
        synonyms: ['alimentarse'],
      },
      de: {
        word: 'essen',
        phonetic: '/ˈɛs.n̩/',
        example: 'Wir essen jeden Tag um ein Uhr zusammen zu Mittag.',
        synonyms: ['speisen'],
      },
      fr: {
        word: 'manger',
        phonetic: '/mɑ̃.ʒe/',
        example: 'Nous aimons manger ensemble chaque jour à treize heures.',
        synonyms: ['déjeuner'],
      },
      it: {
        word: 'mangiare',
        phonetic: '/manˈdʒa.re/',
        example: 'Ci piace mangiare insieme ogni giorno all’una.',
        synonyms: ['pranzare'],
      },
      pt: {
        word: 'comer',
        phonetic: '/koˈmeʁ/',
        example: 'Gostamos de comer juntos todos os dias à uma hora.',
        synonyms: ['almoçar'],
      },
      ja: {
        word: '食べる',
        phonetic: '/ta.be.ɾɯ/',
        romanization: 'taberu',
        example: '毎日一時頃にみんなで昼ごはんを食べます。',
        synonyms: ['いただく (itadaku)'],
      },
      ko: {
        word: '먹다',
        phonetic: '/mʌk.t͈a/',
        romanization: 'meokda',
        example: '우리는 매일 한 시에 함께 점심을 먹는다.',
        synonyms: ['식사하다 (siksahada)'],
      },
      ar: {
        word: 'يأكل',
        phonetic: '/ˈjaʔ.kul/',
        romanization: 'yakul',
        example: 'نحب أن نأكل الغداء معاً كل يوم في الواحدة.',
        synonyms: ['يتناول (yatanawal)'],
      },
      ru: {
        word: 'есть',
        phonetic: '/jesʲtʲ/',
        romanization: 'yest',
        example: 'Каждый день в час дня мы любим есть обед вместе.',
        synonyms: ['кушать'],
      },
      zh: {
        word: '吃',
        phonetic: '/ʈʂʰɻ̩˥/',
        romanization: 'chi',
        example: '我们每天下午一点一起吃午饭。',
        synonyms: ['用餐 (yòngcān)'],
      },
    },
  },
  {
    conceptId: 'big',
    partOfSpeech: 'sıfat',
    cefrLevel: 'A1',
    definitionEn: 'Of considerable size, extent, or importance; large.',
    gifQuery: 'big green park trees city',
    locales: {
      tr: {
        word: 'büyük',
        phonetic: '/byˈjyc/',
        example: 'Şehrin merkezinde çok büyük bir park var.',
        synonyms: ['iri', 'geniş'],
      },
      en: {
        word: 'big',
        phonetic: '/bɪɡ/',
        example: 'There is a very big park in the center of the city.',
        synonyms: ['large', 'huge'],
      },
      es: {
        word: 'grande',
        phonetic: '/ˈɡɾan.de/',
        example: 'Hay un parque muy grande en el centro de la ciudad.',
        synonyms: ['amplio', 'enorme'],
      },
      de: {
        word: 'groß',
        phonetic: '/ɡʁoːs/',
        example: 'Im Zentrum der Stadt gibt es einen sehr großen Park.',
        synonyms: ['weit', 'riesig'],
      },
      fr: {
        word: 'grand',
        phonetic: '/ɡʁɑ̃/',
        example: 'Il y a un très grand parc au centre de la ville.',
        synonyms: ['vaste', 'immense'],
      },
      it: {
        word: 'grande',
        phonetic: '/ˈɡran.de/',
        example: 'C’è un parco molto grande nel centro della città.',
        synonyms: ['ampio', 'vasto'],
      },
      pt: {
        word: 'grande',
        phonetic: '/ˈɡɾɐ̃.dʒi/',
        example: 'Há um parque muito grande no centro da cidade.',
        synonyms: ['amplo', 'enorme'],
      },
      ja: {
        word: '大きい',
        phonetic: '/oː.kiː/',
        romanization: 'ookii',
        example: '街の中心にとても大きい公園があります。',
        synonyms: ['広い (hiroi)'],
      },
      ko: {
        word: '크다',
        phonetic: '/kʰɯ.da/',
        romanization: 'keuda',
        example: '도시 중심에는 아주 큰 공원이 있다.',
        synonyms: ['거대하다 (geodaehada)'],
      },
      ar: {
        word: 'كبير',
        phonetic: '/kaˈbiːr/',
        romanization: 'kabir',
        example: 'توجد حديقة كبيرة جداً في وسط المدينة.',
        synonyms: ['ضخم (dakhm)'],
      },
      ru: {
        word: 'большой',
        phonetic: '/bɐlʲˈʂoj/',
        romanization: 'bolshoy',
        example: 'В центре города есть очень большой парк.',
        synonyms: ['крупный', 'огромный'],
      },
      zh: {
        word: '大',
        phonetic: '/ta˥˩/',
        romanization: 'da',
        example: '市中心有一个很大的公园。',
        synonyms: ['宽大 (kuāndà)'],
      },
    },
  },
  {
    conceptId: 'journey',
    partOfSpeech: 'isim',
    cefrLevel: 'A2',
    definitionEn: 'An act of traveling from one place to another, especially over a long distance.',
    gifQuery: 'scenic train journey mountains window',
    locales: {
      tr: {
        word: 'yolculuk',
        phonetic: '/joɫ.dʒuˈɫuk/',
        example: 'Dağlardan geçen tren yolculuğu üç saat sürdü.',
        synonyms: ['seyahat', 'gezi'],
      },
      en: {
        word: 'journey',
        phonetic: '/ˈdʒɜːr.ni/',
        example: 'The train journey through the mountains took three hours.',
        synonyms: ['trip', 'voyage'],
      },
      es: {
        word: 'viaje',
        phonetic: '/ˈbja.xe/',
        example: 'El viaje en tren por las montañas duró tres horas.',
        synonyms: ['trayecto', 'recorrido'],
      },
      de: {
        word: 'Reise',
        phonetic: '/ˈʁaɪ̯.zə/',
        example: 'Die Reise mit dem Zug durch die Berge dauerte drei Stunden.',
        synonyms: ['Fahrt', 'Tour'],
      },
      fr: {
        word: 'voyage',
        phonetic: '/vwa.jaʒ/',
        example: 'Le voyage en train à travers les montagnes a duré trois heures.',
        synonyms: ['trajet', 'périple'],
      },
      it: {
        word: 'viaggio',
        phonetic: '/ˈvjad.dʒo/',
        example: 'Il viaggio in treno tra le montagne è durato tre ore.',
        synonyms: ['percorso', 'traversata'],
      },
      pt: {
        word: 'viagem',
        phonetic: '/viˈa.ʒẽj/',
        example: 'A viagem de trem pelas montanhas durou três horas.',
        synonyms: ['trajeto', 'percurso'],
      },
      ja: {
        word: '旅',
        phonetic: '/ta.bi/',
        romanization: 'tabi',
        example: '山を越える電車の旅は三時間かかりました。',
        synonyms: ['旅行 (ryokō)'],
      },
      ko: {
        word: '여행',
        phonetic: '/jʌ.ɦɛŋ/',
        romanization: 'yeohaeng',
        example: '산을 지나는 기차 여행은 세 시간이 걸렸다.',
        synonyms: ['여정 (yeojeong)'],
      },
      ar: {
        word: 'رحلة',
        phonetic: '/ˈriħ.la/',
        romanization: 'rihla',
        example: 'استغرقت رحلة القطار عبر الجبال ثلاث ساعات.',
        synonyms: ['سفر (safar)'],
      },
      ru: {
        word: 'путешествие',
        phonetic: '/pʊ.tʲɪˈʂɛ.stvʲɪ.jə/',
        romanization: 'puteshestviye',
        example: 'Путешествие на поезде через горы заняло три часа.',
        synonyms: ['поездка'],
      },
      zh: {
        word: '旅程',
        phonetic: '/ly˨˩˦ tʂʰəŋ˧˥/',
        romanization: 'lucheng',
        example: '穿越群山的火车旅程花了三个小时。',
        synonyms: ['旅行 (lǚxíng)'],
      },
    },
  },
  {
    conceptId: 'weather',
    partOfSpeech: 'isim',
    cefrLevel: 'A2',
    definitionEn: 'The state of the atmosphere at a particular time and place, including sun, rain, or wind.',
    gifQuery: 'sunny blue sky clouds weather',
    locales: {
      tr: {
        word: 'hava durumu',
        phonetic: '/haˈva du.ɾuˈmu/',
        example: 'Yürüyüşe çıkmadan önce hava durumunu kontrol ettik.',
        synonyms: ['iklim', 'hava'],
      },
      en: {
        word: 'weather',
        phonetic: '/ˈweð.ər/',
        example: 'We checked the weather before leaving for our hike.',
        synonyms: ['climate', 'forecast'],
      },
      es: {
        word: 'clima',
        phonetic: '/ˈkli.ma/',
        example: 'Revisamos el clima antes de salir a caminar.',
        synonyms: ['tiempo'],
      },
      de: {
        word: 'Wetter',
        phonetic: '/ˈvɛt.ɐ/',
        example: 'Wir haben vor der Wanderung das Wetter geprüft.',
        synonyms: ['Witterung'],
      },
      fr: {
        word: 'météo',
        phonetic: '/me.te.o/',
        example: 'Nous avons vérifié la météo avant de partir en randonnée.',
        synonyms: ['temps'],
      },
      it: {
        word: 'meteo',
        phonetic: '/ˈmɛ.te.o/',
        example: 'Abbiamo controllato il meteo prima di partire per la camminata.',
        synonyms: ['tempo'],
      },
      pt: {
        word: 'clima',
        phonetic: '/ˈkli.mɐ/',
        example: 'Verificamos o clima antes de sair para a trilha.',
        synonyms: ['tempo'],
      },
      ja: {
        word: '天気',
        phonetic: '/teɴ.ki/',
        romanization: 'tenki',
        example: 'ハイキングに出かける前に天気を確認しました。',
        synonyms: ['天候 (tenkō)'],
      },
      ko: {
        word: '날씨',
        phonetic: '/nal.s͈i/',
        romanization: 'nalssi',
        example: '우리는 등산을 떠나기 전에 날씨를 확인했다.',
        synonyms: ['기후 (gihu)'],
      },
      ar: {
        word: 'طقس',
        phonetic: '/tˤaqs/',
        romanization: 'taqs',
        example: 'تحققنا من الطقس قبل الخروج في نزهتنا.',
        synonyms: ['جو (jaww)'],
      },
      ru: {
        word: 'погода',
        phonetic: '/pɐˈɡo.də/',
        romanization: 'pogoda',
        example: 'Перед прогулкой мы проверили погоду.',
        synonyms: ['климат'],
      },
      zh: {
        word: '天气',
        phonetic: '/tʰjɛn˥ tɕʰi˥˩/',
        romanization: 'tianqi',
        example: '去徒步之前我们查了一下天气。',
        synonyms: ['气候 (qìhòu)'],
      },
    },
  },
  {
    conceptId: 'bridge',
    partOfSpeech: 'isim',
    cefrLevel: 'A2',
    definitionEn: 'A structure built to span a river, road, or valley so people or vehicles can cross.',
    gifQuery: 'stone bridge over calm river sunset',
    locales: {
      tr: {
        word: 'köprü',
        phonetic: '/cøpˈɾy/',
        example: 'Eski taş köprü nehrin iki yakasını birbirine bağlıyor.',
        synonyms: ['geçit'],
      },
      en: {
        word: 'bridge',
        phonetic: '/brɪdʒ/',
        example: 'The old stone bridge connects both sides of the river.',
        synonyms: ['overpass', 'viaduct'],
      },
      es: {
        word: 'puente',
        phonetic: '/ˈpwen.te/',
        example: 'El viejo puente de piedra conecta ambos lados del río.',
        synonyms: ['pasarela'],
      },
      de: {
        word: 'Brücke',
        phonetic: '/ˈbʁʏk.ə/',
        example: 'Die alte Steinbrücke verbindet beide Seiten des Flusses.',
        synonyms: ['Übergang'],
      },
      fr: {
        word: 'pont',
        phonetic: '/pɔ̃/',
        example: 'Le vieux pont de pierre relie les deux rives de la rivière.',
        synonyms: ['passerelle'],
      },
      it: {
        word: 'ponte',
        phonetic: '/ˈpon.te/',
        example: 'Il vecchio ponte di pietra collega entrambe le rive del fiume.',
        synonyms: ['passerella'],
      },
      pt: {
        word: 'ponte',
        phonetic: '/ˈpõ.tʃi/',
        example: 'A antiga ponte de pedra liga os dois lados do rio.',
        synonyms: ['passarela'],
      },
      ja: {
        word: '橋',
        phonetic: '/ha.ɕi/',
        romanization: 'hashi',
        example: '古い石の橋が川の両岸を結んでいます。',
        synonyms: ['鉄橋 (tekkyō)'],
      },
      ko: {
        word: '다리',
        phonetic: '/ta.ɾi/',
        romanization: 'dari',
        example: '오래된 돌다리가 강의 양쪽을 연결하고 있다.',
        synonyms: ['교량 (gyoryang)'],
      },
      ar: {
        word: 'جسر',
        phonetic: '/dʒisr/',
        romanization: 'jisr',
        example: 'يربط الجسر الحجري القديم بين ضفتي النهر.',
        synonyms: ['قنطرة (qantara)'],
      },
      ru: {
        word: 'мост',
        phonetic: '/most/',
        romanization: 'most',
        example: 'Старый каменный мост соединяет оба берега реки.',
        synonyms: ['переправа'],
      },
      zh: {
        word: '桥',
        phonetic: '/tɕʰjɑʊ˧˥/',
        romanization: 'qiao',
        example: '这座古老的石桥连接着河流两岸。',
        synonyms: ['桥梁 (qiáoliáng)'],
      },
    },
  },
  {
    conceptId: 'market',
    partOfSpeech: 'isim',
    cefrLevel: 'A2',
    definitionEn: 'An open area or building where people gather to buy and sell fresh food and goods.',
    gifQuery: 'colorful local farmers market fresh fruit',
    locales: {
      tr: {
        word: 'pazar',
        phonetic: '/paˈzaɾ/',
        example: 'Cumartesi sabahları mahalle pazarından taze meyve alırız.',
        synonyms: ['çarşı'],
      },
      en: {
        word: 'market',
        phonetic: '/ˈmɑːr.kɪt/',
        example: 'We buy fresh fruit at the neighborhood market on Saturday mornings.',
        synonyms: ['bazaar', 'marketplace'],
      },
      es: {
        word: 'mercado',
        phonetic: '/meɾˈka.ðo/',
        example: 'Compramos fruta fresca en el mercado del barrio los sábados.',
        synonyms: ['plaza'],
      },
      de: {
        word: 'Markt',
        phonetic: '/maʁkt/',
        example: 'Samstagmorgens kaufen wir frisches Obst auf dem Markt.',
        synonyms: ['Wochenmarkt'],
      },
      fr: {
        word: 'marché',
        phonetic: '/maʁ.ʃe/',
        example: 'Le samedi matin, nous achetons des fruits frais au marché.',
        synonyms: ['halle'],
      },
      it: {
        word: 'mercato',
        phonetic: '/merˈka.to/',
        example: 'Il sabato mattina compriamo frutta fresca al mercato di quartiere.',
        synonyms: ['bazar'],
      },
      pt: {
        word: 'mercado',
        phonetic: '/meʁˈka.du/',
        example: 'Compramos frutas frescas no mercado do bairro aos sábados.',
        synonyms: ['feira'],
      },
      ja: {
        word: '市場',
        phonetic: '/i.tɕi.ba/',
        romanization: 'ichiba',
        example: '土曜日の朝、近所の市場で新鮮な果物を買います。',
        synonyms: ['マーケット (māketto)'],
      },
      ko: {
        word: '시장',
        phonetic: '/ɕi.dʑaŋ/',
        romanization: 'sijang',
        example: '토요일 아침마다 동네 시장에서 신선한 과일을 산다.',
        synonyms: ['장터 (jangteo)'],
      },
      ar: {
        word: 'سوق',
        phonetic: '/suːq/',
        romanization: 'suq',
        example: 'نشتري الفواكه الطازجة من سوق الحي صباح كل سبت.',
        synonyms: ['متجر (matjar)'],
      },
      ru: {
        word: 'рынок',
        phonetic: '/ˈrɨ.nək/',
        romanization: 'rynok',
        example: 'По субботам мы покупаем свежие фрукты на местном рынке.',
        synonyms: ['базар'],
      },
      zh: {
        word: '市场',
        phonetic: '/ʂɻ̩˥˩ tʂʰɑŋ˨˩˦/',
        romanization: 'shichang',
        example: '每周六早上我们都会去附近的市场买新鲜水果。',
        synonyms: ['集市 (jíshì)'],
      },
    },
  },
  {
    conceptId: 'remember',
    partOfSpeech: 'fiil',
    cefrLevel: 'A2',
    definitionEn: 'To keep a fact, name, or experience in your mind and bring it back when needed.',
    gifQuery: 'person writing notebook memory lightbulb',
    locales: {
      tr: {
        word: 'hatırlamak',
        phonetic: '/ha.tɯɾ.ɫaˈmak/',
        example: 'Yeni kelimeleri hatırlamak için kısa örnek cümleler kurarım.',
        synonyms: ['anımsamak'],
      },
      en: {
        word: 'remember',
        phonetic: '/rɪˈmem.bər/',
        example: 'I write short example sentences to remember new words.',
        synonyms: ['recall', 'recollect'],
      },
      es: {
        word: 'recordar',
        phonetic: '/re.koɾˈðaɾ/',
        example: 'Escribo frases cortas para recordar palabras nuevas.',
        synonyms: ['acordarse'],
      },
      de: {
        word: 'erinnern',
        phonetic: '/ɛɐ̯ˈʔɪn.ɐn/',
        example: 'Ich schreibe kurze Sätze, um mich an neue Wörter zu erinnern.',
        synonyms: ['merken'],
      },
      fr: {
        word: 'se souvenir',
        phonetic: '/sə suv.niʁ/',
        example: 'J’écris de courtes phrases pour me souvenir des nouveaux mots.',
        synonyms: ['retenir', 'se rappeler'],
      },
      it: {
        word: 'ricordare',
        phonetic: '/ri.korˈda.re/',
        example: 'Scrivo brevi frasi di esempio per ricordare le parole nuove.',
        synonyms: ['rammentare'],
      },
      pt: {
        word: 'lembrar',
        phonetic: '/lẽˈbɾaʁ/',
        example: 'Escrevo frases curtas para lembrar palavras novas.',
        synonyms: ['recordar'],
      },
      ja: {
        word: '覚える',
        phonetic: '/o.bo.e.ɾɯ/',
        romanization: 'oboeru',
        example: '新しい単語を覚えるために短い例文を書きます。',
        synonyms: ['思い出す (omoidasu)'],
      },
      ko: {
        word: '기억하다',
        phonetic: '/ki.ʌk.ʰa.da/',
        romanization: 'gieokhada',
        example: '새 단어를 기억하기 위해 짧은 예문을 적는다.',
        synonyms: ['외우다 (oeuda)'],
      },
      ar: {
        word: 'يتذكر',
        phonetic: '/ja.taˈðak.kar/',
        romanization: 'yatadhakkar',
        example: 'أكتب جملاً قصيرة لأتذكر الكلمات الجديدة بسهولة.',
        synonyms: ['يستذكر (yastadhkar)'],
      },
      ru: {
        word: 'помнить',
        phonetic: '/ˈpom.nʲɪtʲ/',
        romanization: 'pomnit',
        example: 'Я пишу короткие примеры, чтобы лучше помнить новые слова.',
        synonyms: ['вспоминать'],
      },
      zh: {
        word: '记住',
        phonetic: '/tɕi˥˩ tʂu˥˩/',
        romanization: 'jizhu',
        example: '我写简短的例句来帮助自己记住新单词。',
        synonyms: ['记得 (jìde)'],
      },
    },
  },
  {
    conceptId: 'quiet',
    partOfSpeech: 'sıfat',
    cefrLevel: 'A2',
    definitionEn: 'Making very little or no noise; calm and peaceful.',
    gifQuery: 'quiet library warm lamp calm reading',
    locales: {
      tr: {
        word: 'sessiz',
        phonetic: '/sesˈsiz/',
        example: 'Kütüphanenin üst katı ders çalışmak için çok sessiz.',
        synonyms: ['sakin', 'huzurlu'],
      },
      en: {
        word: 'quiet',
        phonetic: '/ˈkwaɪ.ət/',
        example: 'The upper floor of the library is very quiet for studying.',
        synonyms: ['calm', 'peaceful'],
      },
      es: {
        word: 'tranquilo',
        phonetic: '/tɾaŋˈki.lo/',
        example: 'El piso superior de la biblioteca es muy tranquilo para estudiar.',
        synonyms: ['silencioso', 'calmado'],
      },
      de: {
        word: 'ruhig',
        phonetic: '/ˈʁuː.ɪç/',
        example: 'Das obere Stockwerk der Bibliothek ist sehr ruhig zum Lernen.',
        synonyms: ['still', 'leise'],
      },
      fr: {
        word: 'calme',
        phonetic: '/kalm/',
        example: 'L’étage supérieur de la bibliothèque est très calme pour étudier.',
        synonyms: ['silencieux', 'paisible'],
      },
      it: {
        word: 'silenzioso',
        phonetic: '/si.lenˈtsjo.zo/',
        example: 'Il piano superiore della biblioteca è molto silenzioso per studiare.',
        synonyms: ['tranquillo', 'calmo'],
      },
      pt: {
        word: 'silencioso',
        phonetic: '/si.lẽ.siˈo.zu/',
        example: 'O andar superior da biblioteca é muito silencioso para estudar.',
        synonyms: ['calmo', 'tranquilo'],
      },
      ja: {
        word: '静か',
        phonetic: '/ɕi.zɯ.ka/',
        romanization: 'shizuka',
        example: '図書館の上の階は勉強するのにとても静かです。',
        synonyms: ['穏やか (odayaka)'],
      },
      ko: {
        word: '조용하다',
        phonetic: '/tɕo.joŋ.ɦa.da/',
        romanization: 'joyonghada',
        example: '도서관 위층은 공부하기에 아주 조용하다.',
        synonyms: ['고요하다 (goyohada)'],
      },
      ar: {
        word: 'هادئ',
        phonetic: '/ˈhaː.diʔ/',
        romanization: 'hadi',
        example: 'الطابق العلوي في المكتبة هادئ جداً للدراسة.',
        synonyms: ['ساكن (sakin)'],
      },
      ru: {
        word: 'тихий',
        phonetic: '/ˈtʲi.xʲɪj/',
        romanization: 'tikhiy',
        example: 'Верхний этаж библиотеки очень тихий и удобный для учёбы.',
        synonyms: ['спокойный'],
      },
      zh: {
        word: '安静',
        phonetic: '/an˥ tɕiŋ˥˩/',
        romanization: 'anjing',
        example: '图书馆楼上非常安静，很适合学习。',
        synonyms: ['宁静 (níngjìng)'],
      },
    },
  },
];

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export interface ProjectedStarterCard {
  conceptId: string;
  pair: string;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  card: VocabularyCard;
}

/**
 * Projects all canonical A1/A2 starter concepts into a specific ordered
 * `nativeLang-targetLang` pair with deterministic 3-option native-language quizzes.
 */
export function projectStarterVocabCardsForPair(
  nativeLang: EnabledLanguageCode,
  targetLang: EnabledLanguageCode
): ProjectedStarterCard[] {
  if (nativeLang === targetLang) return [];
  const pair = `${nativeLang}-${targetLang}`;

  return STARTER_VOCAB_CONCEPTS.map((concept, idx) => {
    const target = concept.locales[targetLang];
    const native = concept.locales[nativeLang];

    // Pick 2 deterministic distractors from other concepts in the same native language
    const samePos = STARTER_VOCAB_CONCEPTS.filter(
      (c) => c.conceptId !== concept.conceptId && c.partOfSpeech === concept.partOfSpeech
    );
    const diffPos = STARTER_VOCAB_CONCEPTS.filter(
      (c) => c.conceptId !== concept.conceptId && c.partOfSpeech !== concept.partOfSpeech
    );
    const pool = [...samePos, ...diffPos];
    const distractors: string[] = [];
    const offset = stableHash(`${pair}:${concept.conceptId}`) % Math.max(1, pool.length);
    for (let step = 0; step < pool.length && distractors.length < 2; step += 1) {
      const candidate = pool[(offset + step) % pool.length];
      const meaning = candidate.locales[nativeLang].word;
      if (
        meaning.toLowerCase() !== native.word.toLowerCase() &&
        !distractors.some((d) => d.toLowerCase() === meaning.toLowerCase())
      ) {
        distractors.push(meaning);
      }
    }

    const rawOptions: [string, string, string] = [
      native.word,
      distractors[0] ?? '—',
      distractors[1] ?? '—',
    ];
    const correctIndex = ((idx + stableHash(`${pair}:${concept.conceptId}`)) % 3) as 0 | 1 | 2;
    const quizOptions: [string, string, string] = [...rawOptions] as [string, string, string];
    if (correctIndex !== 0) {
      const tmp = quizOptions[0];
      quizOptions[0] = quizOptions[correctIndex];
      quizOptions[correctIndex] = tmp;
    }

    const card: VocabularyCard = {
      id: `starter-${pair}-${concept.conceptId}`,
      category: 'vocabulary',
      word: target.word,
      phonetic: target.phonetic,
      ...(target.romanization ? { romanization: target.romanization } : {}),
      partOfSpeech: concept.partOfSpeech,
      cefrLevel: concept.cefrLevel,
      synonyms: target.synonyms,
      meaningTr: native.word,
      definitionEn: concept.definitionEn,
      exampleEn: target.example,
      exampleTr: native.example,
      quizOptions,
      correctIndex,
      targetLang,
      nativeLang,
      examTags: [`CEFR ${concept.cefrLevel}`, 'Starter Core'],
      gifQuery: concept.gifQuery,
    };

    return {
      conceptId: concept.conceptId,
      pair,
      nativeLang,
      targetLang,
      card,
    };
  });
}

/**
 * Projects the canonical A1/A2 starter catalog across all 132 ordered
 * Wave-1 enabled language pairs (`12 × 11`).
 */
export function getAllStarterVocabProjectedCards(): ProjectedStarterCard[] {
  const all: ProjectedStarterCard[] = [];
  for (const nativeLang of ENABLED_LANG_CODES) {
    for (const targetLang of ENABLED_LANG_CODES) {
      if (nativeLang === targetLang) continue;
      all.push(...projectStarterVocabCardsForPair(nativeLang, targetLang));
    }
  }
  return all;
}
