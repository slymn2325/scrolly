-- 000_base_schema.sql
-- Idempotent baseline tables for fresh databases so migrations 001 through 007
-- execute cleanly in order without relying on app-boot DDL.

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
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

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

CREATE TABLE IF NOT EXISTS public.guest_merges (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  guest_device_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, guest_device_id)
);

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
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.quiz_submissions (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  username TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'daily',
  score INT NOT NULL DEFAULT 0,
  correct_count INT NOT NULL DEFAULT 0,
  total_questions INT NOT NULL DEFAULT 0,
  quiz_date TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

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

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  lang TEXT DEFAULT 'tr',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fact_likes (
  id BIGSERIAL PRIMARY KEY,
  fact_slug TEXT NOT NULL,
  device_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (fact_slug, device_id)
);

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

INSERT INTO public.scheduler_state (
  id,
  gif_hour_window_start,
  gif_requests_in_window,
  is_generating_cards,
  is_matching_gifs
) VALUES (1, NOW(), 0, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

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

CREATE TABLE IF NOT EXISTS public.daily_guess_attempts (
  id BIGSERIAL PRIMARY KEY,
  guess_date TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  accuracy_pct INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (guess_date, device_id)
);

CREATE TABLE IF NOT EXISTS public.friend_leagues (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  creator_device_id TEXT NOT NULL,
  creator_user_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.friend_league_members (
  league_code TEXT NOT NULL REFERENCES public.friend_leagues(code) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  user_id TEXT,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (league_code, device_id)
);

CREATE TABLE IF NOT EXISTS public.ai_daily_usage (
  bucket_key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
