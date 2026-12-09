-- Migration 007: Unify user progress storage into canonical `user_progress` and `user_devices` tables.
-- Safely backfills existing production rows from `users` and `profiles` BEFORE dropping the 15
-- duplicated progress columns from `users`.

BEGIN;

CREATE TABLE IF NOT EXISTS user_progress (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  handle TEXT NOT NULL DEFAULT '',
  xp INT NOT NULL DEFAULT 0,
  weekly_xp INT NOT NULL DEFAULT 0,
  daily_best_score INT NOT NULL DEFAULT 0,
  last_daily_quiz_date TEXT NOT NULL DEFAULT '',
  streak INT NOT NULL DEFAULT 0,
  last_visit_date TEXT NOT NULL DEFAULT '',
  last_active_date DATE,
  seen_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  favorite_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  liked_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  vocab_notebook JSONB NOT NULL DEFAULT '[]'::jsonb,
  category_weights JSONB NOT NULL DEFAULT '{}'::jsonb,
  category_accuracy JSONB NOT NULL DEFAULT '{}'::jsonb,
  badges JSONB NOT NULL DEFAULT '[]'::jsonb,
  linked_device_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ui_lang TEXT,
  native_lang TEXT,
  learning_langs TEXT[] DEFAULT '{"en"}',
  active_target_lang TEXT DEFAULT 'en',
  weekly_digest_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  weekly_digest_last_sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_progress_guest_device
  ON user_progress (device_id)
  WHERE user_id IS NULL AND device_id IS NOT NULL AND TRIM(device_id) <> '';

CREATE INDEX IF NOT EXISTS idx_user_progress_xp
  ON user_progress (xp DESC, weekly_xp DESC);

CREATE INDEX IF NOT EXISTS idx_user_progress_weekly_digest
  ON user_progress (weekly_digest_opt_in, weekly_digest_last_sent_at)
  WHERE user_id IS NOT NULL AND weekly_digest_opt_in = TRUE;

CREATE TABLE IF NOT EXISTS user_devices (
  device_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_devices_user_id
  ON user_devices (user_id);

-- Step 1: Backfill canonical progress rows for all authenticated users (merging any linked profiles)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'xp'
  ) THEN
    INSERT INTO user_progress (
      id,
      user_id,
      device_id,
      display_name,
      handle,
      xp,
      weekly_xp,
      daily_best_score,
      last_daily_quiz_date,
      streak,
      last_visit_date,
      last_active_date,
      seen_ids,
      favorite_ids,
      liked_ids,
      vocab_notebook,
      category_weights,
      category_accuracy,
      badges,
      linked_device_ids,
      ui_lang,
      native_lang,
      learning_langs,
      active_target_lang,
      weekly_digest_opt_in,
      weekly_digest_last_sent_at,
      updated_at
    )
    SELECT
      'user:' || u.id,
      u.id,
      COALESCE(
        (SELECT p.device_id FROM profiles p WHERE p.user_id = u.id ORDER BY p.updated_at DESC NULLS LAST LIMIT 1),
        NULLIF(u.linked_device_ids->>0, '')
      ),
      COALESCE(NULLIF(TRIM(u.nickname), ''), COALESCE((SELECT p.username FROM profiles p WHERE p.user_id = u.id AND TRIM(COALESCE(p.username, '')) <> '' ORDER BY p.updated_at DESC NULLS LAST LIMIT 1), '')),
      COALESCE((SELECT p.handle FROM profiles p WHERE p.user_id = u.id AND TRIM(COALESCE(p.handle, '')) <> '' ORDER BY p.updated_at DESC NULLS LAST LIMIT 1), ''),
      GREATEST(COALESCE(u.xp, 0), COALESCE((SELECT MAX(p.xp) FROM profiles p WHERE p.user_id = u.id), 0)),
      GREATEST(COALESCE(u.weekly_xp, 0), COALESCE((SELECT MAX(p.weekly_xp) FROM profiles p WHERE p.user_id = u.id), 0)),
      GREATEST(COALESCE(u.daily_best_score, 0), COALESCE((SELECT MAX(p.daily_best_score) FROM profiles p WHERE p.user_id = u.id), 0)),
      COALESCE(NULLIF(u.last_daily_quiz_date, ''), COALESCE((SELECT MAX(p.last_daily_quiz_date) FROM profiles p WHERE p.user_id = u.id), '')),
      GREATEST(COALESCE(u.streak, 0), COALESCE((SELECT MAX(p.streak) FROM profiles p WHERE p.user_id = u.id), 0)),
      COALESCE(NULLIF(u.last_visit_date, ''), COALESCE((SELECT MAX(p.last_visit_date) FROM profiles p WHERE p.user_id = u.id), '')),
      GREATEST(u.last_active_date, (SELECT MAX(p.last_active_date) FROM profiles p WHERE p.user_id = u.id)),
      COALESCE(u.seen_ids, '[]'::jsonb),
      COALESCE(u.favorite_ids, '[]'::jsonb),
      COALESCE(u.liked_ids, '[]'::jsonb),
      COALESCE(u.vocab_notebook, '[]'::jsonb),
      COALESCE(u.category_weights, '{}'::jsonb),
      COALESCE(u.category_accuracy, '{}'::jsonb),
      COALESCE(u.badges, '[]'::jsonb),
      COALESCE(u.linked_device_ids, '[]'::jsonb),
      (SELECT p.ui_lang FROM profiles p WHERE p.user_id = u.id AND p.ui_lang IS NOT NULL ORDER BY p.updated_at DESC NULLS LAST LIMIT 1),
      (SELECT p.native_lang FROM profiles p WHERE p.user_id = u.id AND p.native_lang IS NOT NULL ORDER BY p.updated_at DESC NULLS LAST LIMIT 1),
      COALESCE((SELECT p.learning_langs FROM profiles p WHERE p.user_id = u.id AND p.learning_langs IS NOT NULL ORDER BY p.updated_at DESC NULLS LAST LIMIT 1), '{"en"}'::text[]),
      COALESCE((SELECT p.active_target_lang FROM profiles p WHERE p.user_id = u.id AND p.active_target_lang IS NOT NULL ORDER BY p.updated_at DESC NULLS LAST LIMIT 1), 'en'),
      COALESCE((SELECT BOOL_OR(COALESCE(p.weekly_digest_opt_in, FALSE)) FROM profiles p WHERE p.user_id = u.id), FALSE),
      (SELECT MAX(p.weekly_digest_last_sent_at) FROM profiles p WHERE p.user_id = u.id),
      COALESCE(u.updated_at, NOW())
    FROM users u
    ON CONFLICT (id) DO NOTHING;

    -- Populate user_devices from users.linked_device_ids
    INSERT INTO user_devices (device_id, user_id)
    SELECT DISTINCT elem.device_id, u.id
    FROM users u
    CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(u.linked_device_ids, '[]'::jsonb)) AS elem(device_id)
    WHERE TRIM(elem.device_id) <> ''
    ON CONFLICT (device_id) DO NOTHING;
  END IF;
