import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import {
  resolveRegionalPricing,
  type RegionalCurrencyCode,
  type RegionalPricingInfo,
} from '@/lib/regionalPricing';
import type { StoryPlan, SubscriptionStatus } from '@/types/story';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export type BillingProvider = 'lemonsqueezy' | 'paddle';

export interface UserSubscriptionRecord {
  userId: string;
  provider: BillingProvider;
  providerCustomerId: string | null;
  providerSubscriptionId: string | null;
  plan: StoryPlan;
  status: SubscriptionStatus;
  currency: string;
  currentPeriodEnd: string | null;
  portalUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

declare global {
  var __scrollyMemorySubscriptions: Map<string, UserSubscriptionRecord> | undefined;
  var __scrollyMemoryWebhookEvents: Set<string> | undefined;
}

function getMemorySubscriptionsMap(): Map<string, UserSubscriptionRecord> {
  if (!globalThis.__scrollyMemorySubscriptions) {
    globalThis.__scrollyMemorySubscriptions = new Map<string, UserSubscriptionRecord>();
  }
  return globalThis.__scrollyMemorySubscriptions;
}

function getMemoryWebhookEventsSet(): Set<string> {
  if (!globalThis.__scrollyMemoryWebhookEvents) {
    globalThis.__scrollyMemoryWebhookEvents = new Set<string>();
  }
  return globalThis.__scrollyMemoryWebhookEvents;
}

export function resetMemoryBillingStateForTests(): void {
  globalThis.__scrollyMemorySubscriptions = new Map<string, UserSubscriptionRecord>();
  globalThis.__scrollyMemoryWebhookEvents = new Set<string>();
}

export function resolveBillingProvider(): BillingProvider {
  const configured = (process.env.BILLING_PROVIDER || '').trim().toLowerCase();
  if (configured === 'paddle') return 'paddle';
  if (configured === 'lemonsqueezy') return 'lemonsqueezy';
  if (process.env.PADDLE_API_KEY && !process.env.LEMONSQUEEZY_API_KEY) {
    return 'paddle';
  }
  return 'lemonsqueezy';
}

export function isSubscriptionEntitledToPro(
  subscription: Pick<UserSubscriptionRecord, 'plan' | 'status' | 'currentPeriodEnd'> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!subscription || subscription.plan !== 'pro') return false;
  const nowMs = now.getTime();
  const periodEndMs = subscription.currentPeriodEnd
    ? Date.parse(subscription.currentPeriodEnd)
    : Number.NaN;

  if (subscription.status === 'active') {
    if (!Number.isNaN(periodEndMs) && periodEndMs <= nowMs) {
      return false;
    }
    return true;
  }

  if (subscription.status === 'canceled') {
    return !Number.isNaN(periodEndMs) && periodEndMs > nowMs;
  }

  return false;
}

interface SubscriptionDbRow {
  user_id: string;
  provider: string;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  plan: string;
  status: string;
  currency: string | null;
  current_period_end: Date | string | null;
  portal_url: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

function normalizePlan(raw: unknown): StoryPlan {
  return raw === 'pro' ? 'pro' : 'starter';
}

function normalizeStatus(raw: unknown): SubscriptionStatus {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (clean === 'active' || clean === 'on_trial' || clean === 'trialing') return 'active';
  if (clean === 'past_due' || clean === 'unpaid' || clean === 'paused') return 'past_due';
  if (clean === 'canceled' || clean === 'cancelled') return 'canceled';
  return 'expired';
}

function normalizeIsoOrNull(raw: unknown): string | null {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString();
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  return null;
}

function rowToSubscriptionRecord(row: SubscriptionDbRow): UserSubscriptionRecord {
  return {
    userId: row.user_id,
    provider: row.provider === 'paddle' ? 'paddle' : 'lemonsqueezy',
    providerCustomerId: row.provider_customer_id ?? null,
    providerSubscriptionId: row.provider_subscription_id ?? null,
    plan: normalizePlan(row.plan),
    status: normalizeStatus(row.status),
    currency: (row.currency || 'USD').trim().toUpperCase(),
    currentPeriodEnd: normalizeIsoOrNull(row.current_period_end),
    portalUrl: row.portal_url ?? null,
    createdAt: normalizeIsoOrNull(row.created_at) || new Date().toISOString(),
    updatedAt: normalizeIsoOrNull(row.updated_at) || new Date().toISOString(),
  };
}

export async function getUserSubscription(
  userId?: string | null
): Promise<UserSubscriptionRecord | null> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return null;

