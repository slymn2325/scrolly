-- 007_billing_and_lead_vault.sql
-- Merchant of Record subscriptions, idempotent webhook event log, and creator newsletter lead vault.

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  user_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'lemonsqueezy',
  provider_customer_id TEXT,
  provider_subscription_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'pro')),
  status TEXT NOT NULL DEFAULT 'expired' CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  currency TEXT NOT NULL DEFAULT 'USD',
  current_period_end TIMESTAMPTZ,
  portal_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_provider_sub
  ON public.user_subscriptions (provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.billing_webhook_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'lemonsqueezy',
  event_name TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.story_newsletter_leads (
  id BIGSERIAL PRIMARY KEY,
  story_id TEXT NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  subscriber_domain TEXT NOT NULL DEFAULT '',
  slide_index INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (story_id, email)
);

CREATE INDEX IF NOT EXISTS idx_story_newsletter_leads_story_created
  ON public.story_newsletter_leads (story_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_story_newsletter_leads_owner_created
  ON public.story_newsletter_leads (owner_user_id, created_at DESC);
