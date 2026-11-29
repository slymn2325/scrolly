/* global document, window, navigator, chrome */
(() => {
  'use strict';

  const API_URL = 'https://scrolly.live/api/facts?limit=40';
  const CACHE_KEY = 'scrolly_newtab_cache_v1';
  const LANG_KEY = 'scrolly_newtab_lang_v1';

  const FALLBACK_CARDS = [
    {
      id: 'venus-day-longer-than-year',
      slug: 'venus-day-longer-than-year',
      emoji: '🪐',
      category: 'space',
      sourceUrl: 'https://science.nasa.gov/venus/venus-facts/',
      tr: {
        slug: 'venus-day-longer-than-year',
        title: 'Venüs’te Bir Gün, Bir Yıldan Uzundur',
        factText:
          'Venüs kendi ekseni etrafında ters yönde o kadar yavaş döner ki 1 günü yaklaşık 243 Dünya günü sürer.',
        deepDiveDetail:
          'Güneş çevresindeki yörüngesi 225 Dünya günü olduğu için Venüs’te bir gün bir yıldan daha uzundur.',
        sourceHint: 'NASA Solar System',
        guessChallenge: {
          type: 'slider',
          prompt: 'Venüs’ün kendi eksenindeki bir tam dönüşü kaç Dünya günü sürer?',
          min: 50,
          max: 400,
          step: 1,
          unit: 'gün',
          correctValue: 243,
        },
      },
      en: {
        slug: 'venus-day-longer-than-year',
        title: 'A Day on Venus Is Longer Than Its Year',
        factText:
          'Venus rotates backward so slowly that one sidereal day lasts roughly 243 Earth days.',
        deepDiveDetail:
          'Because Venus orbits the Sun in 225 Earth days, a single rotation takes longer than its entire year.',
        sourceHint: 'NASA Solar System',
        guessChallenge: {
          type: 'slider',
          prompt: 'How many Earth days does one full spin on Venus take?',
          min: 50,
          max: 400,
          step: 1,
          unit: 'days',
          correctValue: 243,
        },
      },
    },
    {
      id: 'ocean-phytoplankton-oxygen',
      slug: 'ocean-phytoplankton-oxygen',
      emoji: '🌿',
      category: 'nature',
      sourceUrl: 'https://oceanservice.noaa.gov/facts/ocean-oxygen.html',
      tr: {
        slug: 'ocean-phytoplankton-oxygen',
        title: 'Dünya Oksijeninin Yarısından Fazlası Okyanustan Gelir',
        factText:
          'Denizel fitoplanktonlar Dünya’daki oksijen üretiminin yaklaşık %70 kadarını sağlar.',
        deepDiveDetail:
          'Mikroskobik okyanus planktonları güneş ışığıyla fotosentez yaparak atmosferdeki oksijenin ana kaynağını oluşturur.',
        sourceHint: 'NOAA Ocean Service',
        guessChallenge: {
          type: 'slider',
          prompt: 'Dünya oksijeninin yüzde kaçı okyanus kaynaklıdır?',
          min: 10,
          max: 95,
          step: 1,
          unit: '%',
          correctValue: 70,
        },
      },
      en: {
        slug: 'ocean-phytoplankton-oxygen',
        title: 'Most of Earth’s Oxygen Comes From the Ocean',
        factText:
          'Marine phytoplankton generate roughly 70% of the oxygen produced on Earth.',
        deepDiveDetail:
          'Microscopic photosynthetic ocean organisms drift across sunlit waters and produce more oxygen than all rainforests.',
        sourceHint: 'NOAA Ocean Service',
        guessChallenge: {
          type: 'slider',
          prompt: 'Roughly what percentage of Earth’s oxygen comes from the ocean?',
          min: 10,
          max: 95,
          step: 1,
          unit: '%',
          correctValue: 70,
        },
      },
    },
  ];

  let currentLang = 'tr';
  let cards = FALLBACK_CARDS.slice();
  let currentIndex = 0;
  let selectedBinaryIdx = null;
  let guessLocked = false;

  const els = {
    langTr: document.getElementById('lang-tr'),
    langEn: document.getElementById('lang-en'),
    openScrolly: document.getElementById('open-scrolly-link'),
    exploreAll: document.getElementById('explore-all-link'),
    category: document.getElementById('card-category'),
    sourceHint: document.getElementById('card-source-hint'),
    title: document.getElementById('card-title'),
    text: document.getElementById('card-text'),
    guessBox: document.getElementById('guess-box'),
    guessPrompt: document.getElementById('guess-prompt'),
    sliderWrap: document.getElementById('slider-wrap'),
    sliderMin: document.getElementById('slider-min'),
    sliderMax: document.getElementById('slider-max'),
    sliderCurrent: document.getElementById('slider-current'),
    slider: document.getElementById('guess-slider'),
    binaryWrap: document.getElementById('binary-wrap'),
    lockBtn: document.getElementById('lock-guess-btn'),
    revealBox: document.getElementById('reveal-box'),
    revealBadge: document.getElementById('reveal-badge'),
    revealAnswer: document.getElementById('reveal-answer'),
    revealDetail: document.getElementById('reveal-detail'),
    sourceLink: document.getElementById('card-source-link'),
    detailLink: document.getElementById('card-detail-link'),
    nextBtn: document.getElementById('next-card-btn'),
  };

  function getStored(key) {
    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([key], (res) => resolve(res ? res[key] : null));
        return;
      }
      try {
        const raw = window.localStorage.getItem(key);
        resolve(raw ? JSON.parse(raw) : null);
      } catch {
        resolve(null);
      }
    });
  }

  function setStored(key, value) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [key]: value });
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage error
    }
  }

  function formatValue(val, unit) {
    return unit ? `${val} ${unit}` : String(val);
  }

  function maskSpoiler(text, challenge) {
    if (!text || !challenge || typeof challenge.correctValue !== 'number') return text;
    const escaped = String(challenge.correctValue).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), '[ ??? ]');
  }

  function updateLanguageChrome() {
    const isTr = currentLang === 'tr';
    document.documentElement.lang = currentLang;
    els.langTr.classList.toggle('is-active', isTr);
    els.langEn.classList.toggle('is-active', !isTr);
    const homeHref = isTr ? 'https://scrolly.live' : 'https://scrolly.live/en';
    els.openScrolly.href = homeHref;
    els.exploreAll.href = homeHref;
    els.exploreAll.textContent = isTr ? 'Scrolly.live’da Keşfet →' : 'Explore on Scrolly.live →';
    els.nextBtn.textContent = isTr ? 'Sonraki Bilgi ↻' : 'Next Fact ↻';
    els.lockBtn.textContent = isTr ? 'Tahmini Kilitle' : 'Lock Guess';
    els.sourceLink.textContent = isTr ? 'Birincil Kaynak' : 'Primary Source';
    els.detailLink.textContent = isTr ? "Scrolly'de Aç →" : 'Open on Scrolly →';
  }

  function renderCard() {
    const card = cards[currentIndex] || FALLBACK_CARDS[0];
    const localized = card[currentLang] || card.en || card.tr;
    const challenge = localized.guessChallenge || {
      type: 'slider',
      prompt: localized.title,
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      correctValue: 50,
    };

    guessLocked = false;
    selectedBinaryIdx = null;
    els.revealBox.hidden = true;
    els.guessBox.hidden = false;

    const emoji = card.emoji || '✨';
    els.category.textContent = `${emoji} ${String(card.category || 'fact').replace(/_/g, ' ')}`;
    els.sourceHint.textContent = localized.sourceHint || localized.sourceName || 'Scrolly';
    els.title.textContent = localized.title;
    els.text.textContent = maskSpoiler(localized.factText, challenge);
    els.guessPrompt.textContent = challenge.prompt || localized.title;

    if (challenge.type === 'binary' && Array.isArray(challenge.options)) {
      els.sliderWrap.hidden = true;
      els.binaryWrap.hidden = false;
      els.binaryWrap.textContent = '';
      challenge.options.forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'binary-opt';
        btn.textContent = optText;
        btn.addEventListener('click', () => {
          selectedBinaryIdx = idx;
          Array.from(els.binaryWrap.children).forEach((child, cIdx) => {
            child.classList.toggle('is-selected', cIdx === idx);
          });
        });
        els.binaryWrap.appendChild(btn);
      });
    } else {
      els.sliderWrap.hidden = false;
      els.binaryWrap.hidden = true;
      const min = Number.isFinite(challenge.min) ? challenge.min : 0;
      const max = Number.isFinite(challenge.max) ? challenge.max : 100;
      const step = Number.isFinite(challenge.step) && challenge.step > 0 ? challenge.step : 1;
      const mid = Math.round(((min + max) / 2) / step) * step;
      els.slider.min = String(min);
      els.slider.max = String(max);
      els.slider.step = String(step);
      els.slider.value = String(mid);
      els.sliderMin.textContent = formatValue(min, challenge.unit);
      els.sliderMax.textContent = formatValue(max, challenge.unit);
      els.sliderCurrent.textContent = formatValue(mid, challenge.unit);
    }

    const slug = card.slug || localized.slug || card.id;
    const detailHref =
      currentLang === 'en'
        ? `https://scrolly.live/en/fact/${encodeURIComponent(slug)}`
        : `https://scrolly.live/fact/${encodeURIComponent(slug)}`;
    const safeSrc = localized.sourceUrl || card.sourceUrl;
    els.detailLink.href = detailHref;
    els.sourceLink.href =
      typeof safeSrc === 'string' && /^https:\/\//i.test(safeSrc) ? safeSrc : detailHref;
  }

  function handleLockGuess() {
    if (guessLocked) return;
    const card = cards[currentIndex] || FALLBACK_CARDS[0];
    const localized = card[currentLang] || card.en || card.tr;
    const challenge = localized.guessChallenge;
    const isTr = currentLang === 'tr';
    if (!challenge) return;

    guessLocked = true;
    els.text.textContent = localized.factText;

    let accuracy;
    let answerLabel;

    if (challenge.type === 'binary' && Array.isArray(challenge.options)) {
      const correctIdx = Number(challenge.correctOptionIndex ?? 0);
      const isHit = selectedBinaryIdx === correctIdx;
      accuracy = isHit ? 100 : 0;
      answerLabel = challenge.options[correctIdx] || '';
    } else {
      const min = Number(challenge.min ?? 0);
      const max = Number(challenge.max ?? 100);
      const val = Number(els.slider.value);
      const target = Number(challenge.correctValue ?? 50);
      const span = Math.max(1, max - min);
      accuracy = Math.max(0, Math.min(100, Math.round((1 - Math.abs(val - target) / span) * 100)));
      answerLabel = formatValue(target, challenge.unit);
    }

    els.revealBadge.textContent = isTr ? `İsabet: %${accuracy}` : `Accuracy: ${accuracy}%`;
    els.revealAnswer.textContent = isTr
      ? `Gerçek Değer: ${answerLabel}`
      : `Actual Answer: ${answerLabel}`;
    els.revealDetail.textContent = localized.deepDiveDetail || localized.factText;
    els.guessBox.hidden = true;
    els.revealBox.hidden = false;
  }

  async function refreshFromScrollyApi() {
    try {
      const res = await fetch(API_URL, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.facts)) return;
      const sliderFirst = data.facts.filter(
        (f) => f && f.tr && f.en && f.tr.guessChallenge && f.tr.guessChallenge.type === 'slider'
      );
      const usable = sliderFirst.length >= 5 ? sliderFirst : data.facts.filter((f) => f && f.tr && f.en);
      if (usable.length > 0) {
        cards = usable;
        setStored(CACHE_KEY, { savedAt: Date.now(), facts: usable.slice(0, 40) });
      }
    } catch {
      // Stay cleanly on cached or fallback deck
    }
  }

  async function init() {
    const [savedLang, savedCache] = await Promise.all([
      getStored(LANG_KEY),
      getStored(CACHE_KEY),
    ]);

    if (savedLang === 'en' || savedLang === 'tr') {
      currentLang = savedLang;
    } else if (navigator.language && !navigator.language.toLowerCase().startsWith('tr')) {
      currentLang = 'en';
    }

    if (savedCache && Array.isArray(savedCache.facts) && savedCache.facts.length > 0) {
      cards = savedCache.facts;
    }

    currentIndex = Math.floor(Math.random() * cards.length);
    updateLanguageChrome();
    renderCard();
    void refreshFromScrollyApi();
  }

  els.slider.addEventListener('input', () => {
    const card = cards[currentIndex] || FALLBACK_CARDS[0];
    const localized = card[currentLang] || card.en || card.tr;
    const unit = localized.guessChallenge ? localized.guessChallenge.unit : '';
    els.sliderCurrent.textContent = formatValue(els.slider.value, unit);
  });

  els.lockBtn.addEventListener('click', handleLockGuess);

  els.nextBtn.addEventListener('click', () => {
    currentIndex = (currentIndex + 1) % cards.length;
    renderCard();
  });

  els.langTr.addEventListener('click', () => {
    currentLang = 'tr';
    setStored(LANG_KEY, 'tr');
    updateLanguageChrome();
    renderCard();
  });

  els.langEn.addEventListener('click', () => {
    currentLang = 'en';
    setStored(LANG_KEY, 'en');
    updateLanguageChrome();
    renderCard();
  });

  void init();
})();