  if (!hasDatabaseUrl()) {
    const existing = getMemorySubscriptionsMap().get(cleanUserId);
    return existing ? { ...existing } : null;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<SubscriptionDbRow>(
    `SELECT user_id, provider, provider_customer_id, provider_subscription_id,
            plan, status, currency, current_period_end, portal_url, created_at, updated_at
     FROM user_subscriptions
     WHERE user_id = $1
     LIMIT 1`,
    [cleanUserId]
  );
  const row = res.rows[0];
  return row ? rowToSubscriptionRecord(row) : null;
}

export async function findSubscriptionByProviderSubscriptionId(
  providerSubscriptionId: string
): Promise<UserSubscriptionRecord | null> {
  const cleanSubId = String(providerSubscriptionId || '').trim();
  if (!cleanSubId) return null;

  if (!hasDatabaseUrl()) {
    for (const sub of getMemorySubscriptionsMap().values()) {
      if (sub.providerSubscriptionId === cleanSubId) {
        return { ...sub };
      }
    }
    return null;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<SubscriptionDbRow>(
    `SELECT user_id, provider, provider_customer_id, provider_subscription_id,
            plan, status, currency, current_period_end, portal_url, created_at, updated_at
     FROM user_subscriptions
     WHERE provider_subscription_id = $1
     LIMIT 1`,
    [cleanSubId]
  );
  const row = res.rows[0];
  return row ? rowToSubscriptionRecord(row) : null;
}

export async function isUserPro(userId?: string | null): Promise<boolean> {
  if (!userId || !String(userId).trim()) return false;
  const subscription = await getUserSubscription(userId);
  return isSubscriptionEntitledToPro(subscription);
}

export async function upsertUserSubscription(input: {
  userId: string;
  provider?: BillingProvider;
  providerCustomerId?: string | null;
  providerSubscriptionId?: string | null;
  plan: StoryPlan;
  status: SubscriptionStatus;
  currency?: string | null;
  currentPeriodEnd?: string | null;
  portalUrl?: string | null;
}): Promise<UserSubscriptionRecord> {
  const userId = String(input.userId || '').trim();
  if (!userId) {
    throw new Error('userId is required for upsertUserSubscription');
  }
  const provider: BillingProvider = input.provider === 'paddle' ? 'paddle' : 'lemonsqueezy';
  const plan = normalizePlan(input.plan);
  const status = normalizeStatus(input.status);
  const currency = (input.currency || 'USD').trim().toUpperCase().slice(0, 8) || 'USD';
  const currentPeriodEnd = normalizeIsoOrNull(input.currentPeriodEnd);
  const nowIso = new Date().toISOString();

  if (!hasDatabaseUrl()) {
    const map = getMemorySubscriptionsMap();
    const prev = map.get(userId);
    const record: UserSubscriptionRecord = {
      userId,
      provider,
      providerCustomerId: input.providerCustomerId ?? prev?.providerCustomerId ?? null,
      providerSubscriptionId: input.providerSubscriptionId ?? prev?.providerSubscriptionId ?? null,
      plan,
      status,
      currency,
      currentPeriodEnd: currentPeriodEnd ?? (status === 'expired' ? null : prev?.currentPeriodEnd ?? null),
      portalUrl: input.portalUrl ?? prev?.portalUrl ?? null,
      createdAt: prev?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    map.set(userId, record);
    return { ...record };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<SubscriptionDbRow>(
    `INSERT INTO user_subscriptions (
       user_id, provider, provider_customer_id, provider_subscription_id,
       plan, status, currency, current_period_end, portal_url, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       provider = EXCLUDED.provider,
       provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, user_subscriptions.provider_customer_id),
       provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, user_subscriptions.provider_subscription_id),
       plan = EXCLUDED.plan,
       status = EXCLUDED.status,
       currency = COALESCE(NULLIF(EXCLUDED.currency, ''), user_subscriptions.currency),
       current_period_end = COALESCE(EXCLUDED.current_period_end, user_subscriptions.current_period_end),
       portal_url = COALESCE(EXCLUDED.portal_url, user_subscriptions.portal_url),
       updated_at = NOW()
     RETURNING user_id, provider, provider_customer_id, provider_subscription_id,
               plan, status, currency, current_period_end, portal_url, created_at, updated_at`,
    [
      userId,
      provider,
      input.providerCustomerId ?? null,
      input.providerSubscriptionId ?? null,
      plan,
      status,
      currency,
      currentPeriodEnd,
      input.portalUrl ?? null,
    ]
  );
  return rowToSubscriptionRecord(res.rows[0]);
}

function safeTimingEqualHex(expectedHex: string, providedHex: string): boolean {
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanProvided = providedHex.trim().toLowerCase();
  if (!cleanExpected || !cleanProvided) return false;
  if (!/^[0-9a-f]+$/.test(cleanExpected) || !/^[0-9a-f]+$/.test(cleanProvided)) return false;
  if (cleanExpected.length !== cleanProvided.length || cleanExpected.length % 2 !== 0) {
    return false;
  }
  const expectedBuf = Buffer.from(cleanExpected, 'hex');
  const providedBuf = Buffer.from(cleanProvided, 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export function computeLemonSqueezySignature(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function computePaddleSignature(rawBody: string, ts: string, secret: string): string {
  return createHmac('sha256', secret).update(`${ts}:${rawBody}`, 'utf8').digest('hex');
}

export function verifyBillingWebhookSignature(params: {
  rawBody: string;
  headers: Headers;
}): { ok: true; provider: BillingProvider } | { ok: false; error: string } {
  const { rawBody, headers } = params;
  const lsSig = headers.get('x-signature')?.trim() || '';
  const paddleSig = headers.get('paddle-signature')?.trim() || '';

  if (paddleSig) {
    const secret =
      process.env.PADDLE_WEBHOOK_SECRET?.trim() ||
      process.env.BILLING_WEBHOOK_SECRET?.trim() ||
      '';
    if (!secret) return { ok: false, error: 'webhook_secret_not_configured' };

    const parts = Object.fromEntries(
      paddleSig.split(';').map((seg) => {
        const idx = seg.indexOf('=');
        return idx > 0 ? [seg.slice(0, idx).trim(), seg.slice(idx + 1).trim()] : ['', ''];
      })
    );
    const ts = parts.ts || '';
    const h1 = parts.h1 || '';
    if (!ts || !h1) return { ok: false, error: 'invalid_signature_header' };
    const expected = computePaddleSignature(rawBody, ts, secret);
    if (!safeTimingEqualHex(expected, h1)) {
      return { ok: false, error: 'invalid_signature' };
    }
    return { ok: true, provider: 'paddle' };
  }

  if (lsSig) {
    const secret =
      process.env.LEMONSQUEEZY_WEBHOOK_SECRET?.trim() ||
      process.env.BILLING_WEBHOOK_SECRET?.trim() ||
      '';
    if (!secret) return { ok: false, error: 'webhook_secret_not_configured' };
    const expected = computeLemonSqueezySignature(rawBody, secret);
    if (!safeTimingEqualHex(expected, lsSig)) {
      return { ok: false, error: 'invalid_signature' };
    }
    return { ok: true, provider: 'lemonsqueezy' };
  }

  return { ok: false, error: 'missing_signature' };
}

async function recordWebhookEventOnce(
  eventId: string,
  provider: BillingProvider,
  eventName: string
): Promise<boolean> {
  if (!hasDatabaseUrl()) {
    const set = getMemoryWebhookEventsSet();
    if (set.has(eventId)) return false;
    set.add(eventId);
    return true;
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<{ event_id: string }>(
    `INSERT INTO billing_webhook_events (event_id, provider, event_name)
     VALUES ($1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`,
    [eventId, provider, eventName]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function processBillingWebhook(params: {
  provider: BillingProvider;
  payload: Record<string, unknown>;
  rawBody: string;
}): Promise<
  | { ok: true; duplicate: boolean; ignored?: boolean; subscription?: UserSubscriptionRecord }
  | { ok: false; error: string }
> {
  const { provider, payload, rawBody } = params;

  if (provider === 'paddle') {
    const eventName = String(payload.event_type || '').trim().toLowerCase();
    const data =
      payload.data && typeof payload.data === 'object'
        ? (payload.data as Record<string, unknown>)
        : {};
    const customData =
      data.custom_data && typeof data.custom_data === 'object'
        ? (data.custom_data as Record<string, unknown>)
        : {};
    const eventId =
      String(payload.event_id || '').trim() ||
      createHash('sha256').update(`paddle:${rawBody}`).digest('hex');

    const isNew = await recordWebhookEventOnce(eventId, 'paddle', eventName || 'unknown');
    if (!isNew) {
      return { ok: true, duplicate: true };
    }

    if (!eventName.startsWith('subscription.')) {
      return { ok: true, duplicate: false, ignored: true };
    }

    const providerSubscriptionId = data.id ? String(data.id) : null;
    const providerCustomerId = data.customer_id ? String(data.customer_id) : null;
    let userId = String(customData.user_id || customData.userId || '').trim();
    if (!userId && providerSubscriptionId) {
      const existing = await findSubscriptionByProviderSubscriptionId(providerSubscriptionId);
      userId = existing?.userId || '';
    }
    if (!userId) {
      return { ok: false, error: 'missing_user_id' };
    }

    const billingPeriod =
      data.current_billing_period && typeof data.current_billing_period === 'object'
        ? (data.current_billing_period as Record<string, unknown>)
        : {};
    const currentPeriodEnd = normalizeIsoOrNull(
      billingPeriod.ends_at ?? data.next_billed_at ?? data.canceled_at
    );
    const currency = String(data.currency_code || customData.currency || 'USD').toUpperCase();

    let status: SubscriptionStatus = normalizeStatus(data.status);
    if (eventName === 'subscription.past_due') status = 'past_due';
    if (eventName === 'subscription.canceled') {
      const periodEndMs = currentPeriodEnd ? Date.parse(currentPeriodEnd) : Number.NaN;
      status = !Number.isNaN(periodEndMs) && periodEndMs > Date.now() ? 'canceled' : 'expired';
    }
    if (eventName === 'subscription.activated' || eventName === 'subscription.created') {
      status = 'active';
    }
    const plan: StoryPlan = status === 'expired' ? 'starter' : 'pro';

    const subscription = await upsertUserSubscription({
      userId,
      provider: 'paddle',
      providerCustomerId,
      providerSubscriptionId,
      plan,
      status,
      currency,
      currentPeriodEnd,
    });
    return { ok: true, duplicate: false, subscription };
  }

  // Lemon Squeezy webhook format
  const meta =
    payload.meta && typeof payload.meta === 'object'
      ? (payload.meta as Record<string, unknown>)
      : {};
  const customData =
    meta.custom_data && typeof meta.custom_data === 'object'
      ? (meta.custom_data as Record<string, unknown>)
      : {};
  const data =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : {};
  const attributes =
    data.attributes && typeof data.attributes === 'object'
      ? (data.attributes as Record<string, unknown>)
      : {};
  const urls =
    attributes.urls && typeof attributes.urls === 'object'
      ? (attributes.urls as Record<string, unknown>)
      : {};

  const eventName = String(meta.event_name || '').trim().toLowerCase();
  const explicitEventId = String(meta.event_id || payload.event_id || '').trim();
  const eventId =
    explicitEventId || createHash('sha256').update(`lemonsqueezy:${rawBody}`).digest('hex');

  const isNew = await recordWebhookEventOnce(eventId, 'lemonsqueezy', eventName || 'unknown');
  if (!isNew) {
    return { ok: true, duplicate: true };
  }

  if (!eventName.startsWith('subscription_')) {
    return { ok: true, duplicate: false, ignored: true };
  }

  const providerSubscriptionId = data.id ? String(data.id) : null;
  const providerCustomerId =
    attributes.customer_id !== undefined && attributes.customer_id !== null
      ? String(attributes.customer_id)
      : null;

  let userId = String(customData.user_id || customData.userId || '').trim();
  if (!userId && providerSubscriptionId) {
    const existing = await findSubscriptionByProviderSubscriptionId(providerSubscriptionId);
    userId = existing?.userId || '';
  }
  if (!userId) {
    return { ok: false, error: 'missing_user_id' };
  }

  const rawStatus = attributes.status;
  let status: SubscriptionStatus = normalizeStatus(rawStatus);
  if (eventName === 'subscription_expired') {
    status = 'expired';
  } else if (eventName === 'subscription_cancelled') {
    status = 'canceled';
  } else if (eventName === 'subscription_payment_failed') {
    status = 'past_due';
  } else if (
    eventName === 'subscription_created' ||
    eventName === 'subscription_resumed' ||
    eventName === 'subscription_payment_success'
  ) {
    status = rawStatus ? normalizeStatus(rawStatus) : 'active';
  }

  const plan: StoryPlan = status === 'expired' ? 'starter' : 'pro';
  const currentPeriodEnd = normalizeIsoOrNull(
    attributes.ends_at ?? attributes.renews_at ?? attributes.trial_ends_at
  );
  const currency = String(attributes.currency || customData.currency || 'USD').toUpperCase();
  const portalUrl =
    typeof urls.customer_portal === 'string' && /^https:\/\//i.test(urls.customer_portal)
      ? urls.customer_portal
      : null;

  const subscription = await upsertUserSubscription({
    userId,
    provider: 'lemonsqueezy',
    providerCustomerId,
    providerSubscriptionId,
    plan,
    status,
    currency,
    currentPeriodEnd,
    portalUrl,
  });

  return { ok: true, duplicate: false, subscription };
}

function resolveLemonSqueezyVariantId(currency: RegionalCurrencyCode): string {
  const rawMap = process.env.LEMONSQUEEZY_VARIANT_MAP_JSON?.trim();
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as Record<string, unknown>;
      const mapped = parsed[currency];
      if (typeof mapped === 'string' && mapped.trim()) return mapped.trim();
      if (typeof mapped === 'number' && Number.isFinite(mapped)) return String(mapped);
    } catch {
      // Ignore malformed JSON map and fall back to default variant ID
    }
  }
  return process.env.LEMONSQUEEZY_PRO_VARIANT_ID?.trim() || '';
}

function resolvePaddlePriceId(currency: RegionalCurrencyCode): string {
  const rawMap = process.env.PADDLE_PRICE_MAP_JSON?.trim();
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as Record<string, unknown>;
      const mapped = parsed[currency];
      if (typeof mapped === 'string' && mapped.trim()) return mapped.trim();
    } catch {
      // Ignore malformed JSON map and fall back to default price ID
    }
  }
  return process.env.PADDLE_PRO_PRICE_ID?.trim() || '';
}

export async function createBillingCheckoutSession(params: {
  userId: string;
  email: string;
  countryCode?: string | null;
  language?: 'tr' | 'en';
  currencyOverride?: RegionalCurrencyCode | null;
  origin?: string;
}): Promise<
  | {
      ok: true;
      checkoutUrl: string;
      provider: BillingProvider;
      pricing: RegionalPricingInfo;
    }
  | { ok: false; error: string; pricing: RegionalPricingInfo }
> {
  const pricing = resolveRegionalPricing({
    countryCode: params.countryCode,
    language: params.language ?? 'en',
    currencyOverride: params.currencyOverride ?? null,
  });

  const safeOrigin =
    params.origin && /^https?:\/\//i.test(params.origin)
      ? params.origin.replace(/\/+$/, '')
      : PUBLIC_SITE_ORIGIN;
  const redirectUrl = `${safeOrigin}/studio?billing=success`;
  const provider = resolveBillingProvider();

  if (provider === 'paddle') {
    const apiKey = process.env.PADDLE_API_KEY?.trim();
    const priceId = resolvePaddlePriceId(pricing.currency);
    if (!apiKey || !priceId) {
      return { ok: false, error: 'billing_not_configured', pricing };
    }
    const apiBase =
      process.env.PADDLE_ENV === 'sandbox'
        ? 'https://sandbox-api.paddle.com'
        : 'https://api.paddle.com';

    const res = await fetch(`${apiBase}/transactions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [{ price_id: priceId, quantity: 1 }],
        currency_code: pricing.currency,
        custom_data: {
          user_id: params.userId,
          currency: pricing.currency,
          country_code: pricing.countryCode,
        },
        checkout: {
          url: redirectUrl,
        },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: 'checkout_provider_error', pricing };
    }
    const json = (await res.json()) as { data?: { checkout?: { url?: string } } };
    const checkoutUrl = json.data?.checkout?.url;
    if (!checkoutUrl) {
      return { ok: false, error: 'checkout_url_missing', pricing };
    }
    return { ok: true, checkoutUrl, provider: 'paddle', pricing };
  }

  // Lemon Squeezy REST API
  const apiKey = process.env.LEMONSQUEEZY_API_KEY?.trim();
  const storeId = process.env.LEMONSQUEEZY_STORE_ID?.trim();
  const variantId = resolveLemonSqueezyVariantId(pricing.currency);

  if (apiKey && storeId && variantId) {
    const res = await fetch('https://api.lemonsqueezy.com/v1/checkouts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
      },
      body: JSON.stringify({
        data: {
          type: 'checkouts',
          attributes: {
            product_options: {
              redirect_url: redirectUrl,
              enabled_variants: [Number(variantId) || variantId],
            },
            checkout_data: {
              email: params.email,
              custom: {
                user_id: params.userId,
                currency: pricing.currency,
                country_code: pricing.countryCode,
              },
            },
          },
          relationships: {
            store: {
              data: { type: 'stores', id: storeId },
            },
            variant: {
              data: { type: 'variants', id: variantId },
            },
          },
        },
      }),
    });

    if (!res.ok) {
      return { ok: false, error: 'checkout_provider_error', pricing };
    }
    const json = (await res.json()) as { data?: { attributes?: { url?: string } } };
    const checkoutUrl = json.data?.attributes?.url;
    if (!checkoutUrl) {
      return { ok: false, error: 'checkout_url_missing', pricing };
    }
    return { ok: true, checkoutUrl, provider: 'lemonsqueezy', pricing };
  }

  // Fallback to direct hosted Lemon Squeezy checkout URL if configured
  const hostedUrl = process.env.LEMONSQUEEZY_CHECKOUT_URL?.trim();
  if (hostedUrl && /^https:\/\//i.test(hostedUrl)) {
    const url = new URL(hostedUrl);
    url.searchParams.set('checkout[email]', params.email);
    url.searchParams.set('checkout[custom][user_id]', params.userId);
    url.searchParams.set('checkout[custom][currency]', pricing.currency);
    url.searchParams.set('checkout[custom][country_code]', pricing.countryCode);
    return {
      ok: true,
      checkoutUrl: url.toString(),
      provider: 'lemonsqueezy',
      pricing,
    };
  }

  return { ok: false, error: 'billing_not_configured', pricing };
}

export async function createBillingPortalSession(
  userId: string
): Promise<{ ok: true; portalUrl: string } | { ok: false; error: string }> {
  const subscription = await getUserSubscription(userId);
  if (!subscription) {
    return { ok: false, error: 'no_subscription' };
  }

  if (subscription.provider === 'lemonsqueezy' && subscription.providerSubscriptionId) {
    const apiKey = process.env.LEMONSQUEEZY_API_KEY?.trim();
    if (apiKey) {
      const res = await fetch(
        `https://api.lemonsqueezy.com/v1/subscriptions/${encodeURIComponent(
          subscription.providerSubscriptionId
        )}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/vnd.api+json',
          },
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: { attributes?: { urls?: { customer_portal?: string } } };
        };
        const freshUrl = json.data?.attributes?.urls?.customer_portal;
        if (freshUrl && /^https:\/\//i.test(freshUrl)) {
          return { ok: true, portalUrl: freshUrl };
        }
      }
    }
  }

  if (subscription.provider === 'paddle' && subscription.providerCustomerId) {
    const apiKey = process.env.PADDLE_API_KEY?.trim();
    if (apiKey) {
      const apiBase =
        process.env.PADDLE_ENV === 'sandbox'
          ? 'https://sandbox-api.paddle.com'
          : 'https://api.paddle.com';
      const res = await fetch(
        `${apiBase}/customers/${encodeURIComponent(subscription.providerCustomerId)}/portal-sessions`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            subscription_ids: subscription.providerSubscriptionId
              ? [subscription.providerSubscriptionId]
              : undefined,
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: { urls?: { general?: { overview?: string } } };
        };
        const overviewUrl = json.data?.urls?.general?.overview;
        if (overviewUrl && /^https:\/\//i.test(overviewUrl)) {
          return { ok: true, portalUrl: overviewUrl };
        }
      }
    }
  }

  if (subscription.portalUrl && /^https:\/\//i.test(subscription.portalUrl)) {
    return { ok: true, portalUrl: subscription.portalUrl };
  }

  return { ok: false, error: 'portal_unavailable' };
}
