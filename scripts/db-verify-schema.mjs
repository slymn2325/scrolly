#!/usr/bin/env node
/**
 * Verifies that a migrated PostgreSQL database contains all canonical Scrolly objects:
 * - 28 application tables + schema_migrations tracker
 * - 42 explicit indexes
 * - 1 view (`fact_engagement_summary`)
 * - `scheduler_state` singleton row (id = 1)
 */

import pg from 'pg';
import { resolveSslConfig } from './db-migrate.mjs';

const { Pool } = pg;

const EXPECTED_TABLES = [
  'ui_translations',
  'facts',
  'fact_guess_buckets',
  'fact_events',
  'growth_events',
  'users',
  'user_sessions',
  'guest_merges',
  'auth_otps',
  'profiles',
  'user_srs_queue',
  'quiz_submissions',
  'duel_rooms',
  'duel_match_history',
  'vocabulary_cards',
  'contact_messages',
  'fact_likes',
  'scheduler_state',
  'challenges',
  'challenge_attempts',
  'daily_guess_attempts',
  'friend_leagues',
  'friend_league_members',
  'stories',
  'story_usage',
  'ai_daily_usage',
  'story_events',
  'studio_pro_waitlist',
];

const EXPECTED_INDEXES = [
  'idx_facts_category',
  'idx_fact_events_user_id',
  'idx_fact_events_slug_type',
  'idx_fact_events_device',
  'idx_fact_events_device_slug_type',
  'idx_fact_events_xp_once',
  'idx_growth_events_created_type',
  'idx_growth_events_device_slug_type',
  'idx_growth_events_user_id',
  'idx_users_created_source',
  'idx_users_canonical_email',
  'idx_user_sessions_token_hash',
  'idx_user_sessions_user_id',
  'idx_auth_otps_email_created',
  'idx_auth_otps_canonical_created',
  'idx_auth_otps_ip_created',
  'idx_profiles_created_source',
  'idx_profiles_xp',
  'idx_profiles_weekly_xp',
  'idx_profiles_user_id',
  'idx_user_srs_queue_due',
  'idx_quiz_submissions_mode_date',
  'idx_quiz_submissions_daily_once',
  'idx_duel_rooms_public_lobby',
  'idx_duel_match_history_finished_at',
  'idx_duel_match_history_participant_ids',
  'idx_duel_match_history_actor_keys',
  'idx_vocabulary_cards_word_pair',
  'idx_vocabulary_cards_lang_pair_cefr',
  'idx_vocabulary_cards_created',
  'idx_vocabulary_cards_missing_gif',
  'idx_challenges_created_at',
  'idx_challenge_attempts_code_score',
  'idx_daily_guess_date_acc',
  'idx_friend_leagues_created_at',
  'idx_friend_league_members_user_id',
  'idx_friend_league_members_device_id',
  'idx_stories_created_at',
  'idx_stories_owner_user_id',
  'idx_story_events_story_created',
  'idx_studio_pro_waitlist_canonical_email',
  'idx_studio_pro_waitlist_created_at',
];

const EXPECTED_VIEWS = ['fact_engagement_summary'];

async function main() {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolveSslConfig(databaseUrl),
    max: 2,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  try {
    const [tablesRes, indexesRes, viewsRes, migrationsRes, schedulerRes] = await Promise.all([
      pool.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`),
      pool.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`),
      pool.query(`SELECT viewname FROM pg_views WHERE schemaname = 'public'`),
      pool.query(`SELECT version, name FROM public.schema_migrations ORDER BY version`),
      pool.query(`SELECT id FROM public.scheduler_state WHERE id = 1`),
    ]);

    const actualTables = new Set(tablesRes.rows.map((r) => r.tablename));
    const actualIndexes = new Set(indexesRes.rows.map((r) => r.indexname));
    const actualViews = new Set(viewsRes.rows.map((r) => r.viewname));

    const missingTables = EXPECTED_TABLES.filter((t) => !actualTables.has(t));
    const missingIndexes = EXPECTED_INDEXES.filter((i) => !actualIndexes.has(i));
    const missingViews = EXPECTED_VIEWS.filter((v) => !actualViews.has(v));

    const errors = [];
    if (!actualTables.has('schema_migrations')) {
      errors.push('Missing tracker table: schema_migrations');
    }
    if (missingTables.length > 0) {
      errors.push(`Missing tables (${missingTables.length}): ${missingTables.join(', ')}`);
    }
    if (missingIndexes.length > 0) {
      errors.push(`Missing indexes (${missingIndexes.length}): ${missingIndexes.join(', ')}`);
    }
    if (missingViews.length > 0) {
      errors.push(`Missing views (${missingViews.length}): ${missingViews.join(', ')}`);
    }
    if (migrationsRes.rows.length === 0) {
      errors.push('schema_migrations has 0 recorded migrations');
    }
    if (schedulerRes.rows.length !== 1) {
      errors.push('scheduler_state singleton row (id = 1) is missing');
    }

    if (errors.length > 0) {
      throw new Error(`Schema verification failed:\n  - ${errors.join('\n  - ')}`);
    }

    console.log(
      `[db:verify] OK: ${EXPECTED_TABLES.length} tables, ${EXPECTED_INDEXES.length} indexes, ${EXPECTED_VIEWS.length} view, ${migrationsRes.rows.length} recorded migration(s), and scheduler_state row verified.`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[db:verify] Fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
