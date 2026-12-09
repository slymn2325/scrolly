-- Scrolla / MerakKutusu Authoritative Postgres Schema (Heroku Postgres & Supabase compatible)
-- Mirrors runtime DDL in lib/db.ts and migrations/001..006 cleanly and idempotently.

create table if not exists public.ui_translations (
  lang text primary key,
  strings jsonb not null,
  updated_at timestamptz default now()
);

create table if not exists public.facts (
  id serial primary key,
  slug text unique not null,
  category text not null,
  title_tr text,
  title_en text,
  summary_tr text,
  summary_en text,
  detail_tr text,
  detail_en text,
  question_tr text,
  question_en text,
  unit_tr text,
  unit_en text,
  min_val numeric,
  max_val numeric,
  answer_val numeric,
  sketch_type text,
  visual_query text,
  gif_url text,
  gif_query text,
  quiz_tr jsonb,
  quiz_en jsonb,
  source_name text,
  source_url text,
  likes_count int default 0,
  created_at timestamptz default now()
);

alter table public.facts add column if not exists visual_query text;
alter table public.facts add column if not exists gif_url text;
alter table public.facts add column if not exists gif_query text;
alter table public.facts add column if not exists media_type text default 'gif';
alter table public.facts add column if not exists media_source text;
alter table public.facts add column if not exists media_credit text;
alter table public.facts add column if not exists poster_url text;
alter table public.facts add column if not exists quiz_tr jsonb;
alter table public.facts add column if not exists quiz_en jsonb;
alter table public.facts add column if not exists translations jsonb not null default '{}'::jsonb;
alter table public.facts add column if not exists card_type text not null default 'fact';
alter table public.facts add column if not exists verification_status text not null default 'verified';
alter table public.facts add column if not exists related_slugs text[] default '{}'::text[];
alter table public.facts add column if not exists media_alternatives jsonb default '[]'::jsonb;
alter table public.facts add column if not exists visual_intent_queries jsonb default '{}'::jsonb;
alter table public.facts add column if not exists guess_histogram jsonb default '{}'::jsonb;
alter table public.facts add column if not exists myth_fact_payload jsonb;
alter table public.facts add column if not exists timeline_payload jsonb;
alter table public.facts add column if not exists series_slug text;

create index if not exists idx_facts_category on public.facts (category);

create table if not exists public.fact_guess_buckets (
  fact_slug text not null,
  bucket_index int not null,
  bucket_min numeric,
  bucket_max numeric,
  count int not null default 0,
  updated_at timestamptz default now(),
  primary key (fact_slug, bucket_index)
);

