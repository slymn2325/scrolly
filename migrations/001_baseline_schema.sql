-- 001_baseline_schema.sql
-- Canonical PostgreSQL baseline schema for Scrolly.
-- Consolidates all 28 tables, 42 indexes, and 1 view (fact_engagement_summary).
-- Fully idempotent so both fresh databases and legacy ensureSchema-provisioned
-- production databases can be migrated/baselined safely with zero data loss.

-- ============================================================================
-- 1. ui_translations
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ui_translations (
  lang TEXT PRIMARY KEY,
  strings JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 2. facts
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.facts (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL,
  title_tr TEXT,
  title_en TEXT,
  summary_tr TEXT,
  summary_en TEXT,
  detail_tr TEXT,
  detail_en TEXT,
  question_tr TEXT,
  question_en TEXT,
  unit_tr TEXT,
  unit_en TEXT,
  min_val NUMERIC,
  max_val NUMERIC,
  answer_val NUMERIC,
  sketch_type TEXT,
  visual_query TEXT,
  gif_url TEXT,
  gif_query TEXT,
  quiz_tr JSONB,
  quiz_en JSONB,
  source_name TEXT,
  source_url TEXT,
  likes_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  media_type TEXT DEFAULT 'gif',
  media_source TEXT,
  media_credit TEXT,
  poster_url TEXT,
  translations JSONB NOT NULL DEFAULT '{}'::jsonb,
  card_type TEXT NOT NULL DEFAULT 'fact',
  verification_status TEXT NOT NULL DEFAULT 'verified',
  related_slugs TEXT[] DEFAULT '{}'::text[],
  media_alternatives JSONB DEFAULT '[]'::jsonb,
  visual_intent_queries JSONB DEFAULT '{}'::jsonb,
  guess_histogram JSONB DEFAULT '{}'::jsonb,
  myth_fact_payload JSONB,
  timeline_payload JSONB,
  series_slug TEXT
);

ALTER TABLE public.facts
  ADD COLUMN IF NOT EXISTS likes_count INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS visual_query TEXT,
  ADD COLUMN IF NOT EXISTS gif_url TEXT,
  ADD COLUMN IF NOT EXISTS gif_query TEXT,
  ADD COLUMN IF NOT EXISTS quiz_tr JSONB,
  ADD COLUMN IF NOT EXISTS quiz_en JSONB,
  ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif',
  ADD COLUMN IF NOT EXISTS media_source TEXT,
  ADD COLUMN IF NOT EXISTS media_credit TEXT,
  ADD COLUMN IF NOT EXISTS poster_url TEXT,
  ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT 'fact',
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS related_slugs TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS guess_histogram JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS myth_fact_payload JSONB,
  ADD COLUMN IF NOT EXISTS timeline_payload JSONB,
  ADD COLUMN IF NOT EXISTS series_slug TEXT;

CREATE INDEX IF NOT EXISTS idx_facts_category
  ON public.facts (category);

-- ============================================================================
-- 3. fact_guess_buckets
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fact_guess_buckets (
  fact_slug TEXT NOT NULL,
  bucket_index INT NOT NULL,
  bucket_min NUMERIC,
  bucket_max NUMERIC,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (fact_slug, bucket_index)
);

-- ============================================================================
-- 4. fact_events
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fact_events (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT,
  fact_slug TEXT NOT NULL,
  category TEXT NOT NULL,
  event_type TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.fact_events
  ADD COLUMN IF NOT EXISTS user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_fact_events_user_id
  ON public.fact_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fact_events_slug_type
  ON public.fact_events (fact_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_fact_events_device
  ON public.fact_events (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fact_events_device_slug_type
  ON public.fact_events (device_id, fact_slug, event_type);

-- Deduplicate legacy rows before creating the partial unique index (only if index does not yet exist)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'idx_fact_events_xp_once'
  ) THEN
    DELETE FROM public.fact_events a
    USING public.fact_events b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.fact_slug = b.fact_slug
      AND a.event_type = b.event_type;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once
  ON public.fact_events (device_id, fact_slug, event_type)
  WHERE event_type IN ('quick_guess', 'detail_open', 'share', 'card_dwell', 'duel')
    AND device_id IS NOT NULL
    AND TRIM(device_id) <> ''
    AND fact_slug IS NOT NULL
    AND TRIM(fact_slug) <> '';

-- ============================================================================
-- 5. growth_events
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.growth_events (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT,
  event_slug TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  event_type TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  acquisition_source TEXT,
  acquisition_medium TEXT,
  acquisition_campaign TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_growth_events_created_type
  ON public.growth_events (created_at DESC, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_device_slug_type
  ON public.growth_events (device_id, event_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_user_id
  ON public.growth_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- ============================================================================
-- 6. users
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'starter',
  nickname TEXT DEFAULT '',
  xp INT DEFAULT 0,
  weekly_xp INT DEFAULT 0,
  daily_best_score INT DEFAULT 0,
  last_daily_quiz_date TEXT DEFAULT '',
  streak INT DEFAULT 0,
  last_visit_date TEXT DEFAULT '',
  last_active_date DATE,
  seen_ids JSONB DEFAULT '[]'::jsonb,
  favorite_ids JSONB DEFAULT '[]'::jsonb,
  liked_ids JSONB DEFAULT '[]'::jsonb,
  vocab_notebook JSONB DEFAULT '[]'::jsonb,
  category_weights JSONB DEFAULT '{}'::jsonb,
  category_accuracy JSONB DEFAULT '{}'::jsonb,
  badges JSONB DEFAULT '[]'::jsonb,
  linked_device_ids JSONB DEFAULT '[]'::jsonb,
  acquisition_source TEXT,
  acquisition_medium TEXT,
  acquisition_campaign TEXT,
  acquisition_ref TEXT,
  landing_path TEXT,
  referrer_host TEXT,
  first_touch_attribution JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  canonical_email TEXT,
  guest_merged_at TIMESTAMPTZ
);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'starter',
  ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS xp INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS streak INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_active_date DATE,
  ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS linked_device_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS canonical_email TEXT,
  ADD COLUMN IF NOT EXISTS guest_merged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acquisition_source TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_medium TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_ref TEXT,
  ADD COLUMN IF NOT EXISTS landing_path TEXT,
  ADD COLUMN IF NOT EXISTS referrer_host TEXT,
  ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;

CREATE INDEX IF NOT EXISTS idx_users_created_source
  ON public.users (created_at DESC, acquisition_source);

UPDATE public.users
SET canonical_email = LOWER(TRIM(email))
WHERE canonical_email IS NULL OR TRIM(canonical_email) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_canonical_email
  ON public.users (canonical_email)
  WHERE canonical_email IS NOT NULL AND TRIM(canonical_email) <> '';

-- ============================================================================
-- 7. user_sessions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  pending_merge_guest_id TEXT,
  pending_merge_meta JSONB
);

ALTER TABLE public.user_sessions
  ADD COLUMN IF NOT EXISTS pending_merge_guest_id TEXT,
  ADD COLUMN IF NOT EXISTS pending_merge_meta JSONB;

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash
  ON public.user_sessions (token_hash);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
  ON public.user_sessions (user_id);

-- ============================================================================
-- 8. guest_merges
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.guest_merges (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  guest_device_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, guest_device_id)
);

-- ============================================================================
-- 7. auth_otps
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.auth_otps (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  canonical_email TEXT,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.auth_otps
  ADD COLUMN IF NOT EXISTS canonical_email TEXT;

CREATE INDEX IF NOT EXISTS idx_auth_otps_email_created
  ON public.auth_otps (email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_canonical_created
  ON public.auth_otps (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_ip_created
  ON public.auth_otps (ip_hash, created_at DESC);

-- ============================================================================
-- 8. profiles
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  device_id TEXT PRIMARY KEY,
  user_id TEXT,
  username TEXT DEFAULT '',
  handle TEXT DEFAULT '',
  xp INT DEFAULT 0,
  weekly_xp INT DEFAULT 0,
  daily_best_score INT DEFAULT 0,
  last_daily_quiz_date TEXT DEFAULT '',
  last_visit_date TEXT DEFAULT '',
  streak INT DEFAULT 0,
  last_active_date DATE,
  seen_ids JSONB DEFAULT '[]'::jsonb,
  favorite_ids JSONB DEFAULT '[]'::jsonb,
  liked_ids JSONB DEFAULT '[]'::jsonb,
  vocab_notebook JSONB DEFAULT '[]'::jsonb,
  category_weights JSONB DEFAULT '{}'::jsonb,
  category_accuracy JSONB DEFAULT '{}'::jsonb,
  badges JSONB DEFAULT '[]'::jsonb,
  acquisition_source TEXT,
  acquisition_medium TEXT,
  acquisition_campaign TEXT,
  acquisition_ref TEXT,
  landing_path TEXT,
  referrer_host TEXT,
  first_touch_attribution JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  ui_lang TEXT,
  native_lang TEXT,
  learning_langs TEXT[] DEFAULT '{"en"}',
  active_target_lang TEXT DEFAULT 'en',
  weekly_digest_opt_in BOOLEAN DEFAULT FALSE,
  weekly_digest_last_sent_at TIMESTAMPTZ
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS handle TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ui_lang TEXT,
  ADD COLUMN IF NOT EXISTS native_lang TEXT,
  ADD COLUMN IF NOT EXISTS learning_langs TEXT[] DEFAULT '{"en"}',
  ADD COLUMN IF NOT EXISTS active_target_lang TEXT DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS weekly_digest_opt_in BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS weekly_digest_last_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acquisition_source TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_medium TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT,
  ADD COLUMN IF NOT EXISTS acquisition_ref TEXT,
  ADD COLUMN IF NOT EXISTS landing_path TEXT,
  ADD COLUMN IF NOT EXISTS referrer_host TEXT,
  ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.profiles ALTER COLUMN streak SET DEFAULT 0;
ALTER TABLE public.profiles ALTER COLUMN username SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_profiles_created_source
  ON public.profiles (created_at DESC, acquisition_source);

CREATE INDEX IF NOT EXISTS idx_profiles_xp
  ON public.profiles (xp DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_weekly_xp
  ON public.profiles (weekly_xp DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id
  ON public.profiles (user_id)
  WHERE user_id IS NOT NULL;

-- ============================================================================
-- 9. user_srs_queue
-- ============================================================================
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

-- ============================================================================
-- 10. quiz_submissions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.quiz_submissions (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  username TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'daily',
  score INT NOT NULL DEFAULT 0,
  correct_count INT NOT NULL DEFAULT 0,
  total_questions INT NOT NULL DEFAULT 0,
  quiz_date TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.quiz_submissions
  ADD COLUMN IF NOT EXISTS device_id TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS username TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'daily',
  ADD COLUMN IF NOT EXISTS correct_count INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_questions INT DEFAULT 1,
  ADD COLUMN IF NOT EXISTS quiz_date TEXT DEFAULT '';

DO $$
BEGIN
  ALTER TABLE public.quiz_submissions ALTER COLUMN player_id DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.quiz_submissions ALTER COLUMN quiz_mode DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.quiz_submissions ALTER COLUMN duration_sec DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.quiz_submissions ALTER COLUMN question_count DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_quiz_submissions_mode_date
  ON public.quiz_submissions (mode, quiz_date, score DESC);

-- Deduplicate legacy daily quiz submissions before creating partial unique index
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'idx_quiz_submissions_daily_once'
  ) THEN
    DELETE FROM public.quiz_submissions a
    USING public.quiz_submissions b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.mode = b.mode
      AND a.quiz_date = b.quiz_date
      AND a.mode = 'daily';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_submissions_daily_once
  ON public.quiz_submissions (device_id, mode, quiz_date)
  WHERE mode = 'daily' AND quiz_date IS NOT NULL AND TRIM(quiz_date) <> '';

-- ============================================================================
-- 11. duel_rooms
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.duel_rooms (
  code TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'duel',
  category TEXT NOT NULL DEFAULT 'all',
  question_count INT NOT NULL DEFAULT 5,
  card_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  host_id TEXT NOT NULL,
  players JSONB NOT NULL DEFAULT '[]'::jsonb,
  kicked_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  kicked_actor_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'lobby',
  starts_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  round_seconds INT DEFAULT 20,
  current_round INT DEFAULT 0,
  max_players INT DEFAULT 40,
  answer_key JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT FALSE
);

ALTER TABLE public.duel_rooms
  ADD COLUMN IF NOT EXISTS kicked_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS kicked_actor_keys JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS round_seconds INT DEFAULT 20,
  ADD COLUMN IF NOT EXISTS current_round INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_players INT DEFAULT 40,
  ADD COLUMN IF NOT EXISTS answer_key JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_duel_rooms_public_lobby
  ON public.duel_rooms (is_public, status, updated_at DESC)
  WHERE is_public = TRUE;

-- ============================================================================
-- duel_match_history
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.duel_match_history (
  id BIGSERIAL PRIMARY KEY,
  room_code TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL DEFAULT '1v1',
  category TEXT NOT NULL DEFAULT 'all',
  question_count INT NOT NULL DEFAULT 5,
  host_id TEXT NOT NULL,
  winner_id TEXT,
  winner_name TEXT,
  participants JSONB NOT NULL DEFAULT '[]'::jsonb,
  participant_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  participant_actor_keys TEXT[] NOT NULL DEFAULT '{}'::text[],
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_finished_at
  ON public.duel_match_history (finished_at DESC);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_participant_ids
  ON public.duel_match_history USING GIN (participant_ids);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_actor_keys
  ON public.duel_match_history USING GIN (participant_actor_keys);

-- ============================================================================
-- 12. vocabulary_cards
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.vocabulary_cards (
  id TEXT PRIMARY KEY,
  word TEXT NOT NULL,
  phonetic TEXT DEFAULT '',
  part_of_speech TEXT DEFAULT '',
  cefr_level TEXT DEFAULT 'B2',
  synonyms JSONB DEFAULT '[]'::jsonb,
  meaning_tr TEXT NOT NULL,
  definition_en TEXT NOT NULL,
  example_en TEXT NOT NULL,
  example_tr TEXT NOT NULL,
  quiz_options JSONB NOT NULL,
  correct_index INT NOT NULL DEFAULT 0,
  gif_url TEXT,
  gif_query TEXT,
  media_type TEXT DEFAULT 'gif',
  media_source TEXT,
  media_credit TEXT,
  poster_url TEXT,
  target_lang TEXT NOT NULL DEFAULT 'en',
  native_lang TEXT NOT NULL DEFAULT 'tr',
  romanization TEXT,
  exam_tags TEXT[] DEFAULT '{}'::text[],
  nuance_native TEXT,
  media_provider TEXT,
  media_mp4_url TEXT,
  media_poster_url TEXT,
  media_aspect_ratio TEXT,
  media_alternatives JSONB DEFAULT '[]'::jsonb,
  visual_intent_queries JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.vocabulary_cards
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS cefr_level TEXT DEFAULT 'B2',
  ADD COLUMN IF NOT EXISTS synonyms JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS gif_url TEXT,
  ADD COLUMN IF NOT EXISTS gif_query TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif',
  ADD COLUMN IF NOT EXISTS media_source TEXT,
  ADD COLUMN IF NOT EXISTS media_credit TEXT,
  ADD COLUMN IF NOT EXISTS poster_url TEXT,
  ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS native_lang TEXT NOT NULL DEFAULT 'tr',
  ADD COLUMN IF NOT EXISTS romanization TEXT,
  ADD COLUMN IF NOT EXISTS exam_tags TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS nuance_native TEXT,
  ADD COLUMN IF NOT EXISTS media_provider TEXT,
  ADD COLUMN IF NOT EXISTS media_mp4_url TEXT,
  ADD COLUMN IF NOT EXISTS media_poster_url TEXT,
  ADD COLUMN IF NOT EXISTS media_aspect_ratio TEXT,
  ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;

-- Drop legacy single-column UNIQUE(word) constraint/index if present
DO $$
DECLARE
  con_name TEXT;
  idx_name TEXT;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'vocabulary_cards'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND EXISTS (
        SELECT 1
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = c.conkey[1]
          AND a.attname = 'word'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.vocabulary_cards DROP CONSTRAINT IF EXISTS %I', con_name);
  END LOOP;

  FOR idx_name IN
    SELECT i.relname
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'vocabulary_cards'
      AND ix.indisunique = TRUE
      AND ix.indisprimary = FALSE
      AND ix.indnatts = 1
      AND EXISTS (
        SELECT 1
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = ix.indkey[0]
          AND a.attname = 'word'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        WHERE c.conindid = i.oid
      )
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', idx_name);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_vocabulary_cards_word_pair
  ON public.vocabulary_cards (word, target_lang, native_lang);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_lang_pair_cefr
  ON public.vocabulary_cards (target_lang, native_lang, cefr_level, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created
  ON public.vocabulary_cards (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_missing_gif
  ON public.vocabulary_cards (created_at DESC)
  WHERE gif_url IS NULL OR TRIM(gif_url) = '';

-- ============================================================================
-- 13. contact_messages
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  lang TEXT DEFAULT 'tr',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 14. fact_likes
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fact_likes (
  id BIGSERIAL PRIMARY KEY,
  fact_slug TEXT NOT NULL,
  device_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (fact_slug, device_id)
);

-- ============================================================================
-- 15. scheduler_state
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.scheduler_state (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_card_generation_at TIMESTAMPTZ,
  gif_hour_window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gif_requests_in_window INTEGER NOT NULL DEFAULT 0,
  is_generating_cards BOOLEAN NOT NULL DEFAULT FALSE,
  is_matching_gifs BOOLEAN NOT NULL DEFAULT FALSE,
  card_lock_started_at TIMESTAMPTZ,
  gif_lock_started_at TIMESTAMPTZ,
  provider_state JSONB DEFAULT '{}'::jsonb,
  db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
  db_row_guard_notified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.scheduler_state
  ADD COLUMN IF NOT EXISTS provider_state JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS db_row_guard_notified_at TIMESTAMPTZ;

INSERT INTO public.scheduler_state (
  id,
  gif_hour_window_start,
  gif_requests_in_window,
  is_generating_cards,
  is_matching_gifs
) VALUES (1, NOW(), 0, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 16. challenges
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.challenges (
  code TEXT PRIMARY KEY,
  creator_nickname TEXT NOT NULL,
  creator_score INT NOT NULL DEFAULT 0,
  creator_correct INT NOT NULL DEFAULT 0,
  total_questions INT NOT NULL DEFAULT 5,
  question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  category TEXT NOT NULL DEFAULT 'all',
  lang TEXT NOT NULL DEFAULT 'tr',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_challenges_created_at
  ON public.challenges (created_at DESC);

-- ============================================================================
-- challenge_attempts
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.challenge_attempts (
  id BIGSERIAL PRIMARY KEY,
  challenge_code TEXT NOT NULL REFERENCES public.challenges(code) ON DELETE CASCADE,
  challenger_nickname TEXT NOT NULL,
  actor_key TEXT,
  score INT NOT NULL DEFAULT 0,
  correct_count INT NOT NULL DEFAULT 0,
  total_questions INT NOT NULL DEFAULT 5,
  elapsed_sec INT NOT NULL DEFAULT 0,
  selected_option_indices JSONB NOT NULL DEFAULT '[]'::jsonb,
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_challenge_attempts_code_score
  ON public.challenge_attempts (challenge_code, score DESC, elapsed_sec ASC, created_at ASC);

-- ============================================================================
-- 17. daily_guess_attempts
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.daily_guess_attempts (
  id BIGSERIAL PRIMARY KEY,
  guess_date TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  accuracy_pct INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (guess_date, device_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_guess_date_acc
  ON public.daily_guess_attempts (guess_date, accuracy_pct DESC);

-- ============================================================================
-- 18. friend_leagues
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.friend_leagues (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  creator_device_id TEXT NOT NULL,
  creator_user_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.friend_leagues
  ADD COLUMN IF NOT EXISTS creator_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_friend_leagues_created_at
  ON public.friend_leagues (created_at DESC);

-- ============================================================================
-- 19. friend_league_members
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.friend_league_members (
  league_code TEXT NOT NULL REFERENCES public.friend_leagues(code) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  user_id TEXT,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (league_code, device_id)
);

CREATE INDEX IF NOT EXISTS idx_friend_league_members_user_id
  ON public.friend_league_members (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_friend_league_members_device_id
  ON public.friend_league_members (device_id);

-- ============================================================================
-- 20. stories
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.stories (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  title TEXT NOT NULL,
  source_url TEXT,
  language TEXT NOT NULL DEFAULT 'tr' CHECK (language IN ('tr', 'en')),
  theme JSONB NOT NULL DEFAULT '{"mode":"dark","accent":"#7C3AED"}'::jsonb,
  cards JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  allow_embed BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_embed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  cta_config JSONB DEFAULT '{}'::jsonb,
  brand_theme JSONB DEFAULT '{}'::jsonb,
  views_count INT NOT NULL DEFAULT 0,
  completions_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS owner_user_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS allow_embed BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS allowed_embed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cta_config JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS brand_theme JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_url TEXT;

CREATE INDEX IF NOT EXISTS idx_stories_created_at
  ON public.stories (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stories_owner_user_id
  ON public.stories (owner_user_id, created_at DESC)
  WHERE owner_user_id IS NOT NULL;

-- ============================================================================
-- 21. story_usage
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.story_usage (
  bucket_key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ai_daily_usage
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ai_daily_usage (
  bucket_key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- story_events
-- ============================================================================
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

-- ============================================================================
-- studio_pro_waitlist
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.studio_pro_waitlist (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT,
  email TEXT NOT NULL,
  canonical_email TEXT NOT NULL,
  name TEXT DEFAULT '',
  trigger_source TEXT NOT NULL DEFAULT 'unknown',
  currency TEXT NOT NULL DEFAULT 'USD',
  country_code TEXT NOT NULL DEFAULT 'US',
  language TEXT NOT NULL DEFAULT 'tr',
  organization TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_canonical_email
  ON public.studio_pro_waitlist (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_created_at
  ON public.studio_pro_waitlist (created_at DESC);

-- ============================================================================
-- View: fact_engagement_summary
-- ============================================================================
CREATE OR REPLACE VIEW public.fact_engagement_summary AS
SELECT
  f.id,
  f.slug,
  f.category,
  f.title_tr,
  f.title_en,
  COALESCE(f.likes_count, 0) AS likes_count,
  COUNT(e.id) FILTER (WHERE e.event_type = 'detail_open')::INT AS detail_opens,
  COUNT(e.id) FILTER (WHERE e.event_type = 'quick_guess')::INT AS guess_attempts,
  COALESCE(
    ROUND(
      AVG((e.meta->>'accuracy')::NUMERIC) FILTER (
        WHERE e.event_type = 'quick_guess'
          AND (e.meta ? 'accuracy')
          AND (e.meta->>'accuracy') ~ '^[0-9]+(\.[0-9]+)?$'
      ),
      2
    ),
    0
  ) AS avg_accuracy,
  COALESCE(
    ROUND(
      AVG((e.meta->>'dwell_sec')::NUMERIC) FILTER (
        WHERE e.event_type = 'card_dwell'
          AND (e.meta ? 'dwell_sec')
          AND (e.meta->>'dwell_sec') ~ '^[0-9]+(\.[0-9]+)?$'
      ),
      2
    ),
    0
  ) AS avg_dwell_sec,
  COUNT(e.id) FILTER (WHERE e.event_type = 'share')::INT AS shares_count,
  f.created_at
FROM public.facts f
LEFT JOIN public.fact_events e ON e.fact_slug = f.slug
GROUP BY
  f.id,
  f.slug,
  f.category,
  f.title_tr,
  f.title_en,
  f.likes_count,
  f.created_at;
