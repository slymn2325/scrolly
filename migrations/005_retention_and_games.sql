-- 005_retention_and_games.sql
-- Guess histograms, myth/timeline/series payloads, and SM-2 spaced repetition queue.

ALTER TABLE public.facts
  ADD COLUMN IF NOT EXISTS guess_histogram JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS myth_fact_payload JSONB,
  ADD COLUMN IF NOT EXISTS timeline_payload JSONB,
  ADD COLUMN IF NOT EXISTS series_slug TEXT;

CREATE TABLE IF NOT EXISTS public.fact_guess_buckets (
  fact_slug TEXT NOT NULL,
  bucket_index INT NOT NULL,
  bucket_min NUMERIC,
  bucket_max NUMERIC,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (fact_slug, bucket_index)
);

CREATE TABLE IF NOT EXISTS public.user_srs_queue (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  ease_factor NUMERIC NOT NULL DEFAULT 2.5,
  interval_days INT NOT NULL DEFAULT 1,
  repetitions INT NOT NULL DEFAULT 0,
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (device_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_user_srs_queue_due
  ON public.user_srs_queue (device_id, next_review_at);
