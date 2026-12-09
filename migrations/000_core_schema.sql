-- 000_core_schema.sql
-- Idempotent baseline schema reconciled from lib/db.ts ensureSchema().
-- Runs before 001_create_stories.sql through 006_studio_pro.sql so both
-- fresh databases and existing production databases transition without data loss.

CREATE TABLE IF NOT EXISTS ui_translations (
  lang TEXT PRIMARY KEY,
  strings JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS facts (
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

ALTER TABLE facts ADD COLUMN IF NOT EXISTS visual_query TEXT;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS gif_url TEXT, ADD COLUMN IF NOT EXISTS gif_query TEXT;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS quiz_tr JSONB;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS quiz_en JSONB;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';
ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_source TEXT;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS media_credit TEXT;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS poster_url TEXT;

CREATE INDEX IF NOT EXISTS idx_facts_category
  ON facts (category);

CREATE TABLE IF NOT EXISTS fact_events (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT,
  fact_slug TEXT NOT NULL,
  category TEXT NOT NULL,
  event_type TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE fact_events ADD COLUMN IF NOT EXISTS user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_fact_events_user_id
  ON fact_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fact_events_slug_type
  ON fact_events (fact_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_fact_events_device
  ON fact_events (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fact_events_device_slug_type
  ON fact_events (device_id, fact_slug, event_type);

CREATE TABLE IF NOT EXISTS growth_events (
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
  ON growth_events (created_at DESC, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_device_slug_type
  ON growth_events (device_id, event_slug, event_type);

CREATE INDEX IF NOT EXISTS idx_growth_events_user_id
  ON growth_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS users (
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

ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'starter';
ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak INT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_date DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS linked_device_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE users ADD COLUMN IF NOT EXISTS canonical_email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_merged_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_source TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS landing_path TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS referrer_host TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;

CREATE INDEX IF NOT EXISTS idx_users_created_source
  ON users (created_at DESC, acquisition_source);

UPDATE users
SET canonical_email = LOWER(TRIM(email))
WHERE canonical_email IS NULL OR TRIM(canonical_email) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_canonical_email
  ON users (canonical_email)
  WHERE canonical_email IS NOT NULL AND TRIM(canonical_email) <> '';

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  pending_merge_guest_id TEXT,
  pending_merge_meta JSONB
);

ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS pending_merge_guest_id TEXT;
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS pending_merge_meta JSONB;

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash
  ON user_sessions (token_hash);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
  ON user_sessions (user_id);

CREATE TABLE IF NOT EXISTS guest_merges (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guest_device_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, guest_device_id)
);

CREATE TABLE IF NOT EXISTS auth_otps (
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

ALTER TABLE auth_otps ADD COLUMN IF NOT EXISTS canonical_email TEXT;

CREATE INDEX IF NOT EXISTS idx_auth_otps_email_created
  ON auth_otps (email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_canonical_created
  ON auth_otps (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_otps_ip_created
  ON auth_otps (ip_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS profiles (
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

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS handle TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weekly_xp INT DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS daily_best_score INT DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_daily_quiz_date TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_visit_date TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS seen_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS favorite_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS liked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vocab_notebook JSONB DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS category_weights JSONB DEFAULT '{}'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS category_accuracy JSONB DEFAULT '{}'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS badges JSONB DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_source TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_medium TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_campaign TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS acquisition_ref TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS landing_path TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS referrer_host TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE profiles ALTER COLUMN streak SET DEFAULT 0;
ALTER TABLE profiles ALTER COLUMN username SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_profiles_created_source
  ON profiles (created_at DESC, acquisition_source);

CREATE INDEX IF NOT EXISTS idx_profiles_xp
  ON profiles (xp DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_weekly_xp
  ON profiles (weekly_xp DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id
  ON profiles (user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS quiz_submissions (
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

ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS device_id TEXT DEFAULT '';
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS username TEXT DEFAULT '';
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'daily';
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS correct_count INT DEFAULT 0;
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS total_questions INT DEFAULT 1;
ALTER TABLE quiz_submissions ADD COLUMN IF NOT EXISTS quiz_date TEXT DEFAULT '';

DO $$
BEGIN
  ALTER TABLE quiz_submissions ALTER COLUMN player_id DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE quiz_submissions ALTER COLUMN quiz_mode DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE quiz_submissions ALTER COLUMN duration_sec DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE quiz_submissions ALTER COLUMN question_count DROP NOT NULL;
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN others THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_quiz_submissions_mode_date
  ON quiz_submissions (mode, quiz_date, score DESC);

CREATE TABLE IF NOT EXISTS duel_rooms (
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

ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS kicked_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS kicked_actor_keys JSONB DEFAULT '[]'::jsonb;
ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS answer_key JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE duel_rooms ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_duel_rooms_public_lobby
  ON duel_rooms (is_public, status, updated_at DESC)
  WHERE is_public = TRUE;

CREATE TABLE IF NOT EXISTS duel_match_history (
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
  ON duel_match_history (finished_at DESC);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_participant_ids
  ON duel_match_history USING GIN (participant_ids);

CREATE INDEX IF NOT EXISTS idx_duel_match_history_actor_keys
  ON duel_match_history USING GIN (participant_actor_keys);

CREATE TABLE IF NOT EXISTS vocabulary_cards (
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

ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS cefr_level TEXT DEFAULT 'B2';
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS synonyms JSONB DEFAULT '[]'::jsonb;
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS gif_url TEXT;
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS gif_query TEXT;
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'gif';
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_source TEXT;
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS media_credit TEXT;
ALTER TABLE vocabulary_cards ADD COLUMN IF NOT EXISTS poster_url TEXT;

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created
  ON vocabulary_cards (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_missing_gif
  ON vocabulary_cards (created_at DESC)
  WHERE gif_url IS NULL OR TRIM(gif_url) = '';

CREATE TABLE IF NOT EXISTS contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  lang TEXT DEFAULT 'tr',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fact_likes (
  id BIGSERIAL PRIMARY KEY,
  fact_slug TEXT NOT NULL,
  device_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (fact_slug, device_id)
);

CREATE TABLE IF NOT EXISTS scheduler_state (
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

INSERT INTO scheduler_state (
  id,
  gif_hour_window_start,
  gif_requests_in_window,
  is_generating_cards,
  is_matching_gifs
) VALUES (1, NOW(), 0, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS challenges (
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

ALTER TABLE challenges ADD COLUMN IF NOT EXISTS questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_challenges_created_at
  ON challenges (created_at DESC);

CREATE TABLE IF NOT EXISTS challenge_attempts (
  id BIGSERIAL PRIMARY KEY,
  challenge_code TEXT NOT NULL REFERENCES challenges(code) ON DELETE CASCADE,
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
  ON challenge_attempts (challenge_code, score DESC, elapsed_sec ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS daily_guess_attempts (
  id BIGSERIAL PRIMARY KEY,
  guess_date TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  accuracy_pct INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (guess_date, device_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_guess_date_acc
  ON daily_guess_attempts (guess_date, accuracy_pct DESC);

CREATE TABLE IF NOT EXISTS friend_leagues (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  creator_device_id TEXT NOT NULL,
  creator_user_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE friend_leagues ADD COLUMN IF NOT EXISTS creator_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_friend_leagues_created_at
  ON friend_leagues (created_at DESC);

CREATE TABLE IF NOT EXISTS friend_league_members (
  league_code TEXT NOT NULL REFERENCES friend_leagues(code) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  user_id TEXT,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (league_code, device_id)
);

CREATE INDEX IF NOT EXISTS idx_friend_league_members_user_id
  ON friend_league_members (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_friend_league_members_device_id
  ON friend_league_members (device_id);

CREATE TABLE IF NOT EXISTS studio_pro_waitlist (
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
  ON studio_pro_waitlist (canonical_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_pro_waitlist_created_at
  ON studio_pro_waitlist (created_at DESC);

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  bucket_key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE VIEW fact_engagement_summary AS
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
          AND (e.meta->>'accuracy') ~ '^[0-9]+(\\.[0-9]+)?$'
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
          AND (e.meta->>'dwell_sec') ~ '^[0-9]+(\\.[0-9]+)?$'
      ),
      2
    ),
    0
  ) AS avg_dwell_sec,
  COUNT(e.id) FILTER (WHERE e.event_type = 'share')::INT AS shares_count,
  f.created_at
FROM facts f
LEFT JOIN fact_events e ON e.fact_slug = f.slug
GROUP BY
  f.id,
  f.slug,
  f.category,
  f.title_tr,
  f.title_en,
  f.likes_count,
  f.created_at;
