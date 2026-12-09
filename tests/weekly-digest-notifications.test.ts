import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FactCard } from '../types/fact.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname);
    const resolved = tryResolveTsFile(path.resolve(parentDir, specifier));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const raw = fs.readFileSync(new URL(url), 'utf8');
    return { format: 'module', source: 'export default ' + raw + ';', shortCircuit: true };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`, import.meta.url);

const digestEmailMod = (await import('../lib/digestEmail.ts')) as typeof import('../lib/digestEmail.ts');
const notificationsMod = (await import('../lib/notifications.ts')) as typeof import('../lib/notifications.ts');

const {
  buildDigestUnsubscribeUrl,
  buildWeeklyDigestEmail,
  encodeDigestUnsubscribeToken,
  verifyDigestUnsubscribeToken,
} = digestEmailMod;
const { deriveLiveNotifications, formatNotificationRelativeTime } = notificationsMod;

test('digest unsubscribe HMAC token signs, normalizes, and verifies email', () => {
  const token = encodeDigestUnsubscribeToken('  Learner.Test@Example.COM ');
  assert.ok(token.includes('.'), 'token should contain payload and signature');
  assert.equal(verifyDigestUnsubscribeToken(token), 'learner.test@example.com');

  const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
  assert.equal(verifyDigestUnsubscribeToken(tampered), null);
  assert.equal(verifyDigestUnsubscribeToken('invalid-token'), null);
  assert.equal(verifyDigestUnsubscribeToken(''), null);
});

test('buildWeeklyDigestEmail includes localized unsubscribe link in HTML and plain text footers', () => {
  const sampleFact: FactCard = {
    id: 'fact-1',
    slug: 'venus-day-longer-than-year',
    category: 'space',
    emoji: '🪐',
    accentColor: '#4F46E5',
    iconName: 'orbit',
    tr: {
      slug: 'venus-gunu-yilindan-uzundur',
      title: 'Venüs günü yılından uzundur',
      factText: 'Venüs kendi ekseni etrafında 243 Dünya gününde döner.',
      deepDiveDetail: 'Venüs güneş etrafında 225 günde döner.',
      sourceHint: 'NASA',
      sourceName: 'NASA',
      quiz: {
        question: 'Venüs kaç günde döner?',
        options: ['243', '100', '365'],
        correctIndex: 0,
      },
    },
    en: {
      slug: 'venus-day-longer-than-year',
      title: 'A day on Venus is longer than a year',
      factText: 'Venus rotates once every 243 Earth days.',
      deepDiveDetail: 'Venus orbits the Sun in 225 Earth days.',
      sourceHint: 'NASA',
      sourceName: 'NASA',
      quiz: {
        question: 'How many Earth days is one Venus rotation?',
        options: ['243', '100', '365'],
        correctIndex: 0,
      },
    },
  };

  const enUnsubUrl = buildDigestUnsubscribeUrl('reader@example.com', 'en');
  assert.ok(enUnsubUrl.includes('/api/digest/unsubscribe?token='));
  assert.ok(enUnsubUrl.includes('&lang=en'));

  const enMail = buildWeeklyDigestEmail({
    lang: 'en',
    facts: [{ fact: sampleFact, avgAccuracy: 42 }],
    vocab: null,
    unsubscribeUrl: enUnsubUrl,
  });
  assert.ok(enMail.html.includes('Unsubscribe'), 'EN HTML footer should contain Unsubscribe link');
  assert.ok(
    enMail.html.includes(enUnsubUrl.replace(/&/g, '&amp;')),
    'EN HTML footer should contain escaped unsubscribe URL'
  );
  assert.ok(enMail.text.includes(enUnsubUrl), 'EN plain-text footer should contain unsubscribe URL');

  const trUnsubUrl = buildDigestUnsubscribeUrl('reader@example.com', 'tr');
  const trMail = buildWeeklyDigestEmail({
    lang: 'tr',
    facts: [{ fact: sampleFact, avgAccuracy: 42 }],
    vocab: null,
    unsubscribeUrl: trUnsubUrl,
  });
  assert.ok(trMail.html.includes('Abonelikten çık'), 'TR HTML footer should contain Turkish unsubscribe label');
  assert.ok(trMail.text.includes(trUnsubUrl), 'TR plain-text footer should contain unsubscribe URL');
});

test('deriveLiveNotifications returns honest empty list for fresh guest with no activity', () => {
  const now = new Date('2026-12-09T18:00:00.000Z');
  const items = deriveLiveNotifications({
    lang: 'en',
    now,
    streak: 0,
    lastActiveDate: null,
    lastVisitDate: null,
    lastDailyQuizDate: null,
    xp: 0,
    seenCount: 0,
    badges: [],
    dueVocabCount: 0,
    latestDueVocabAt: null,
  });
  assert.deepEqual(items, []);
});

test('deriveLiveNotifications derives streak risk, due vocab, daily sprint, and badge unlock in EN and TR', () => {
  const now = new Date('2026-12-09T18:00:00.000Z');
  const enItems = deriveLiveNotifications({
    lang: 'en',
    now,
    streak: 6,
    lastActiveDate: '2026-12-08',
    lastVisitDate: '2026-12-08',
    lastDailyQuizDate: '2026-12-08',
    xp: 350,
    seenCount: 12,
    badges: ['space'],
    dueVocabCount: 4,
    latestDueVocabAt: '2026-12-09T17:42:00.000Z',
    profileUpdatedAt: '2026-12-09T16:00:00.000Z',
  });

  assert.equal(enItems.length, 4);
  assert.deepEqual(
    enItems.map((i) => i.kind),
    ['streak', 'vocab', 'daily', 'badge']
  );
  assert.equal(enItems[0].title, 'Streak at risk');
  assert.ok(enItems[0].body.includes('6-day streak'));
  assert.equal(enItems[1].title, 'Word Lab reviews due');
  assert.equal(enItems[1].when, '18m ago');
  assert.equal(enItems[2].title, 'Daily Sprint ready');
  assert.equal(enItems[3].title, 'Badge unlocked');

  const trItems = deriveLiveNotifications({
    lang: 'tr',
    now,
    streak: 6,
    lastActiveDate: '2026-12-09',
    lastVisitDate: '2026-12-09',
    lastDailyQuizDate: '2026-12-09',
    xp: 350,
    seenCount: 12,
    badges: [],
    dueVocabCount: 2,
    latestDueVocabAt: '2026-12-09T17:59:30.000Z',
  });

  assert.equal(trItems.length, 1);
  assert.equal(trItems[0].kind, 'vocab');
  assert.equal(trItems[0].title, 'Kelime tekrarları hazır');
  assert.equal(trItems[0].when, 'Şimdi');
  assert.equal(formatNotificationRelativeTime('2026-12-09T16:00:00.000Z', 'tr', now), '2 sa önce');
});

test('no UI component calls Notification.requestPermission without Web Push', () => {
  const componentsDir = path.join(root, 'components');
  const offenders: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (content.includes('Notification.requestPermission')) {
          offenders.push(path.relative(root, fullPath));
        }
      }
    }
  }

  walk(componentsDir);
  assert.deepEqual(offenders, [], `Found Notification.requestPermission in: ${offenders.join(', ')}`);
});
