-- 007_story_subscribers.sql
-- Persist newsletter subscribers per story with canonical email deduplication.

CREATE TABLE IF NOT EXISTS public.story_subscribers (
  id BIGSERIAL PRIMARY KEY,
  story_id TEXT NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  canonical_email TEXT NOT NULL,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (story_id, canonical_email)
);

CREATE INDEX IF NOT EXISTS idx_story_subscribers_story_subscribed
  ON public.story_subscribers (story_id, subscribed_at DESC);
