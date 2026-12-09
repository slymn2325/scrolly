#!/usr/bin/env node
/**
 * Live / staging SEO & GEO audit script for Scrolly (https://scrolly.live).
 *
 * Usage:
 *   node scripts/seoAudit.mjs
 *   node scripts/seoAudit.mjs --base-url=http://127.0.0.1:3199
 */

const CANONICAL_ORIGIN = 'https://scrolly.live';
const CANONICAL_URL = new URL(CANONICAL_ORIGIN);
const BOT_UA =
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const TIMEOUT_MS = 20000;

function resolveBaseUrl() {
  const arg = process.argv.find((item) => item.startsWith('--base-url='));
  const raw = arg
    ? arg.slice('--base-url='.length)
    : process.env.SEO_AUDIT_BASE_URL || CANONICAL_ORIGIN;
  return raw.replace(/\/+$/, '');
}

const BASE_URL = resolveBaseUrl();
const results = [];

function record(section, check, status, detail) {
  results.push({ section, check, status, detail });
  const tag =
    status === 'PASS' ? '[PASS]' : status === 'WARN' ? '[WARN]' : '[FAIL]';
  console.log(`${tag} [${section}] ${check} — ${detail}`);
}

function mapTargetUrl(urlOrPath) {
  if (/^https?:\/\//i.test(urlOrPath)) {
    try {
      const parsed = new URL(urlOrPath);
      if (parsed.origin === CANONICAL_URL.origin) {
        return new URL(`${parsed.pathname}${parsed.search}`, BASE_URL).toString();
      }
    } catch {
      return urlOrPath;
    }
    return urlOrPath;
  }
  const normalizedPath = urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`;
  return new URL(normalizedPath, BASE_URL).toString();
}

async function fetchUrl(urlOrPath, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const target = mapTargetUrl(urlOrPath);
  try {
    const response = await fetch(target, {
      method: opts.method || 'GET',
      redirect: opts.redirect || 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': BOT_UA,
        ...(opts.headers || {}),
      },
    });
    let text = '';
    if (!opts.skipBody) {
      text = await response.text();
    } else {
      await response.arrayBuffer().catch(() => {});
    }
    const headers = Object.fromEntries(response.headers.entries());
    return {
      ok: true,
      url: target,
      status: response.status,
      headers,
      text,
    };
  } catch (error) {
    return {
      ok: false,
      url: target,
      status: 0,
      headers: {},
      text: '',
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

const NAMED_HTML_ENTITIES = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

function decodeHtmlEntities(input) {
  if (!input) return '';
  return input.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|apos|lt|gt|nbsp));/gi,
    (match, hex, dec, named) => {
      if (hex) {
        const code = Number.parseInt(hex, 16);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (dec) {
        const code = Number.parseInt(dec, 10);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (named) {
        return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? match;
      }
      return match;
    }
  );
}

function getAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = re.exec(tag);
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? '') : '';
}

function parseMetaAndLinks(html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = decodeHtmlEntities((titleMatch?.[1] || '').trim());

  let description = '';
  let robotsMeta = '';
  let ogImage = '';
  let twitterCard = '';

  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const name = getAttr(tag, 'name').toLowerCase();
    const property = getAttr(tag, 'property').toLowerCase();
    const content = getAttr(tag, 'content').trim();
    if (name === 'description' && !description) description = content;
    if (name === 'robots') robotsMeta = `${robotsMeta} ${content}`.trim();
    if (property === 'og:image' && !ogImage) ogImage = content;
    if (name === 'twitter:card' && !twitterCard) twitterCard = content;
  }

  let canonical = '';
  const hreflangs = {};
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = getAttr(tag, 'rel').toLowerCase().split(/\s+/);
    const href = getAttr(tag, 'href').trim();
    if (rel.includes('canonical') && href && !canonical) {
      canonical = href;
    }
    if (rel.includes('alternate') && href) {
      const hl = getAttr(tag, 'hrefLang') || getAttr(tag, 'hreflang');
      if (hl) {
        hreflangs[hl.toLowerCase()] = href;
      }
    }
  }

  const jsonLdBlocks = [];
  const jsonLdErrors = [];
  for (const match of html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    try {
      jsonLdBlocks.push(JSON.parse(match[1]));
    } catch (error) {
      jsonLdErrors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    title,
    description,
    robotsMeta,
    canonical,
    hreflangs,
    ogImage,
    twitterCard,
    jsonLdBlocks,
    jsonLdErrors,
  };
}

function flattenJsonLdNodes(blocks) {
  const nodes = [];
  const visit = (item) => {
    if (!item || typeof item !== 'object') return;
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (Array.isArray(item['@graph'])) {
      item['@graph'].forEach(visit);
    }
    if (item['@type']) {
      nodes.push(item);
    }
  };
  blocks.forEach(visit);
  return nodes;
}

function nodeHasType(node, expectedType) {
  const types = Array.isArray(node?.['@type'])
    ? node['@type']
    : node?.['@type']
      ? [node['@type']]
      : [];
  return types.includes(expectedType);
}

function normalizeUrlForCompare(url) {
  return url === CANONICAL_ORIGIN ? `${CANONICAL_ORIGIN}/` : url;
}

function parseCspDirectives(cspHeader) {
  const map = new Map();
  for (const rawDirective of (cspHeader || '').split(';')) {
    const trimmed = rawDirective.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    const name = parts[0].toLowerCase();
    map.set(name, new Set(parts.slice(1)));
  }
  return map;
}

function shuffleFisherYates(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function validateLengthMetric(section, label, text, minLen, maxLen, hardMax = 75) {
  const len = text.length;
  if (!len) {
    record(section, label, 'FAIL', 'Missing value (0 chars)');
    return;
  }
  if (len >= minLen && len <= maxLen) {
    record(section, label, 'PASS', `${len} chars (${minLen}–${maxLen})`);
    return;
  }
  if (label.includes('title') && len > hardMax) {
    record(section, label, 'FAIL', `${len} chars exceeds hard max ${hardMax}: "${text}"`);
    return;
  }
  record(
    section,
    label,
    'WARN',
    `${len} chars (expected ${minLen}–${maxLen}): "${text}"`
  );
}

async function runAudit() {
  console.log(`\nScrolly SEO + GEO Audit Target: ${BASE_URL}`);
  console.log(`Canonical Origin: ${CANONICAL_ORIGIN}\n`);

  const pageCache = new Map();
  async function getCachedPage(path) {
    if (!pageCache.has(path)) {
      pageCache.set(path, await fetchUrl(path));
    }
    return pageCache.get(path);
  }

  // 0) Microsoft Clarity & CSP Verification
  const homeRes = await getCachedPage('/');
  if (!homeRes.ok || homeRes.status !== 200) {
    record(
      'Clarity & CSP',
      'Homepage HTML for Clarity check',
      'FAIL',
      `status=${homeRes.status} ${homeRes.error || ''}`
    );
  } else {
    const clarityIdMatch = homeRes.text.includes('zh55547w0a');
    const clarityTagMatch =
      homeRes.text.includes('ms-clarity') && homeRes.text.includes('clarity.ms/tag/');
    if (clarityIdMatch && clarityTagMatch) {
      record(
        'Clarity & CSP',
        'Microsoft Clarity script (zh55547w0a)',
        'PASS',
        'ms-clarity & clarity.ms/tag/zh55547w0a present in HTML'
      );
    } else {
      record(
        'Clarity & CSP',
        'Microsoft Clarity script (zh55547w0a)',
        'FAIL',
        `ms-clarity=${homeRes.text.includes('ms-clarity')}, clarity.ms=${homeRes.text.includes('clarity.ms')}, zh55547w0a=${clarityIdMatch}`
      );
    }

    const csp = parseCspDirectives(homeRes.headers['content-security-policy'] || '');
    const requiredCsp = [
      ['script-src', 'https://www.clarity.ms'],
      ['script-src', 'https://scripts.clarity.ms'],
      ['connect-src', 'https://*.clarity.ms'],
      ['connect-src', 'https://c.bing.com'],
      ['img-src', 'https://*.clarity.ms'],
      ['img-src', 'https://c.bing.com'],
    ];
    const missingCsp = requiredCsp
      .filter(([dir, origin]) => !(csp.get(dir)?.has(origin)))
      .map(([dir, origin]) => `${dir}:${origin}`);
    if (missingCsp.length === 0) {
      record(
        'Clarity & CSP',
        'CSP Clarity directives',
        'PASS',
        'script-src, connect-src, img-src include all Clarity/Bing origins'
      );
    } else {
      record(
        'Clarity & CSP',
        'CSP Clarity directives',
        'FAIL',
        `Missing: ${missingCsp.join(', ')}`
      );
    }
  }

  // 1) Core Endpoints (200 OK & Header - NO NOARCHIVE/NOCACHE)
  const corePaths = [
    '/',
    '/en',
    '/collections/space-mysteries',
    '/learn/tr-es/sobremesa',
    '/about',
    '/contact',
    '/privacy',
    '/terms',
    '/robots.txt',
    '/sitemap.xml',
    '/sitemap-facts.xml',
    '/sitemap-learn.xml',
    '/sitemap-categories.xml',
    '/sitemap-collections.xml',
    '/llms.txt',
    '/llms-full.txt',
  ];

  for (const path of corePaths) {
    const res = await getCachedPage(path);
    const xRobots = res.headers['x-robots-tag'] || '';
    const parsed = path.endsWith('.txt') || path.endsWith('.xml') ? null : parseMetaAndLinks(res.text);
    const metaRobots = parsed?.robotsMeta || '';
    const hasBlockedArchive = /noarchive|nocache/i.test(`${xRobots} ${metaRobots}`);

    if (!res.ok || res.status !== 200) {
      record(
        'Core Endpoints',
        `GET ${path}`,
        'FAIL',
        `Expected 200, got ${res.status} ${res.headers.location || res.error || ''}`
      );
    } else if (hasBlockedArchive) {
      record(
        'Core Endpoints',
        `GET ${path}`,
        'FAIL',
        `200 OK but NOARCHIVE/NOCACHE found (X-Robots-Tag="${xRobots}", meta="${metaRobots}")`
      );
    } else {
      record(
        'Core Endpoints',
        `GET ${path}`,
        'PASS',
        `200 OK, no NOARCHIVE/NOCACHE (${res.text.length} bytes)`
      );
    }
  }

  // Verify /daily renders standalone SSR page (200 OK, no NOARCHIVE/NOCACHE)
  {
    const dailyRes = await getCachedPage('/daily');
    const xRobots = dailyRes.headers['x-robots-tag'] || '';
    const parsed = dailyRes.ok ? parseMetaAndLinks(dailyRes.text) : null;
    const metaRobots = parsed?.robotsMeta || '';
    const hasBlockedArchive = /noarchive|nocache/i.test(`${xRobots} ${metaRobots}`);
    if (dailyRes.ok && dailyRes.status === 200 && !hasBlockedArchive) {
      record(
        'Core Endpoints',
        'GET /daily',
        'PASS',
        `200 OK standalone SSR, no NOARCHIVE/NOCACHE (${dailyRes.text.length} bytes)`
      );
    } else {
      record(
        'Core Endpoints',
        'GET /daily',
        'FAIL',
        `Expected 200 OK without NOARCHIVE/NOCACHE, got ${dailyRes.status} ${dailyRes.headers.location || dailyRes.error || ''}`
      );
    }
  }

  // Verify robots.txt references master sitemap + all 4 segmented sitemaps + AI crawlers + private disallows
  const robotsRes = await getCachedPage('/robots.txt');
  const expectedSitemaps = [
    '/sitemap.xml',
    '/sitemap-facts.xml',
    '/sitemap-learn.xml',
    '/sitemap-categories.xml',
    '/sitemap-collections.xml',
  ];
  const missingRobotsSitemaps = expectedSitemaps.filter((s) => !robotsRes.text.includes(s));
  const requiredRobotsBots = [
    'Googlebot',
    'Bingbot',
    'OAI-SearchBot',
    'GPTBot',
    'PerplexityBot',
    'ClaudeBot',
    'Applebot',
  ];
  const missingRobotsBots = requiredRobotsBots.filter((bot) => !robotsRes.text.includes(bot));
  const requiredDisallows = ['/api/auth/', '/api/profile/', '/studio/edit/'];
  const missingDisallows = requiredDisallows.filter((p) => !robotsRes.text.includes(p));

  if (
    robotsRes.ok &&
    robotsRes.status === 200 &&
    missingRobotsSitemaps.length === 0 &&
    missingRobotsBots.length === 0 &&
    missingDisallows.length === 0
  ) {
    record(
      'Sitemap',
      'robots.txt crawlers, disallows & sitemaps',
      'PASS',
      'Lists all 7 search/AI bots, private disallows, /sitemap.xml and 4 segmented sitemaps'
    );
  } else {
    record(
      'Sitemap',
      'robots.txt crawlers, disallows & sitemaps',
      'FAIL',
      `missingSitemaps=[${missingRobotsSitemaps.join(', ')}], missingBots=[${missingRobotsBots.join(', ')}], missingDisallows=[${missingDisallows.join(', ')}]`
    );
  }

  // Parse Sitemap URLs for Sections 2, 3, 4
  const sitemapRes = await getCachedPage('/sitemap.xml');
  const sitemapLocs = [
    ...sitemapRes.text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi),
  ].map((m) => decodeHtmlEntities(m[1].trim()));
  const uniqueSitemapLocs = [...new Set(sitemapLocs)];
  const canonicalFactSlug = (u, prefix) => {
    try {
      const parsed = new URL(u);
      if (parsed.origin === CANONICAL_URL.origin && parsed.pathname.startsWith(prefix)) {
        return parsed.pathname.slice(prefix.length);
      }
    } catch {
      return null;
    }
    return null;
  };
  const trFactLocs = uniqueSitemapLocs.filter(
    (u) => canonicalFactSlug(u, '/kart/') !== null || canonicalFactSlug(u, '/fact/') !== null
  );
  const trFactSet = new Set(trFactLocs);
  const enFactSet = new Set(
    uniqueSitemapLocs.filter((u) => canonicalFactSlug(u, '/en/fact/') !== null)
  );
  const pairedFacts = [];
  for (const urlBlock of sitemapRes.text.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const block = urlBlock[1];
    const locMatch = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(block);
    if (!locMatch) continue;
    const loc = decodeHtmlEntities(locMatch[1].trim());
    const enSlug = canonicalFactSlug(loc, '/en/fact/');
    if (!enSlug) continue;
    let trHref = '';
    for (const linkMatch of block.matchAll(/<xhtml:link\b[^>]*>/gi)) {
      const tag = linkMatch[0];
      if (getAttr(tag, 'hreflang').toLowerCase() === 'tr') {
        trHref = getAttr(tag, 'href').trim();
        break;
      }
    }
    if (trHref && trFactSet.has(trHref)) {
      const trPath = new URL(trHref).pathname;
      pairedFacts.push({ enSlug, trPath, enPath: `/en/fact/${enSlug}` });
    } else if (trFactSet.has(`${CANONICAL_ORIGIN}/fact/${enSlug}`)) {
      pairedFacts.push({ enSlug, trPath: `/fact/${enSlug}`, enPath: `/en/fact/${enSlug}` });
    }
  }

  const factPairsToCheck = pairedFacts.slice(0, 2);

  if (factPairsToCheck.length < 2) {
    record(
      'Sitemap',
      'Bilingual fact URLs',
      'FAIL',
      `Found only ${factPairsToCheck.length} paired TR/EN fact URLs in sitemap.xml`
    );
  } else {
    record(
      'Sitemap',
      'Bilingual fact URLs',
      'PASS',
      `${uniqueSitemapLocs.length} total URLs, ${trFactLocs.length} TR facts, ${enFactSet.size} EN facts`
    );
  }

  // Segmented XML sitemaps verification
  const extractXmlLocs = (xmlText) =>
    [...xmlText.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((m) =>
      decodeHtmlEntities(m[1].trim())
    );
  const segmentedChecks = [
    {
      path: '/sitemap-facts.xml',
      assertFn: (locs) => locs.length >= trFactLocs.length + enFactSet.size,
      desc: `Facts XML matches canonical TR+EN facts`,
    },
    {
      path: '/sitemap-learn.xml',
      assertFn: (locs) =>
        locs.some((u) => u.endsWith('/learn/tr-es/sobremesa')) &&
        locs.some((u) => u.endsWith('/learn/de-ja/komorebi')),
      desc: `Learn XML includes multilingual showcase cards`,
    },
    {
      path: '/sitemap-categories.xml',
      assertFn: (locs) =>
        locs.some((u) => u.endsWith('/category/space')) &&
        locs.some((u) => u.endsWith('/en/category/space')),
      desc: `Categories XML includes TR/EN topic archives`,
    },
    {
      path: '/sitemap-collections.xml',
      assertFn: (locs) =>
        [
          'space-mysteries',
          'mind-illusions',
          'everyday-physics',
          'word-origins',
          'human-body-secrets',
        ].every((slug) => locs.some((u) => u.endsWith(`/collections/${slug}`))),
      desc: `Collections XML includes all 5 thematic collections`,
    },
  ];
  for (const seg of segmentedChecks) {
    const res = await getCachedPage(seg.path);
    const ct = res.headers['content-type'] || '';
    const locs = extractXmlLocs(res.text);
    if (res.ok && res.status === 200 && ct.includes('xml') && locs.length > 0 && seg.assertFn(locs)) {
      record('Sitemap', `${seg.path} (${locs.length} URLs)`, 'PASS', `${ct} — ${seg.desc}`);
    } else {
      record(
        'Sitemap',
        `${seg.path}`,
        'FAIL',
        `status=${res.status}, ct="${ct}", locs=${locs.length}`
      );
    }
  }

  // 2) Multilingual SEO (canonical, hreflang, title 50-60, description 140-155)
  const ogImagesToCheck = new Set();
  const parsedCache = new Map();

  async function inspectSeoPage(path, expectedCanonical) {
    const res = await getCachedPage(path);
    if (!res.ok || res.status !== 200) {
      record('Multilingual SEO', `Load ${path}`, 'FAIL', `status=${res.status}`);
      return null;
    }
    const parsed = parseMetaAndLinks(res.text);
    parsedCache.set(path, parsed);

    if (parsed.ogImage) ogImagesToCheck.add(parsed.ogImage);

    if (parsed.twitterCard === 'summary_large_image') {
      record('OG & Favicon', `twitter:card on ${path}`, 'PASS', parsed.twitterCard);
    } else {
      record(
        'OG & Favicon',
        `twitter:card on ${path}`,
        parsed.twitterCard ? 'WARN' : 'FAIL',
        `got "${parsed.twitterCard}"`
      );
    }

    const gotCanon = normalizeUrlForCompare(parsed.canonical);
    const expCanon = normalizeUrlForCompare(expectedCanonical);
    if (gotCanon === expCanon) {
      record('Multilingual SEO', `canonical ${path}`, 'PASS', parsed.canonical);
    } else {
      record(
        'Multilingual SEO',
        `canonical ${path}`,
        'FAIL',
        `expected "${expectedCanonical}", got "${parsed.canonical}"`
      );
    }

    validateLengthMetric('Multilingual SEO', `title ${path}`, parsed.title, 50, 60);
    validateLengthMetric(
      'Multilingual SEO',
      `description ${path}`,
      parsed.description,
      140,
      155
    );
    return parsed;
  }

  const bilingualPairs = [
    {
      label: 'Home',
      trPath: '/',
      enPath: '/en',
      trHreflang: CANONICAL_ORIGIN,
      enHreflang: `${CANONICAL_ORIGIN}/en`,
      xDefault: CANONICAL_ORIGIN,
    },
    {
      label: 'Category space',
      trPath: '/kategori/uzay',
      enPath: '/en/category/space',
      trHreflang: `${CANONICAL_ORIGIN}/kategori/uzay`,
      enHreflang: `${CANONICAL_ORIGIN}/en/category/space`,
      xDefault: `${CANONICAL_ORIGIN}/kategori/uzay`,
    },
    {
      label: 'Category records',
      trPath: '/kategori/garip-rekorlar',
      enPath: '/en/category/records',
      trHreflang: `${CANONICAL_ORIGIN}/kategori/garip-rekorlar`,
      enHreflang: `${CANONICAL_ORIGIN}/en/category/records`,
      xDefault: `${CANONICAL_ORIGIN}/kategori/garip-rekorlar`,
    },
    ...factPairsToCheck.map((pair, idx) => ({
      label: `Fact #${idx + 1} (${pair.enSlug})`,
      trPath: pair.trPath,
      enPath: pair.enPath,
      trHreflang: `${CANONICAL_ORIGIN}${pair.trPath}`,
      enHreflang: `${CANONICAL_ORIGIN}${pair.enPath}`,
      xDefault: `${CANONICAL_ORIGIN}${pair.trPath}`,
    })),
  ];

  for (const pair of bilingualPairs) {
    const trMeta = await inspectSeoPage(pair.trPath, pair.trHreflang);
    const enMeta = await inspectSeoPage(pair.enPath, pair.enHreflang);

    if (trMeta && enMeta) {
      const trHl = trMeta.hreflangs;
      const enHl = enMeta.hreflangs;
      const reciprocalOk =
        normalizeUrlForCompare(trHl.tr || '') === normalizeUrlForCompare(pair.trHreflang) &&
        normalizeUrlForCompare(trHl.en || '') === normalizeUrlForCompare(pair.enHreflang) &&
        normalizeUrlForCompare(trHl['x-default'] || '') ===
          normalizeUrlForCompare(pair.xDefault) &&
        normalizeUrlForCompare(enHl.tr || '') === normalizeUrlForCompare(pair.trHreflang) &&
        normalizeUrlForCompare(enHl.en || '') === normalizeUrlForCompare(pair.enHreflang) &&
        normalizeUrlForCompare(enHl['x-default'] || '') ===
          normalizeUrlForCompare(pair.xDefault);

      if (reciprocalOk) {
        record(
          'Multilingual SEO',
          `Reciprocal hreflang (${pair.label})`,
          'PASS',
          `tr=${trHl.tr}, en=${trHl.en}, x-default=${trHl['x-default']}`
        );
      } else {
        record(
          'Multilingual SEO',
          `Reciprocal hreflang (${pair.label})`,
          'FAIL',
          `TR=${JSON.stringify(trHl)} vs EN=${JSON.stringify(enHl)}`
        );
      }
    }
  }

  // Trust pages metadata checks (canonical + title + description + hreflang presence)
  for (const trustPath of ['/about', '/contact', '/privacy', '/terms']) {
    const meta = await inspectSeoPage(trustPath, `${CANONICAL_ORIGIN}${trustPath}`);
    if (meta) {
      const hl = meta.hreflangs;
      const hasAll = Boolean(hl.tr && hl.en && hl['x-default']);
      record(
        'Multilingual SEO',
        `hreflang tags ${trustPath}`,
        hasAll ? 'PASS' : 'FAIL',
        JSON.stringify(hl)
      );
    }
  }

  // Programmatic Routes: /collections/*, /learn/*
  const newProgrammaticRoutes = [
    '/collections/space-mysteries',
    '/learn/tr-es/sobremesa',
    '/learn/de-ja/komorebi',
  ];
  for (const routePath of newProgrammaticRoutes) {
    const parsedRoute = await inspectSeoPage(routePath, `${CANONICAL_ORIGIN}${routePath}`);
    if (routePath.startsWith('/learn/') && parsedRoute) {
      const hlKeys = Object.keys(parsedRoute.hreflangs || {});
      const hasXDefault = Boolean(parsedRoute.hreflangs?.['x-default']);
      if (hasXDefault && hlKeys.length >= 2) {
        record(
          'Multilingual SEO',
          `Learn hreflang (${routePath})`,
          'PASS',
          JSON.stringify(parsedRoute.hreflangs)
        );
      } else {
        record(
          'Multilingual SEO',
          `Learn hreflang (${routePath})`,
          'FAIL',
          `Missing hreflang/x-default: ${JSON.stringify(parsedRoute.hreflangs)}`
        );
      }
    }
  }

  // Active-language hreflang consistency & thin-content / invalid-lang route guards
  const ACTIVE_LANG_CODES = new Set([
    'tr',
    'en',
    'es',
    'de',
    'fr',
    'it',
    'pt',
    'ja',
    'ko',
    'ar',
    'ru',
    'zh',
  ]);
  let hreflangCodesValid = true;
  const invalidLangCodesFound = [];
  for (const [, parsed] of parsedCache.entries()) {
    for (const hlCode of Object.keys(parsed.hreflangs || {})) {
      if (hlCode === 'x-default') continue;
      if (!ACTIVE_LANG_CODES.has(hlCode)) {
        hreflangCodesValid = false;
        invalidLangCodesFound.push(hlCode);
      }
    }
  }
  record(
    'Multilingual SEO',
    'Active-language hreflang consistency',
    hreflangCodesValid ? 'PASS' : 'FAIL',
    hreflangCodesValid
      ? 'All emitted hreflang codes belong to the 12 enabled languages'
      : `Unexpected hreflang codes: ${invalidLangCodesFound.join(', ')}`
  );

  const samplePair = pairedFacts[0];
  const sampleSlug = samplePair?.enSlug;
  if (sampleSlug) {
    const invalidLangRes = await fetchUrl(`/zz/fact/${sampleSlug}`, { skipBody: true });
    const invalidCatRes = await fetchUrl('/zz/category/space', { skipBody: true });
    if (invalidLangRes.status === 404 && invalidCatRes.status === 404) {
      record(
        'Multilingual SEO',
        'Invalid language route guard (404)',
        'PASS',
        `/zz/fact/${sampleSlug} -> 404, /zz/category/space -> 404`
      );
    } else {
      record(
        'Multilingual SEO',
        'Invalid language route guard (404)',
        'FAIL',
        `Expected 404, got fact=${invalidLangRes.status}, cat=${invalidCatRes.status}`
      );
    }

    const trRedirectRes = await fetchUrl(`/tr/fact/${sampleSlug}`, { skipBody: true });
    const trLoc = trRedirectRes.headers.location || '';
    if (
      (trRedirectRes.status === 301 || trRedirectRes.status === 308) &&
      (trLoc.includes(samplePair.trPath) || trLoc.includes(`/fact/${sampleSlug}`))
    ) {
      record(
        'Multilingual SEO',
        'Canonical /tr/fact/* redirect',
        'PASS',
        `${trRedirectRes.status} -> ${trLoc}`
      );
    } else {
      record(
        'Multilingual SEO',
        'Canonical /tr/fact/* redirect',
        'FAIL',
        `Expected 301/308 to ${samplePair.trPath}, got ${trRedirectRes.status} -> "${trLoc}"`
      );
    }

    // Open Data JSON API (/api/public/facts/[slug] & .json rewrite)
    for (const apiPath of [
      `/api/public/facts/${sampleSlug}`,
      `/api/public/facts/${sampleSlug}.json`,
    ]) {
      const apiRes = await fetchUrl(apiPath);
      const ct = apiRes.headers['content-type'] || '';
      let apiJson;
      try {
        apiJson = JSON.parse(apiRes.text);
      } catch {
        apiJson = null;
      }
      if (
        apiRes.ok &&
        apiRes.status === 200 &&
        ct.includes('application/json') &&
        apiJson?.ok === true &&
        apiJson?.slug === sampleSlug &&
        apiJson?.citation?.sourceName &&
        apiJson?.citation?.formatted &&
        apiJson?.updatedAt &&
        apiJson?.translations?.tr &&
        apiJson?.translations?.en
      ) {
        record(
          'Open Data API',
          `GET ${apiPath}`,
          'PASS',
          `200 JSON (${apiJson.availableLanguages?.join(',') || 'tr,en'}) + citation.formatted`
        );
      } else {
        record(
          'Open Data API',
          `GET ${apiPath}`,
          'FAIL',
          `status=${apiRes.status}, ct="${ct}", ok=${apiJson?.ok}, formatted=${Boolean(apiJson?.citation?.formatted)}, updatedAt=${Boolean(apiJson?.updatedAt)}`
        );
      }
    }
  }

  // 3) GEO & JSON-LD + llms.txt & llms-full.txt Freshness
  for (const path of ['/', '/en']) {
    const parsed = parsedCache.get(path);
    if (!parsed) continue;
    if (parsed.jsonLdErrors.length > 0) {
      record(
        'GEO & JSON-LD',
        `Valid JSON-LD syntax (${path})`,
        'FAIL',
        parsed.jsonLdErrors.join('; ')
      );
      continue;
    }
    const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
    const webSiteNode = nodes.find((n) => nodeHasType(n, 'WebSite'));
    const hasWebSite = Boolean(webSiteNode);
    const webSiteCount = nodes.filter((n) => nodeHasType(n, 'WebSite')).length;
    const orgNode = nodes.find((n) => nodeHasType(n, 'Organization'));
    const hasOrg = Boolean(orgNode);
    const hasWebApp = nodes.some((n) => nodeHasType(n, 'WebApplication'));
    const hasSearchAction = Boolean(webSiteNode?.potentialAction);
    const hasPublishingPrinciples = Boolean(orgNode?.publishingPrinciples);

    if (!hasWebSite || !hasOrg || !hasWebApp || !hasSearchAction || !hasPublishingPrinciples) {
      record(
        'GEO & JSON-LD',
        `Home schema types (${path})`,
        'FAIL',
        `WebSite=${hasWebSite}, SearchAction=${hasSearchAction}, Organization=${hasOrg}, publishingPrinciples=${hasPublishingPrinciples}, WebApplication=${hasWebApp}`
      );
    } else if (webSiteCount > 1) {
      record(
        'GEO & JSON-LD',
        `Home schema types (${path})`,
        'WARN',
        `Duplicate WebSite JSON-LD nodes (${webSiteCount}) alongside Organization & WebApplication`
      );
    } else {
      record(
        'GEO & JSON-LD',
        `Home schema types (${path})`,
        'PASS',
        'WebSite (SearchAction), Organization (publishingPrinciples), WebApplication valid'
      );
    }
  }

  // /about and /about?lang=en FAQPage + 40-60 word BLUF answer check
  for (const aboutPath of ['/about', '/about?lang=en']) {
    const res = await getCachedPage(aboutPath);
    const parsed = parseMetaAndLinks(res.text);
    if (parsed.jsonLdErrors.length > 0) {
      record(
        'GEO & JSON-LD',
        `About FAQPage JSON-LD (${aboutPath})`,
        'FAIL',
        parsed.jsonLdErrors.join('; ')
      );
      continue;
    }
    const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
    const faqNode = nodes.find((n) => nodeHasType(n, 'FAQPage'));
    const questions = Array.isArray(faqNode?.mainEntity) ? faqNode.mainEntity : [];
    if (!faqNode || questions.length === 0) {
      record(
        'GEO & JSON-LD',
        `About FAQPage (${aboutPath})`,
        'FAIL',
        'FAQPage or mainEntity missing'
      );
    } else {
      const counts = questions.map((q) => ({
        name: q.name,
        words: countWords(q.acceptedAnswer?.text || ''),
      }));
      const outOfRange = counts.filter((c) => c.words < 40 || c.words > 60);
      if (outOfRange.length === 0) {
        record(
          'GEO & JSON-LD',
          `About FAQPage 40–60 word BLUF (${aboutPath})`,
          'PASS',
          `${counts.length} answers all 40–60 words (${counts.map((c) => c.words).join(', ')})`
        );
      } else {
        record(
          'GEO & JSON-LD',
          `About FAQPage 40–60 word BLUF (${aboutPath})`,
          'WARN',
          `Out of [40–60]: ${outOfRange.map((c) => `"${c.name}"=${c.words}w`).join('; ')}`
        );
      }
    }
  }

  // Categories JSON-LD: CollectionPage + ItemList
  for (const catPath of ['/kategori/uzay', '/en/category/space']) {
    const parsed = parsedCache.get(catPath);
    if (!parsed) continue;
    const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
    const hasCollection = nodes.some((n) => nodeHasType(n, 'CollectionPage'));
    const itemList = nodes.find((n) => nodeHasType(n, 'ItemList'));
    const hasItems =
      Boolean(itemList) &&
      Number(itemList.numberOfItems || 0) > 0 &&
      Array.isArray(itemList.itemListElement) &&
      itemList.itemListElement.length > 0;
    if (parsed.jsonLdErrors.length === 0 && hasCollection && hasItems) {
      record(
        'GEO & JSON-LD',
        `Category schema (${catPath})`,
        'PASS',
        `CollectionPage + ItemList (${itemList.numberOfItems} items)`
      );
    } else {
      record(
        'GEO & JSON-LD',
        `Category schema (${catPath})`,
        'FAIL',
        `errors=${parsed.jsonLdErrors.length}, CollectionPage=${hasCollection}, ItemList=${hasItems}`
      );
    }
  }

  // Fact pages JSON-LD + semantic HTML
  for (const pair of factPairsToCheck) {
    for (const factPath of [pair.trPath, pair.enPath]) {
      const parsed = parsedCache.get(factPath);
      const rawHtml = (await getCachedPage(factPath)).text || '';
      if (!parsed) continue;
      const isKartPage = factPath.startsWith('/kart/');
      const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
      const factNode = isKartPage
        ? nodes.find((n) => nodeHasType(n, 'Article'))
        : nodes.find((n) => nodeHasType(n, 'Article') && nodeHasType(n, 'LearningResource'));
      const hasFaq = isKartPage ? true : nodes.some((n) => nodeHasType(n, 'FAQPage'));
      const hasQuiz = nodes.some((n) => nodeHasType(n, 'Quiz'));
      const hasBreadcrumb = nodes.some((n) => nodeHasType(n, 'BreadcrumbList'));
      const hasCitation = Array.isArray(factNode?.citation)
        ? factNode.citation.length > 0
        : Boolean(factNode?.citation);
      const hasIsBasedOn = isKartPage ? true : Boolean(factNode?.isBasedOn);
      const hasSemanticHtml = isKartPage
        ? /<article\b/i.test(rawHtml)
        : /<cite\b/i.test(rawHtml) && /<time\b/i.test(rawHtml);

      if (
        parsed.jsonLdErrors.length === 0 &&
        factNode &&
        hasFaq &&
        hasQuiz &&
        hasBreadcrumb &&
        hasCitation &&
        hasIsBasedOn &&
        hasSemanticHtml
      ) {
        record(
          'GEO & JSON-LD',
          `Fact schema & semantic HTML (${factPath})`,
          'PASS',
          isKartPage
            ? 'Article + Quiz + BreadcrumbList + citation + <article>'
            : 'Article + LearningResource + FAQPage + Quiz + BreadcrumbList + citation + isBasedOn + <cite>/<time>'
        );
      } else {
        record(
          'GEO & JSON-LD',
          `Fact schema & semantic HTML (${factPath})`,
          'FAIL',
          `errors=${parsed.jsonLdErrors.length}, Article=${Boolean(factNode)}, FAQ=${hasFaq}, Quiz=${hasQuiz}, Breadcrumb=${hasBreadcrumb}, citation=${hasCitation}, isBasedOn=${hasIsBasedOn}, semantic=${hasSemanticHtml}`
        );
      }
    }
  }

  // Collection JSON-LD: CollectionPage + ItemList + BreadcrumbList
  {
    const colPath = '/collections/space-mysteries';
    const parsed = parsedCache.get(colPath);
    if (parsed) {
      const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
      const hasCollection = nodes.some((n) => nodeHasType(n, 'CollectionPage'));
      const itemList = nodes.find((n) => nodeHasType(n, 'ItemList'));
      const hasBreadcrumb = nodes.some((n) => nodeHasType(n, 'BreadcrumbList'));
      const hasItems =
        Boolean(itemList) &&
        Number(itemList.numberOfItems || 0) > 0 &&
        Array.isArray(itemList.itemListElement) &&
        itemList.itemListElement.length > 0;
      if (parsed.jsonLdErrors.length === 0 && hasCollection && hasItems && hasBreadcrumb) {
        record(
          'GEO & JSON-LD',
          `Collection schema (${colPath})`,
          'PASS',
          `CollectionPage + ItemList (${itemList.numberOfItems} items) + BreadcrumbList`
        );
      } else {
        record(
          'GEO & JSON-LD',
          `Collection schema (${colPath})`,
          'FAIL',
          `errors=${parsed.jsonLdErrors.length}, CollectionPage=${hasCollection}, ItemList=${hasItems}, Breadcrumb=${hasBreadcrumb}`
        );
      }
    }
  }

  // Learn pages JSON-LD: DefinedTerm + LearningResource + BreadcrumbList
  for (const learnPath of ['/learn/tr-es/sobremesa', '/learn/de-ja/komorebi']) {
    const parsed = parsedCache.get(learnPath);
    if (!parsed) continue;
    const nodes = flattenJsonLdNodes(parsed.jsonLdBlocks);
    const hasDefinedTerm = nodes.some((n) => nodeHasType(n, 'DefinedTerm'));
    const hasLearningResource = nodes.some((n) => nodeHasType(n, 'LearningResource'));
    const hasBreadcrumb = nodes.some((n) => nodeHasType(n, 'BreadcrumbList'));
    if (
      parsed.jsonLdErrors.length === 0 &&
      hasDefinedTerm &&
      hasLearningResource &&
      hasBreadcrumb
    ) {
      record(
        'GEO & JSON-LD',
        `Learn schema (${learnPath})`,
        'PASS',
        'DefinedTerm + LearningResource + BreadcrumbList'
      );
    } else {
      record(
        'GEO & JSON-LD',
        `Learn schema (${learnPath})`,
        'FAIL',
        `errors=${parsed.jsonLdErrors.length}, DefinedTerm=${hasDefinedTerm}, LearningResource=${hasLearningResource}, Breadcrumb=${hasBreadcrumb}`
      );
    }
  }

  // /llms.txt dynamic coverage & freshness
  const llmsRes = await getCachedPage('/llms.txt');
  const llmsHasChallenge = /\/challenge\//i.test(llmsRes.text);
  const llmsHasLeague = /Friend League|Arkadaş Lig/i.test(llmsRes.text);
  const llmsHasDailyGuess = /Daily (?:Shared )?Guess|Günün Tahmini/i.test(llmsRes.text);
  const llmsHasDailyTriple = /\/daily\b/i.test(llmsRes.text);
  const llmsHasCollections = /\/collections\//i.test(llmsRes.text);
  const llmsHasLearn = /\/learn\//i.test(llmsRes.text);
  const llmsHasLangLab = /Language Lab 2\.0/i.test(llmsRes.text);
  const llmsHasActiveLangs = /Active Languages:\s*([2-9]|[1-9]\d+)\b/i.test(llmsRes.text);
  const llmsHas18Cats = /Total Categories:\s*18\b/i.test(llmsRes.text);
  const llmsHasUpdated = /Last-Updated:\s*2026/i.test(llmsRes.text);
  const llmsHasTop30Facts = /## Top 30 Verified Fact Cards/i.test(llmsRes.text);
  if (
    llmsHasChallenge &&
    llmsHasLeague &&
    llmsHasDailyGuess &&
    llmsHasDailyTriple &&
    llmsHasCollections &&
    llmsHasLearn &&
    llmsHasLangLab &&
    llmsHasActiveLangs &&
    llmsHas18Cats &&
    llmsHasUpdated &&
    llmsHasTop30Facts
  ) {
    record(
      'GEO & JSON-LD',
      '/llms.txt dynamic coverage & freshness',
      'PASS',
      'Includes Last-Updated: 2026, Top 30 Verified Fact Cards, active languages, 18 categories, Language Lab 2.0, /collections/, /learn/, /challenge/, Friend Leagues'
    );
  } else {
    record(
      'GEO & JSON-LD',
      '/llms.txt dynamic coverage & freshness',
      'FAIL',
      `Last-Updated=${llmsHasUpdated}, top30=${llmsHasTop30Facts}, activeLangs=${llmsHasActiveLangs}, 18cats=${llmsHas18Cats}, langLab=${llmsHasLangLab}, daily=${llmsHasDailyTriple}, collections=${llmsHasCollections}, learn=${llmsHasLearn}, challenge=${llmsHasChallenge}, league=${llmsHasLeague}, dailyGuess=${llmsHasDailyGuess}`
    );
  }

  // /llms-full.txt freshness & canonical parity
  const llmsFullRes = await getCachedPage('/llms-full.txt');
  const fullHasChallenge = /\/challenge\//i.test(llmsFullRes.text);
  const fullHasLeague = /Friend League|Arkadaş Lig/i.test(llmsFullRes.text);
  const fullHasDailyGuess = /Daily (?:Shared )?Guess|Günün Tahmini/i.test(
    llmsFullRes.text
  );
  const fullHasNewPaths =
    /\/daily\b/i.test(llmsFullRes.text) &&
    /\/collections\//i.test(llmsFullRes.text) &&
    /\/learn\//i.test(llmsFullRes.text) &&
    /Language Lab 2\.0/i.test(llmsFullRes.text);
  const snapshotMatch = /Snapshot Generated At:\s*(\S+)/i.exec(llmsFullRes.text);
  const countMatch = /Total Verified Fact Cards:\s*(\d+)/i.exec(llmsFullRes.text);
  const corpusCount = countMatch ? Number.parseInt(countMatch[1], 10) : 0;
  const countMatchesSitemap = corpusCount > 0 && corpusCount === trFactLocs.length;

  if (
    snapshotMatch?.[1]?.startsWith('2026-') &&
    countMatchesSitemap &&
    fullHasChallenge &&
    fullHasLeague &&
    fullHasDailyGuess &&
    fullHasNewPaths
  ) {
    record(
      'GEO & JSON-LD',
      '/llms-full.txt freshness & corpus parity',
      'PASS',
      `Snapshot=${snapshotMatch[1]}, count=${corpusCount} (matches sitemap ${trFactLocs.length}), includes Language Lab 2.0, /daily, /collections/, /learn/, challenge, Friend Leagues`
    );
  } else {
    record(
      'GEO & JSON-LD',
      '/llms-full.txt freshness & corpus parity',
      'FAIL',
      `snapshot=${snapshotMatch?.[1] || 'none'}, corpusCount=${corpusCount} vs sitemapTR=${trFactLocs.length}, challenge=${fullHasChallenge}, league=${fullHasLeague}, dailyGuess=${fullHasDailyGuess}, newPaths=${fullHasNewPaths}`
    );
  }

  // 4) Broken Links (15 random sitemap URLs) & IPA 301 Redirects
  const random15 = shuffleFisherYates(uniqueSitemapLocs).slice(0, 15);
  const brokenUrls = [];
  for (const url of random15) {
    const res = await fetchUrl(url, { skipBody: true });
    if (!res.ok || res.status !== 200) {
      brokenUrls.push(`${url} -> ${res.status}`);
    }
  }
  if (brokenUrls.length === 0 && random15.length === 15) {
    record(
      'Links & IPA 301',
      '15 random sitemap.xml URLs return 200 OK',
      'PASS',
      `15/15 returned HTTP 200 (e.g. ${random15.slice(0, 2).join(', ')})`
    );
  } else {
    record(
      'Links & IPA 301',
      '15 random sitemap.xml URLs return 200 OK',
      'FAIL',
      `Broken (${brokenUrls.length}): ${brokenUrls.join('; ')}`
    );
  }

  const ipaTests = [
    encodeURI('/ˈskruː.tə.ni'),
    encodeURI('/\u200bprɪˈkeə.ri.əs\u200b'),
  ];
  for (const ipaPath of ipaTests) {
    const res = await fetchUrl(ipaPath, { skipBody: true });
    const loc = res.headers.location || '';
    let locOk = false;
    if (loc) {
      try {
        const parsedLoc = new URL(loc, BASE_URL);
        locOk =
          parsedLoc.pathname === '/' && parsedLoc.search === '?category=vocabulary';
      } catch {
        locOk = false;
      }
    }
    if (res.ok && res.status === 301 && locOk) {
      record('Links & IPA 301', `IPA 301 ${ipaPath}`, 'PASS', `301 -> ${loc}`);
    } else {
      record(
        'Links & IPA 301',
        `IPA 301 ${ipaPath}`,
        'FAIL',
        `Expected 301 -> /?category=vocabulary, got ${res.status} -> "${loc}"`
      );
    }
  }

  // 5) OG & Favicon
  const formatAssetLabel = (assetUrl) => {
    try {
      const parsed = new URL(assetUrl);
      if (parsed.origin === CANONICAL_URL.origin) {
        return `${parsed.pathname}${parsed.search}`;
      }
    } catch {
      return assetUrl;
    }
    return assetUrl;
  };
  const assetUrls = [
    ...ogImagesToCheck,
    `${CANONICAL_ORIGIN}/favicon.ico`,
    `${CANONICAL_ORIGIN}/icon-192.png`,
  ];
  for (const assetUrl of [...new Set(assetUrls)]) {
    const res = await fetchUrl(assetUrl, { skipBody: true });
    const contentType = res.headers['content-type'] || '';
    const label = formatAssetLabel(assetUrl);
    if (res.ok && res.status === 200 && contentType.startsWith('image/')) {
      record(
        'OG & Favicon',
        label,
        'PASS',
        `200 OK (${contentType})`
      );
    } else {
      record(
        'OG & Favicon',
        label,
        'FAIL',
        `status=${res.status}, content-type="${contentType}"`
      );
    }
  }

  const passCount = results.filter((r) => r.status === 'PASS').length;
  const warnCount = results.filter((r) => r.status === 'WARN').length;
  const failCount = results.filter((r) => r.status === 'FAIL').length;

  console.log('\n=== SEO & GEO AUDIT SUMMARY ===');
  console.log(`PASS: ${passCount} | WARN: ${warnCount} | FAIL: ${failCount}`);
  process.exit(failCount > 0 ? 1 : 0);
}

runAudit().catch((error) => {
  console.error('Fatal audit error:', error);
  process.exit(1);
});