END $$;

-- Step 2: Backfill user_devices from profiles.user_id and guest rows from unlinked profiles
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) THEN
    INSERT INTO user_devices (device_id, user_id)
    SELECT p.device_id, p.user_id
    FROM profiles p
    INNER JOIN users u ON u.id = p.user_id
    WHERE p.user_id IS NOT NULL AND TRIM(p.device_id) <> ''
    ON CONFLICT (device_id) DO NOTHING;

    INSERT INTO user_progress (
      id,
      user_id,
      device_id,
      display_name,
      handle,
      xp,
      weekly_xp,
      daily_best_score,
      last_daily_quiz_date,
      streak,
      last_visit_date,
      last_active_date,
      seen_ids,
      favorite_ids,
      liked_ids,
      vocab_notebook,
      category_weights,
      category_accuracy,
      badges,
      linked_device_ids,
      ui_lang,
      native_lang,
      learning_langs,
      active_target_lang,
      weekly_digest_opt_in,
      weekly_digest_last_sent_at,
      updated_at
    )
    SELECT
      'device:' || p.device_id,
      NULL,
      p.device_id,
      COALESCE(p.username, ''),
      COALESCE(p.handle, ''),
      COALESCE(p.xp, 0),
      COALESCE(p.weekly_xp, 0),
      COALESCE(p.daily_best_score, 0),
      COALESCE(p.last_daily_quiz_date, ''),
      COALESCE(p.streak, 0),
      COALESCE(p.last_visit_date, ''),
      p.last_active_date,
      COALESCE(p.seen_ids, '[]'::jsonb),
      COALESCE(p.favorite_ids, '[]'::jsonb),
      COALESCE(p.liked_ids, '[]'::jsonb),
      COALESCE(p.vocab_notebook, '[]'::jsonb),
      COALESCE(p.category_weights, '{}'::jsonb),
      COALESCE(p.category_accuracy, '{}'::jsonb),
      COALESCE(p.badges, '[]'::jsonb),
      '[]'::jsonb,
      p.ui_lang,
      p.native_lang,
      COALESCE(p.learning_langs, '{"en"}'::text[]),
      COALESCE(p.active_target_lang, 'en'),
      COALESCE(p.weekly_digest_opt_in, FALSE),
      p.weekly_digest_last_sent_at,
      COALESCE(p.updated_at, NOW())
    FROM profiles p
    WHERE p.user_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_devices ud WHERE ud.device_id = p.device_id)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- Step 3: Drop the 15 duplicated progress columns from `users` after backfill completes
ALTER TABLE users
  DROP COLUMN IF EXISTS nickname,
  DROP COLUMN IF EXISTS xp,
  DROP COLUMN IF EXISTS weekly_xp,
  DROP COLUMN IF EXISTS daily_best_score,
  DROP COLUMN IF EXISTS last_daily_quiz_date,
  DROP COLUMN IF EXISTS streak,
  DROP COLUMN IF EXISTS last_visit_date,
  DROP COLUMN IF EXISTS last_active_date,
  DROP COLUMN IF EXISTS seen_ids,
  DROP COLUMN IF EXISTS favorite_ids,
  DROP COLUMN IF EXISTS liked_ids,
  DROP COLUMN IF EXISTS vocab_notebook,
  DROP COLUMN IF EXISTS category_weights,
  DROP COLUMN IF EXISTS category_accuracy,
  DROP COLUMN IF EXISTS badges,
  DROP COLUMN IF EXISTS linked_device_ids;

COMMIT;
