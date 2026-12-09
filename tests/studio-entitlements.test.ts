import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// Register a lightweight @/ path alias resolver so Node's native TS runner
// can import Next.js modules directly without extra build tooling.
const rootUrl = pathToFileURL(path.resolve(process.cwd())).href + '/';
const loaderSource = `
  import fs from 'node:fs';
  import { fileURLToPath } from 'node:url';
  const ROOT = ${JSON.stringify(rootUrl)};
  export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rel = specifier.slice(2);
      for (const candidate of [rel + '.ts', rel + '.tsx', rel + '/index.ts', rel]) {
        const url = new URL(candidate, ROOT);
        if (fs.existsSync(fileURLToPath(url))) {
          return nextResolve(url.href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  }
  export async function load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      return {
        format: 'json',
        source: fs.readFileSync(fileURLToPath(url), 'utf8'),
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  }
`;
register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`);

const SAMPLE_CARD = {
  id: 'card-1',
  headline: 'Venus Day vs Year',
  body: 'A single rotation on Venus takes longer than its orbit around the Sun.',
  question: 'How long is a day on Venus?',
  options: ['243 Earth days', '24 hours', '88 Earth days'],
  correctIndex: 0,
  sourceLabel: 'NASA',
  mediaUrl: '',
  gradientId: 'cosmic-plum',
  quizEnabled: true,
};

test('Starter entitlement defaults, Pro feature gating, and Pro upgrade unlock', async () => {
  const auth = await import('../lib/auth.ts');
  const stories = await import('../lib/stories.ts');

  const email = 'starter-gate-test@example.com';
  const otp = await auth.requestOtpChallenge({ email, clientIp: '127.0.0.1', lang: 'en' });
  assert.equal(otp.ok, true, 'OTP request should succeed in memory mode');
  if (!otp.ok) throw new Error('OTP request failed');
  assert.ok(otp.devOtpCode, 'devOtpCode should be returned in memory mode');

  const verified = await auth.verifyOtpAndCreateSession({
    email,
    code: otp.devOtpCode,
    lang: 'en',
  });
  assert.equal(verified.ok, true, 'OTP verification should succeed');
  if (!verified.ok || !verified.user) throw new Error('OTP verification failed');
  const userId = verified.user.id;
  assert.equal(verified.user.plan, 'starter', 'New users should default to starter plan');

  const initialQuota = await stories.getStoryQuotaSummary(userId);
  assert.equal(initialQuota.plan, 'starter');
  assert.equal(initialQuota.aiMonthlyLimit, stories.STARTER_MONTHLY_AI_LIMIT);
  assert.equal(initialQuota.activeStoriesLimit, stories.STARTER_ACTIVE_STORIES_LIMIT);
  assert.deepEqual(initialQuota.features, {
    customCta: false,
    whiteLabelBranding: false,
    hideScrollyFooter: false,
    allowedEmbedDomains: false,
  });

  // Starter cannot create story with Final Slide CTA enabled
  const ctaRejected = await stories.createStory({
    ownerUserId: userId,
    title: 'CTA Gated Story',
    language: 'en',
    cards: [SAMPLE_CARD],
    ctaConfig: { enabled: true, type: 'link', label: 'Subscribe', url: 'https://example.com' },
  });
  assert.equal(ctaRejected.ok, false);
  if (!ctaRejected.ok) {
    assert.equal(ctaRejected.error, 'pro_feature_required');
  }

  // Starter cannot create story with hideBranding
  const hideBrandingRejected = await stories.createStory({
    ownerUserId: userId,
    title: 'Hide Branding Gated Story',
    language: 'en',
    cards: [SAMPLE_CARD],
    brandTheme: { hideBranding: true },
  });
  assert.equal(hideBrandingRejected.ok, false);
  if (!hideBrandingRejected.ok) {
    assert.equal(hideBrandingRejected.error, 'pro_feature_required');
  }

  // Starter cannot create story with custom brandName or logoUrl
  const brandNameRejected = await stories.createStory({
    ownerUserId: userId,
    title: 'Brand Name Gated Story',
    language: 'en',
    cards: [SAMPLE_CARD],
    brandTheme: { brandName: 'Acme News' },
  });
  assert.equal(brandNameRejected.ok, false);
  if (!brandNameRejected.ok) {
    assert.equal(brandNameRejected.error, 'pro_feature_required');
  }

  // Starter cannot create story with allowedEmbedDomains
  const domainsRejected = await stories.createStory({
    ownerUserId: userId,
    title: 'Domain Gated Story',
    language: 'en',
    cards: [SAMPLE_CARD],
    allowedEmbedDomains: ['example.com'],
  });
  assert.equal(domainsRejected.ok, false);
  if (!domainsRejected.ok) {
    assert.equal(domainsRejected.error, 'pro_feature_required');
  }

  // Starter CAN create up to 3 clean stories
  const createdIds: string[] = [];
  for (let i = 1; i <= 3; i += 1) {
    const res = await stories.createStory({
      ownerUserId: userId,
      title: `Starter Story ${i}`,
      language: 'en',
      cards: [SAMPLE_CARD],
    });
    assert.equal(res.ok, true, `Story ${i} should succeed`);
    if (res.ok) createdIds.push(res.story.id);
  }

  // 4th story hits story_limit_reached
  const fourthStory = await stories.createStory({
    ownerUserId: userId,
    title: 'Starter Story 4',
    language: 'en',
    cards: [SAMPLE_CARD],
  });
  assert.equal(fourthStory.ok, false);
  if (!fourthStory.ok) {
    assert.equal(fourthStory.error, 'story_limit_reached');
  }

  // Starter cannot update an existing story to enable Pro features
  const updateRejected = await stories.updateStory(createdIds[0], userId, {
    title: 'Updated Story 1',
    language: 'en',
    cards: [SAMPLE_CARD],
    brandTheme: { hideBranding: true },
  });
  assert.equal(updateRejected.ok, false);
  if (!updateRejected.ok) {
    assert.equal(updateRejected.error, 'pro_feature_required');
  }

  // Starter AI credit exhaustion
  await stories.consumeAiGenerationCredit(userId);
  await stories.consumeAiGenerationCredit(userId);
  const aiCheck = await stories.checkAiGenerationAllowed(userId);
  assert.equal(aiCheck.ok, false);
  if (!aiCheck.ok) {
    assert.equal(aiCheck.error, 'monthly_ai_quota_exceeded');
    assert.equal(aiCheck.quota.aiMonthlyRemaining, 0);
  }

  // Upgrading account to Pro unlocks quotas and all Pro controls
  auth.setMemoryUserPlan(userId, 'pro');
  const proQuota = await stories.getStoryQuotaSummary(userId);
  assert.equal(proQuota.plan, 'pro');
  assert.equal(proQuota.aiMonthlyLimit, stories.PRO_MONTHLY_AI_LIMIT);
  assert.equal(proQuota.activeStoriesLimit, stories.PRO_ACTIVE_STORIES_LIMIT);
  assert.ok(proQuota.aiMonthlyRemaining > 0);
  assert.deepEqual(proQuota.features, {
    customCta: true,
    whiteLabelBranding: true,
    hideScrollyFooter: true,
    allowedEmbedDomains: true,
  });

  // Pro user can publish a 4th story with all Pro settings enabled
  const proStory = await stories.createStory({
    ownerUserId: userId,
    title: 'Pro Story 4',
    language: 'en',
    cards: [SAMPLE_CARD],
    ctaConfig: { enabled: true, type: 'link', label: 'Read More', url: 'https://example.com' },
    brandTheme: {
      brandName: 'Acme Media',
      logoUrl: 'https://example.com/logo.png',
      hideBranding: true,
    },
    allowedEmbedDomains: ['acme.example.com'],
  });
  assert.equal(proStory.ok, true);
  if (proStory.ok) {
    assert.equal(proStory.story.ctaConfig?.enabled, true);
    assert.equal(proStory.story.brandTheme?.hideBranding, true);
    assert.equal(proStory.story.brandTheme?.brandName, 'Acme Media');
    assert.deepEqual(proStory.story.allowedEmbedDomains, ['acme.example.com']);
  }
});

test('createStudioWaitlistEntry persists structured leads in memory mode', async () => {
  const waitlist = await import('../lib/studioWaitlist.ts');
  const before = waitlist.listMemoryStudioWaitlistEntries().length;
  const entry = await waitlist.createStudioWaitlistEntry({
    userId: 'user-123',
    email: 'Creator@Studio.IO',
    name: 'Ada',
    triggerSource: 'ai_limit',
    currency: 'TRY',
    countryCode: 'TR',
    language: 'tr',
    organization: 'Daily Science',
  });

  assert.equal(entry.userId, 'user-123');
  assert.equal(entry.email, 'creator@studio.io');
  assert.equal(entry.triggerSource, 'ai_limit');
  assert.equal(entry.currency, 'TRY');
  assert.equal(entry.countryCode, 'TR');
  assert.equal(entry.language, 'tr');
  assert.equal(entry.organization, 'Daily Science');

  const after = waitlist.listMemoryStudioWaitlistEntries();
  assert.equal(after.length, before + 1);
});
