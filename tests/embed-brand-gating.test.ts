import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = path.join(root, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      const jsonText = fs.readFileSync(fileURLToPath(url), 'utf8');
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${jsonText};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { buildEmbedBrandUrl } = await import('../utils/viralShare.ts');
const {
  canHideStoryBranding,
  createStory,
  enforceBrandThemeForPlan,
  getStoryById,
  recordStoryEvent,
  sanitizeStoryEventType,
  updateStory,
} = await import('../lib/stories.ts');

test('buildEmbedBrandUrl builds localized explore and studio links with UTM tags', () => {
  const enExplore = new URL(
    buildEmbedBrandUrl({
      target: 'explore',
      language: 'en',
      campaign: 'completion_cta',
      storyId: 'st_demo1234',
    })
  );
  assert.equal(enExplore.origin, 'https://scrolly.live');
  assert.equal(enExplore.pathname, '/en');
  assert.equal(enExplore.searchParams.get('utm_source'), 'scrolly_embed');
  assert.equal(enExplore.searchParams.get('utm_medium'), 'referral');
  assert.equal(enExplore.searchParams.get('utm_campaign'), 'completion_cta');
  assert.equal(enExplore.searchParams.get('utm_content'), 'st_demo1234');

  const trExplore = new URL(
    buildEmbedBrandUrl({
      target: 'explore',
      language: 'tr',
      campaign: 'footer_badge',
      storyId: 'st_tr5678',
    })
  );
  assert.equal(trExplore.origin, 'https://scrolly.live');
  assert.equal(trExplore.pathname, '/');
  assert.equal(trExplore.searchParams.get('utm_source'), 'scrolly_embed');
  assert.equal(trExplore.searchParams.get('utm_medium'), 'referral');
  assert.equal(trExplore.searchParams.get('utm_campaign'), 'footer_badge');
  assert.equal(trExplore.searchParams.get('utm_content'), 'st_tr5678');

  const studio = new URL(
    buildEmbedBrandUrl({
      target: 'studio',
      language: 'en',
      campaign: 'completion_cta',
      storyId: 'st_demo1234',
    })
  );
  assert.equal(studio.origin, 'https://scrolly.live');
  assert.equal(studio.pathname, '/studio');
  assert.equal(studio.searchParams.get('utm_source'), 'scrolly_embed');
  assert.equal(studio.searchParams.get('utm_medium'), 'referral');
  assert.equal(studio.searchParams.get('utm_campaign'), 'completion_cta');
  assert.equal(studio.searchParams.get('utm_content'), 'st_demo1234');
});

test('brand_click event type is valid and recorded with placement and targetUrl metadata', async () => {
  assert.equal(sanitizeStoryEventType('brand_click'), 'brand_click');
  assert.equal(sanitizeStoryEventType('BRAND_CLICK'), 'brand_click');

  const created = await createStory({
    ownerUserId: 'user-telemetry-test',
    title: 'Telemetry Test Story',
    language: 'en',
    cards: [
      {
        headline: 'Slide 1',
        body: 'Body 1',
        question: 'Q1?',
        options: ['A', 'B'],
        correctIndex: 0,
        sourceLabel: 'Test',
      },
    ],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const targetUrl = buildEmbedBrandUrl({
    target: 'explore',
    language: 'en',
    campaign: 'footer_badge',
    storyId: created.story.id,
  });
  const res = await recordStoryEvent({
    storyId: created.story.id,
    slideIndex: 0,
    eventType: 'brand_click',
    meta: { placement: 'footer_badge', targetUrl },
  });
  assert.equal(res.ok, true);

  const events = globalThis.__scrollyMemoryStoryEvents ?? [];
  const match = events.find(
    (evt) => evt.storyId === created.story.id && evt.eventType === 'brand_click'
  );
  assert.ok(match, 'expected brand_click event in memory event log');
  assert.equal(match.meta.placement, 'footer_badge');
  assert.equal(match.meta.targetUrl, targetUrl);
});

test('Starter plan gates hideBranding on writes, normalizes legacy reads, and Pro preserves hideBranding', async () => {
  const auth = await import('../lib/auth.ts');

  assert.equal(canHideStoryBranding('starter'), false);
  assert.equal(canHideStoryBranding('pro'), true);
  assert.equal(enforceBrandThemeForPlan({ hideBranding: true }, 'starter').hideBranding, false);
  assert.equal(enforceBrandThemeForPlan({ hideBranding: true }, 'pro').hideBranding, true);

  const sampleCard = {
    headline: 'Plan Gating Slide',
    body: 'Body text',
    question: 'Question?',
    options: ['One', 'Two'],
    correctIndex: 0,
    sourceLabel: 'Source',
  };

  // Starter cannot create a story with hideBranding: true
  const rejectedCreate = await createStory({
    ownerUserId: 'user-starter-gating',
    title: 'Starter Attempt Hide Branding',
    language: 'en',
    brandTheme: { hideBranding: true },
    cards: [sampleCard],
  });
  assert.equal(rejectedCreate.ok, false);
  if (!rejectedCreate.ok) {
    assert.equal(rejectedCreate.error, 'pro_feature_required');
  }

  // Starter can create a normal story with branding visible
  const created = await createStory({
    ownerUserId: 'user-starter-gating',
    title: 'Starter Visible Branding Story',
    language: 'en',
    cards: [sampleCard],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.story.brandTheme?.hideBranding, false);

  // Starter cannot update an existing story to hideBranding: true
  const rejectedUpdate = await updateStory(created.story.id, 'user-starter-gating', {
    title: 'Starter Update Hide Branding',
    language: 'en',
    brandTheme: { hideBranding: true },
    cards: [sampleCard],
  });
  assert.equal(rejectedUpdate.ok, false);
  if (!rejectedUpdate.ok) {
    assert.equal(rejectedUpdate.error, 'pro_feature_required');
  }

  // Simulate a legacy Starter story already stored with hideBranding: true
  const rawStored = globalThis.__scrollyMemoryStories?.get(created.story.id);
  assert.ok(rawStored, 'expected story in memory store');
  rawStored.brandTheme = { ...rawStored.brandTheme, hideBranding: true };

  const fetched = await getStoryById(created.story.id, { publicOnly: true });
  assert.ok(fetched, 'expected fetched story');
  assert.equal(fetched.brandTheme?.hideBranding, false);

  // Pro owner preserves hideBranding: true on write and read
  const otp = await auth.requestOtpChallenge({
    email: 'pro-embed-gating@example.com',
    clientIp: '127.0.0.1',
    lang: 'en',
  });
  assert.equal(otp.ok, true);
  if (!otp.ok || !otp.devOtpCode) return;
  const verified = await auth.verifyOtpAndCreateSession({
    email: 'pro-embed-gating@example.com',
    code: otp.devOtpCode,
    lang: 'en',
  });
  assert.equal(verified.ok, true);
  if (!verified.ok || !verified.user) return;
  auth.setMemoryUserPlan(verified.user.id, 'pro');

  const proCreated = await createStory({
    ownerUserId: verified.user.id,
    title: 'Pro White-Label Story',
    language: 'en',
    brandTheme: { brandName: 'Acme Pro', hideBranding: true },
    cards: [sampleCard],
  });
  assert.equal(proCreated.ok, true);
  if (!proCreated.ok) return;
  assert.equal(proCreated.story.brandTheme?.hideBranding, true);

  const proFetched = await getStoryById(proCreated.story.id, { publicOnly: true });
  assert.ok(proFetched, 'expected fetched Pro story');
  assert.equal(proFetched.brandTheme?.hideBranding, true);
});
