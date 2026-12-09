import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ATTRIBUTION_COOKIE_NAME,
  ATTRIBUTION_MAX_COOKIE_BYTES,
  extractAttributionFromUrlAndHeaders,
  parseAttributionCookie,
  readAttributionCookieFromHeader,
  sanitizeReferrerHost,
  serializeAttributionCookie,
  toDbAttributionFields,
} from '../lib/attribution.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('sanitizeReferrerHost strips query strings, paths, PII, and ignores self-referrers', () => {
  assert.equal(
    sanitizeReferrerHost('https://News.YCombinator.com/item?id=12345&email=alice@example.com'),
    'news.ycombinator.com'
  );
  assert.equal(sanitizeReferrerHost('https://scrolly.live/en?utm_source=test'), undefined);
  assert.equal(sanitizeReferrerHost('https://www.scrolly.live/fact/demo'), undefined);
  assert.equal(sanitizeReferrerHost('http://localhost:3000/'), undefined);
  assert.equal(sanitizeReferrerHost('javascript:alert(1)'), undefined);
});

test('extractAttributionFromUrlAndHeaders captures UTMs, landing path, referrer host, and viral codes', () => {
  const attr = extractAttributionFromUrlAndHeaders(
    'https://scrolly.live/challenge/ABC1234?utm_source=Twitter&utm_medium=Social&utm_campaign=Launch&ref=friend_1',
    'https://t.co/some-short-link?secret_token=pii'
  );
  assert.ok(attr);
  assert.equal(attr.utm_source, 'twitter');
  assert.equal(attr.utm_medium, 'social');
  assert.equal(attr.utm_campaign, 'launch');
  assert.equal(attr.challenge, 'ABC1234');
  assert.equal(attr.ref, 'friend_1');
  assert.equal(attr.landing_path, '/challenge/ABC1234');
  assert.equal(attr.referrer_host, 't.co');

  const dbFields = toDbAttributionFields(attr);
  assert.equal(dbFields.acquisitionSource, 'twitter');
  assert.equal(dbFields.acquisitionMedium, 'social');
  assert.equal(dbFields.acquisitionCampaign, 'launch');
  assert.equal(dbFields.acquisitionRef, 'ABC1234');
  assert.equal(dbFields.landingPath, '/challenge/ABC1234');
  assert.equal(dbFields.referrerHost, 't.co');
});

test('toDbAttributionFields derives viral and referral channels when UTMs are absent', () => {
  const duelAttr = extractAttributionFromUrlAndHeaders('https://scrolly.live/duello/ROOM42', null);
  const duelDb = toDbAttributionFields(duelAttr);
  assert.equal(duelDb.acquisitionSource, 'duel');
  assert.equal(duelDb.acquisitionMedium, 'viral');
  assert.equal(duelDb.acquisitionRef, 'ROOM42');

  const refAttr = extractAttributionFromUrlAndHeaders(
    'https://scrolly.live/en',
    'https://www.google.com/search?q=curiosity+facts'
  );
  const refDb = toDbAttributionFields(refAttr);
  assert.equal(refDb.acquisitionSource, 'www.google.com');
  assert.equal(refDb.acquisitionMedium, 'referral');
  assert.equal(refDb.referrerHost, 'www.google.com');
});

test('serializeAttributionCookie enforces 512-byte cap and round-trips cleanly', () => {
  const oversized = {
    utm_source: 'a'.repeat(120),
    utm_medium: 'b'.repeat(120),
    utm_campaign: 'c'.repeat(120),
    utm_content: 'd'.repeat(120),
    utm_term: 'e'.repeat(120),
    landing_path: `/${'segment/'.repeat(30)}`,
    referrer_host: 'sub.example-partner-network.org',
    ref: 'ref_1234567890_abcdef',
  };

  const serialized = serializeAttributionCookie(oversized);
  assert.ok(serialized);
  assert.ok(
    Buffer.byteLength(serialized, 'utf8') <= ATTRIBUTION_MAX_COOKIE_BYTES,
    `expected <= ${ATTRIBUTION_MAX_COOKIE_BYTES} bytes, got ${Buffer.byteLength(serialized, 'utf8')}`
  );

  const parsed = parseAttributionCookie(serialized);
  assert.ok(parsed);
  assert.equal(parsed.utm_source, 'a'.repeat(64));
  assert.equal(parsed.utm_medium, 'b'.repeat(64));

  const fromHeader = readAttributionCookieFromHeader(
    `foo=bar; ${ATTRIBUTION_COOKIE_NAME}=${serialized}; theme=dark`
  );
  assert.deepEqual(fromHeader, parsed);
});

test('RootHtmlShell consent gating remains untouched (default denied)', () => {
  const shell = fs.readFileSync(path.join(root, 'components/RootHtmlShell.tsx'), 'utf8');
  assert.match(shell, /ad_storage:\s*'denied'/);
  assert.match(shell, /analytics_storage:\s*'denied'/);
  assert.match(shell, /scrolly_consent_v2/);
});

test('Outbound share and embed sources use appendUtmParams with utm_source and utm_medium', () => {
  const viralShare = fs.readFileSync(path.join(root, 'utils/viralShare.ts'), 'utf8');
  const challenges = fs.readFileSync(path.join(root, 'lib/challenges.ts'), 'utf8');
  const player = fs.readFileSync(
    path.join(root, 'components/stories/ScrollyStoryPlayer.tsx'),
    'utf8'
  );

  assert.match(viralShare, /export function appendUtmParams/);
  assert.match(viralShare, /source:\s*'fact_share',\s*medium:\s*'social'/);
  assert.match(viralShare, /source:\s*'daily_share',\s*medium:\s*'social'/);
  assert.match(viralShare, /source:\s*'duel_invite',\s*medium:\s*'viral'/);
  assert.match(challenges, /source:\s*'challenge_share',\s*medium:\s*'viral'/);
  assert.match(player, /source:\s*'story_embed'/);
  assert.match(player, /medium:\s*'embed'/);
});
