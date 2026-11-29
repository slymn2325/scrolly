-- 006_studio_pro.sql
-- Studio Pro CTA & brand theme, story analytics events, live room rounds, and weekly digest opt-in.

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS cta_config JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS brand_theme JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_url TEXT;

CREATE TABLE IF NOT EXISTS public.story_events (
  id BIGSERIAL PRIMARY KEY,
  story_id TEXT NOT NULL,
  device_id TEXT,
  slide_index INT DEFAULT 0,
  event_type TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_story_events_story_created
  ON public.story_events (story_id, created_at DESC);

ALTER TABLE public.duel_rooms
  ADD COLUMN IF NOT EXISTS round_seconds INT DEFAULT 20,
  ADD COLUMN IF NOT EXISTS current_round INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_players INT DEFAULT 40;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS weekly_digest_opt_in BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS weekly_digest_last_sent_at TIMESTAMPTZ;
