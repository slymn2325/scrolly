-- 008_facts_vocab_pagination_indexes.sql
-- Composite indexes for bounded SSR and paginated /api/facts & /api/vocab queries.

CREATE INDEX IF NOT EXISTS idx_facts_created_id
  ON public.facts (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created_word
  ON public.vocabulary_cards (created_at DESC, word ASC);
