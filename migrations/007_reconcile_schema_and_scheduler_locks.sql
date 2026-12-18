-- 007_reconcile_schema_and_scheduler_locks.sql
-- Reconciles all legacy ensureSchema() columns, indexes, view definitions,
-- and adds owner-token locking and retry backoff columns to scheduler_state.

-- facts columns
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS visual_query TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS gif_url TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS gif_query TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS quiz_tr JSONB;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS quiz_en JSONB;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS media_source TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS media_credit TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS poster_url TEXT;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT 'fact';
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified';
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS related_slugs TEXT[] DEFAULT '{}'::text[];
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS guess_histogram JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS myth_fact_payload JSONB;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS timeline_payload JSONB;
ALTER TABLE public.facts ADD COLUMN IF NOT EXISTS series_slug TEXT;

CREATE INDEX IF NOT EXISTS idx_facts_category
  ON public.facts (category);

-- fact_events columns & indexes
ALTER TABLE public.fact_events ADD COLUMN IF NOT EXISTS user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_fact_events_user_id
  ON public.fact_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fact_events_slug_type
  ON public.fact_events (fact_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_fact_events_device
  ON public.fact_events (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fact_events_device_slug_type
  ON public.fact_events (device_id, fact_slug, event_type);

-- growth_events indexes
CREATE INDEX IF NOT EXISTS idx_growth_events_created_type
  ON public.growth_events (created_at DESC, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_device_slug_type
  ON public.growth_events (device_id, event_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_user_id
  ON public.growth_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- users columns, backfill, and indexes
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'starter';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS xp INT DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS streak INT DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_active_date DATE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS linked_device_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS canonical_email TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS guest_merged_at TIMESTAMPTZ;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS acquisition_source TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS landing_path TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS referrer_host TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;

CREATE INDEX IF NOT EXISTS idx_users_created_source
  ON public.users (created_at DESC, acquisition_source);

UPDATE public.users
SET canonical_email = LOWER(TRIM(email))
WHERE canonical_email IS NULL OR TRIM(canonical_email) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_canonical_email
  ON public.users (canonical_email)
  WHERE canonical_email IS NOT NULL AND TRIM(canonical_email) <> '';

-- user_sessions columns & indexes
ALTER TABLE public.user_sessions ADD COLUMN IF NOT EXISTS pending_merge_guest_id TEXT;
ALTER TABLE public.user_sessions ADD COLUMN IF NOT EXISTS pending_merge_meta JSONB;

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash
  ON public.user_sessions (token_hash);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
  ON public.user_sessions (user_id);

-- auth_otps columns & indexes
ALTER TABLE public.auth_otps ADD COLUMN IF NOT EXISTS canonical_email TEXT;

CREATE INDEX IF NOT EXISTS idx_auth_otps_email_created
  ON public.auth_otps (email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_canonical_created
  ON public.auth_otps (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_ip_created
  ON public.auth_otps (ip_hash, created_at DESC);

-- profiles columns & indexes
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS handle TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ui_lang TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS native_lang TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS learning_langs TEXT[] DEFAULT '{"en"}';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS active_target_lang TEXT DEFAULT 'en';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS weekly_digest_opt_in BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS weekly_digest_last_sent_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS acquisition_source TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS landing_path TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referrer_host TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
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

-- quiz_submissions columns, legacy NOT NULL relaxations & indexes
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS device_id TEXT DEFAULT '';
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS username TEXT DEFAULT '';
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'daily';
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS correct_count INT DEFAULT 0;
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS total_questions INT DEFAULT 1;
ALTER TABLE public.quiz_submissions ADD COLUMN IF NOT EXISTS quiz_date TEXT DEFAULT '';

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

-- duel_rooms & duel_match_history columns & indexes
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS kicked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS kicked_actor_keys JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS round_seconds INT DEFAULT 20;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS current_round INT DEFAULT 0;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS max_players INT DEFAULT 40;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS answer_key JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.duel_rooms ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_duel_rooms_public_lobby
  ON public.duel_rooms (is_public, status, updated_at DESC)
  WHERE is_public = TRUE;

CREATE INDEX IF NOT EXISTS idx_duel_match_history_finished_at
  ON public.duel_match_history (finished_at DESC);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_participant_ids
  ON public.duel_match_history USING GIN (participant_ids);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_actor_keys
  ON public.duel_match_history USING GIN (participant_actor_keys);

-- vocabulary_cards columns & indexes
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS cefr_level TEXT DEFAULT 'B2';
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS synonyms JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS gif_url TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS gif_query TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_source TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_credit TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS poster_url TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'en';
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS native_lang TEXT NOT NULL DEFAULT 'tr';
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS romanization TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS exam_tags TEXT[] DEFAULT '{}'::text[];
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS nuance_native TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_provider TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_mp4_url TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_poster_url TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_aspect_ratio TEXT;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.vocabulary_cards ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created
  ON public.vocabulary_cards (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_missing_gif
  ON public.vocabulary_cards (created_at DESC)
  WHERE gif_url IS NULL OR TRIM(gif_url) = '';

-- challenges, daily_guess_attempts, friend_leagues, studio_pro_waitlist indexes & columns
ALTER TABLE public.challenges ADD COLUMN IF NOT EXISTS questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_challenges_created_at
  ON public.challenges (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_challenge_attempts_code_score
  ON public.challenge_attempts (challenge_code, score DESC, elapsed_sec ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_daily_guess_date_acc
  ON public.daily_guess_attempts (guess_date, accuracy_pct DESC);

ALTER TABLE public.friend_leagues ADD COLUMN IF NOT EXISTS creator_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_friend_leagues_created_at
  ON public.friend_leagues (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_friend_league_members_user_id
  ON public.friend_league_members (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_friend_league_members_device_id
  ON public.friend_league_members (device_id);

CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_canonical_email
  ON public.studio_pro_waitlist (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_created_at
  ON public.studio_pro_waitlist (created_at DESC);

-- scheduler_state additive columns for lock ownership and failure backoff
ALTER TABLE public.scheduler_state
  ADD COLUMN IF NOT EXISTS card_lock_owner TEXT,
  ADD COLUMN IF NOT EXISTS gif_lock_owner TEXT,
  ADD COLUMN IF NOT EXISTS card_generation_retry_after TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS card_generation_consecutive_failures INTEGER NOT NULL DEFAULT 0;

INSERT INTO public.scheduler_state (
  id,
  gif_hour_window_start,
  gif_requests_in_window,
  is_generating_cards,
  is_matching_gifs
) VALUES (1, NOW(), 0, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- Recover stale locks left behind by crashed dynos
UPDATE public.scheduler_state
SET
  is_generating_cards = CASE
    WHEN is_generating_cards = TRUE
      AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes')
    THEN FALSE
    ELSE is_generating_cards
  END,
  card_lock_started_at = CASE
    WHEN is_generating_cards = TRUE
      AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes')
    THEN NULL
    ELSE card_lock_started_at
  END,
  card_lock_owner = CASE
    WHEN is_generating_cards = TRUE
      AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes')
    THEN NULL
    ELSE card_lock_owner
  END,
  is_matching_gifs = CASE
    WHEN is_matching_gifs = TRUE
      AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes')
    THEN FALSE
    ELSE is_matching_gifs
  END,
  gif_lock_started_at = CASE
    WHEN is_matching_gifs = TRUE
      AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes')
    THEN NULL
    ELSE gif_lock_started_at
  END,
  gif_lock_owner = CASE
    WHEN is_matching_gifs = TRUE
      AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes')
    THEN NULL
    ELSE gif_lock_owner
  END,
  updated_at = NOW()
WHERE id = 1
  AND (
    (is_generating_cards = TRUE AND (card_lock_started_at IS NULL OR card_lock_started_at <= NOW() - INTERVAL '30 minutes'))
    OR (is_matching_gifs = TRUE AND (gif_lock_started_at IS NULL OR gif_lock_started_at <= NOW() - INTERVAL '10 minutes'))
  );

-- fact_engagement_summary view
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
