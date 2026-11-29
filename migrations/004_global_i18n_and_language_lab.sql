-- 004_global_i18n_and_language_lab.sql
-- Global 12-language UI translations, multilingual facts & vocabulary pairs,
-- user language profile columns, and scheduler provider/row-guard state.

CREATE TABLE IF NOT EXISTS public.ui_translations (
  lang TEXT PRIMARY KEY,
  strings JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.facts
  ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT 'fact',
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS related_slugs TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS media_alternatives JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS visual_intent_queries JSONB DEFAULT '{}'::jsonb;

ALTER TABLE public.vocabulary_cards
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

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ui_lang TEXT,
  ADD COLUMN IF NOT EXISTS native_lang TEXT,
  ADD COLUMN IF NOT EXISTS learning_langs TEXT[] DEFAULT '{"en"}',
  ADD COLUMN IF NOT EXISTS active_target_lang TEXT DEFAULT 'en';

ALTER TABLE public.scheduler_state
  ADD COLUMN IF NOT EXISTS provider_state JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS db_row_guard_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS db_row_guard_notified_at TIMESTAMPTZ;