create table if not exists public.fact_events (
  id bigserial primary key,
  device_id text not null,
  fact_slug text not null,
  category text not null,
  event_type text not null,
  meta jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists idx_fact_events_slug_type on public.fact_events (fact_slug, event_type);
create index if not exists idx_fact_events_device on public.fact_events (device_id, created_at desc);

create table if not exists public.fact_likes (
  id bigserial primary key,
  fact_slug text not null,
  device_id text not null,
  created_at timestamptz default now(),
  unique (fact_slug, device_id)
);

create table if not exists public.profiles (
  device_id text primary key,
  username text default 'Kâşif',
  handle text default '',
  xp int default 0,
  weekly_xp int default 0,
  daily_best_score int default 0,
  last_daily_quiz_date text default '',
  last_visit_date text default '',
  streak int default 1,
  last_active_date date,
  seen_ids jsonb default '[]'::jsonb,
  favorite_ids jsonb default '[]'::jsonb,
  category_weights jsonb default '{}'::jsonb,
  category_accuracy jsonb default '{}'::jsonb,
  badges jsonb default '[]'::jsonb,
  updated_at timestamptz default now()
);

alter table public.profiles add column if not exists handle text default '';
alter table public.profiles add column if not exists weekly_xp int default 0;
alter table public.profiles add column if not exists daily_best_score int default 0;
alter table public.profiles add column if not exists last_daily_quiz_date text default '';
alter table public.profiles add column if not exists last_visit_date text default '';
alter table public.profiles add column if not exists seen_ids jsonb default '[]'::jsonb;
alter table public.profiles add column if not exists favorite_ids jsonb default '[]'::jsonb;
alter table public.profiles add column if not exists category_weights jsonb default '{}'::jsonb;
alter table public.profiles add column if not exists category_accuracy jsonb default '{}'::jsonb;
alter table public.profiles add column if not exists badges jsonb default '[]'::jsonb;
alter table public.profiles add column if not exists ui_lang text;
alter table public.profiles add column if not exists native_lang text;
alter table public.profiles add column if not exists learning_langs text[] default '{"en"}';
alter table public.profiles add column if not exists active_target_lang text default 'en';
alter table public.profiles add column if not exists weekly_digest_opt_in boolean default false;
alter table public.profiles add column if not exists weekly_digest_last_sent_at timestamptz;

create index if not exists idx_profiles_xp on public.profiles (xp desc);
create index if not exists idx_profiles_weekly_xp on public.profiles (weekly_xp desc);
create index if not exists idx_profiles_daily_score on public.profiles (last_daily_quiz_date, daily_best_score desc);

create table if not exists public.user_srs_queue (
  id bigserial primary key,
  device_id text not null,
  item_type text not null,
  item_id text not null,
  ease_factor numeric not null default 2.5,
  interval_days int not null default 1,
  repetitions int not null default 0,
  next_review_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  created_at timestamptz default now(),
  unique (device_id, item_type, item_id)
);

create index if not exists idx_user_srs_queue_due on public.user_srs_queue (device_id, next_review_at);

create table if not exists public.quiz_submissions (
  id bigserial primary key,
  device_id text not null,
  username text not null default 'Kâşif',
  mode text not null default 'daily',
  score int not null default 0,
  correct_count int not null default 0,
  total_questions int not null default 1,
  quiz_date text not null default '',
  created_at timestamptz default now()
);

alter table public.quiz_submissions add column if not exists device_id text default '';
alter table public.quiz_submissions add column if not exists username text default 'Kâşif';
alter table public.quiz_submissions add column if not exists mode text default 'daily';
alter table public.quiz_submissions add column if not exists correct_count int default 0;
alter table public.quiz_submissions add column if not exists total_questions int default 1;
alter table public.quiz_submissions add column if not exists quiz_date text default '';

create index if not exists idx_quiz_submissions_mode_date
  on public.quiz_submissions (mode, quiz_date, score desc);

create table if not exists public.duel_rooms (
  code text primary key,
  mode text not null default 'duel',
  category text not null default 'all',
  question_count int not null default 5,
  card_ids jsonb not null default '[]'::jsonb,
  host_id text not null,
  players jsonb not null default '[]'::jsonb,
  kicked_ids jsonb not null default '[]'::jsonb,
  status text not null default 'lobby',
  starts_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.duel_rooms add column if not exists kicked_ids jsonb default '[]'::jsonb;
alter table public.duel_rooms add column if not exists starts_at timestamptz;
alter table public.duel_rooms add column if not exists updated_at timestamptz default now();
alter table public.duel_rooms add column if not exists round_seconds int default 20;
alter table public.duel_rooms add column if not exists current_round int default 0;
alter table public.duel_rooms add column if not exists max_players int default 40;

create table if not exists public.stories (
  id text primary key,
  owner_user_id text,
  title text not null,
  source_url text,
  language text not null default 'tr' check (language in ('tr', 'en')),
  theme jsonb not null default '{"mode":"dark","accent":"#7C3AED"}'::jsonb,
  cards jsonb not null default '[]'::jsonb,
  is_public boolean not null default true,
  allow_embed boolean not null default true,
  allowed_embed_domains jsonb not null default '[]'::jsonb,
  cta_config jsonb default '{}'::jsonb,
  brand_theme jsonb default '{}'::jsonb,
  views_count int not null default 0,
  completions_count int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz not null default now()
);

alter table public.stories add column if not exists owner_user_id text;
alter table public.stories add column if not exists updated_at timestamptz not null default now();
alter table public.stories add column if not exists is_public boolean not null default true;
alter table public.stories add column if not exists allow_embed boolean not null default true;
alter table public.stories add column if not exists allowed_embed_domains jsonb not null default '[]'::jsonb;
alter table public.stories add column if not exists cta_config jsonb default '{}'::jsonb;
alter table public.stories add column if not exists brand_theme jsonb default '{}'::jsonb;
alter table public.stories add column if not exists source_url text;

create index if not exists idx_stories_created_at on public.stories (created_at desc);
create index if not exists idx_stories_owner_user_id
  on public.stories (owner_user_id, created_at desc)
  where owner_user_id is not null;

create table if not exists public.story_usage (
  bucket_key text primary key,
  count int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.story_events (
  id bigserial primary key,
  story_id text not null,
  device_id text,
  slide_index int default 0,
  event_type text not null,
  meta jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists idx_story_events_story_created
  on public.story_events (story_id, created_at desc);

-- Generated vocabulary cards (mirrors types/vocabulary.ts VocabularyCard 1:1)
create table if not exists public.vocabulary_cards (
  id text primary key,
  word text not null,
  phonetic text default '',
  part_of_speech text default '',
  cefr_level text default 'B2',
  synonyms jsonb default '[]'::jsonb,
  meaning_tr text not null,
  definition_en text not null,
  example_en text not null,
  example_tr text not null,
  quiz_options jsonb not null,
  correct_index int not null default 0,
  gif_url text,
  gif_query text,
  target_lang text not null default 'en',
  native_lang text not null default 'tr',
  romanization text,
  exam_tags text[] default '{}'::text[],
  nuance_native text,
  media_provider text,
  media_mp4_url text,
  media_poster_url text,
  media_aspect_ratio text,
  media_alternatives jsonb default '[]'::jsonb,
  visual_intent_queries jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

alter table public.vocabulary_cards add column if not exists cefr_level text default 'B2';
alter table public.vocabulary_cards add column if not exists synonyms jsonb default '[]'::jsonb;
alter table public.vocabulary_cards add column if not exists gif_url text;
alter table public.vocabulary_cards add column if not exists gif_query text;
alter table public.vocabulary_cards add column if not exists media_type text default 'gif';
alter table public.vocabulary_cards add column if not exists media_source text;
alter table public.vocabulary_cards add column if not exists media_credit text;
alter table public.vocabulary_cards add column if not exists poster_url text;
alter table public.vocabulary_cards add column if not exists target_lang text not null default 'en';
alter table public.vocabulary_cards add column if not exists native_lang text not null default 'tr';
alter table public.vocabulary_cards add column if not exists romanization text;
alter table public.vocabulary_cards add column if not exists exam_tags text[] default '{}'::text[];
alter table public.vocabulary_cards add column if not exists nuance_native text;
alter table public.vocabulary_cards add column if not exists media_provider text;
alter table public.vocabulary_cards add column if not exists media_mp4_url text;
alter table public.vocabulary_cards add column if not exists media_poster_url text;
alter table public.vocabulary_cards add column if not exists media_aspect_ratio text;
alter table public.vocabulary_cards add column if not exists media_alternatives jsonb default '[]'::jsonb;
alter table public.vocabulary_cards add column if not exists visual_intent_queries jsonb default '{}'::jsonb;

do $$
declare
  con_name text;
  idx_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'vocabulary_cards'
      and c.contype = 'u'
      and array_length(c.conkey, 1) = 1
      and exists (
        select 1
        from pg_attribute a
        where a.attrelid = t.oid
          and a.attnum = c.conkey[1]
          and a.attname = 'word'
      )
  loop
    execute format('alter table public.vocabulary_cards drop constraint if exists %I', con_name);
  end loop;

  for idx_name in
    select i.relname
    from pg_index ix
    join pg_class i on i.oid = ix.indexrelid
    join pg_class t on t.oid = ix.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'vocabulary_cards'
      and ix.indisunique = true
      and ix.indisprimary = false
      and ix.indnatts = 1
      and exists (
        select 1
        from pg_attribute a
        where a.attrelid = t.oid
          and a.attnum = ix.indkey[0]
          and a.attname = 'word'
      )
      and not exists (
        select 1
        from pg_constraint c
        where c.conindid = i.oid
      )
  loop
    execute format('drop index if exists public.%I', idx_name);
  end loop;
end $$;

create unique index if not exists idx_vocabulary_cards_word_pair
  on public.vocabulary_cards (word, target_lang, native_lang);
create index if not exists idx_vocabulary_cards_lang_pair_cefr
  on public.vocabulary_cards (target_lang, native_lang, cefr_level, created_at desc);
create index if not exists idx_vocabulary_cards_created on public.vocabulary_cards (created_at desc);
create index if not exists idx_vocabulary_cards_missing_gif
  on public.vocabulary_cards (created_at desc)
  where gif_url is null or trim(gif_url) = '';

create table if not exists public.scheduler_state (
  id integer primary key default 1 check (id = 1),
  last_card_generation_at timestamptz,
  last_card_attempt_at timestamptz,
  last_card_failure_at timestamptz,
  gif_hour_window_start timestamptz not null default now(),
  gif_requests_in_window integer not null default 0,
  is_generating_cards boolean not null default false,
  is_matching_gifs boolean not null default false,
  card_lock_started_at timestamptz,
  card_lock_owner text,
  gif_lock_started_at timestamptz,
  gif_lock_owner text,
  provider_state jsonb default '{}'::jsonb,
  db_row_guard_paused boolean not null default false,
  db_row_guard_notified_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.scheduler_state add column if not exists provider_state jsonb default '{}'::jsonb;
alter table public.scheduler_state add column if not exists db_row_guard_paused boolean not null default false;
alter table public.scheduler_state add column if not exists db_row_guard_notified_at timestamptz;
alter table public.scheduler_state add column if not exists card_lock_owner text;
alter table public.scheduler_state add column if not exists gif_lock_owner text;
alter table public.scheduler_state add column if not exists last_card_attempt_at timestamptz;
alter table public.scheduler_state add column if not exists last_card_failure_at timestamptz;

insert into public.scheduler_state (
  id,
  gif_hour_window_start,
  gif_requests_in_window,
  is_generating_cards,
  is_matching_gifs
) values (1, now(), 0, false, false)
on conflict (id) do nothing;

create table if not exists public.contact_messages (
  id bigserial primary key,
  name text not null,
  email text not null,
  subject text not null,
  message text not null,
  lang text default 'tr',
  created_at timestamptz default now()
);

create or replace view public.fact_engagement_summary as
select
  f.id,
  f.slug,
  f.category,
  f.title_tr,
  f.title_en,
  coalesce(f.likes_count, 0) as likes_count,
  count(e.id) filter (where e.event_type = 'detail_open')::int as detail_opens,
  count(e.id) filter (where e.event_type = 'quick_guess')::int as guess_attempts,
  coalesce(
    round(
      avg((e.meta->>'accuracy')::numeric) filter (
        where e.event_type = 'quick_guess'
          and (e.meta ? 'accuracy')
          and (e.meta->>'accuracy') ~ '^[0-9]+(\\.[0-9]+)?$'
      ),
      2
    ),
    0
  ) as avg_accuracy,
  coalesce(
    round(
      avg((e.meta->>'dwell_sec')::numeric) filter (
        where e.event_type = 'card_dwell'
          and (e.meta ? 'dwell_sec')
          and (e.meta->>'dwell_sec') ~ '^[0-9]+(\\.[0-9]+)?$'
      ),
      2
    ),
    0
  ) as avg_dwell_sec,
  count(e.id) filter (where e.event_type = 'share')::int as shares_count,
  f.created_at
from public.facts f
left join public.fact_events e on e.fact_slug = f.slug
group by
  f.id,
  f.slug,
  f.category,
  f.title_tr,
  f.title_en,
  f.likes_count,
  f.created_at;
