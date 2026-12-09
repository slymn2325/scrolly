import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  fetchGeneratedFactsFromModel,
  getGeminiModelCandidates,
  matchMedia3LayerMjs,
  validateVocabularyCard,
} from './generateFacts.mjs';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CORE_TARGET_LANGUAGES = ['en', 'es', 'de', 'fr', 'it', 'pt', 'ja', 'ko', 'ar', 'ru', 'zh'];

const SEED_LANGUAGE_PAIRS = [
  ...CORE_TARGET_LANGUAGES.map((targetLang) => ({
    nativeLang: 'tr',
    targetLang,
    cefrLevel: 'B1',
  })),
  ...['es', 'de', 'fr', 'it', 'pt', 'ja', 'ko', 'tr', 'ar', 'ru', 'zh'].map((targetLang) => ({
    nativeLang: 'en',
    targetLang,
    cefrLevel: 'B1',
  })),
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadEnvFiles() {
  for (const filename of ['.env.local', '.env']) {
    try {
      const raw = await fs.readFile(path.join(ROOT_DIR, filename), 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env) || !process.env[key]) {
          process.env[key] = val;
        }
      }
    } catch {
      // Env file optional
    }
  }
}

function parseCliArgs(argv) {
  let targetPerPair = 5;
  let pairFilter = null;
  let limitPairs = Infinity;
  let delayMs = 1500;
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--target=')) {
      const val = Number.parseInt(arg.slice('--target='.length), 10);
      if (Number.isFinite(val) && val > 0) targetPerPair = Math.min(20, val);
    } else if (arg.startsWith('--pair=')) {
      pairFilter = arg.slice('--pair='.length).trim().toLowerCase();
    } else if (arg.startsWith('--limit-pairs=')) {
      const val = Number.parseInt(arg.slice('--limit-pairs='.length), 10);
      if (Number.isFinite(val) && val > 0) limitPairs = val;
    } else if (arg.startsWith('--delay-ms=')) {
      const val = Number.parseInt(arg.slice('--delay-ms='.length), 10);
      if (Number.isFinite(val) && val >= 0) delayMs = val;
    }
  }

  return { targetPerPair, pairFilter, limitPairs, delayMs, dryRun };
}

function createPool(databaseUrl) {
  const isLocal = /localhost|127\.0\.0\.1/i.test(databaseUrl);
  return new Pool({
    connectionString: databaseUrl,
    max: 2,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  });
}

async function ensureVocabTable(pool) {
  await pool.query(`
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
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vocabulary_cards_word_pair
      ON vocabulary_cards (word, target_lang, native_lang);
  `);
}

async function main() {
  await loadEnvFiles();
  const args = parseCliArgs(process.argv.slice(2));

  let pairs = SEED_LANGUAGE_PAIRS.filter((pair) => {
    if (!args.pairFilter) return true;
    const tag = `${pair.nativeLang}-${pair.targetLang}`;
    const arrow = `${pair.nativeLang}->${pair.targetLang}`;
    return tag === args.pairFilter || arrow === args.pairFilter;
  });

  if (args.pairFilter && pairs.length === 0) {
    const parts = args.pairFilter.split(/[-:>]+/);
    if (parts.length === 2 && parts[0] && parts[1] && parts[0] !== parts[1]) {
      pairs = [{ nativeLang: parts[0], targetLang: parts[1], cefrLevel: 'B1' }];
    }
  }

  console.log(
    `[seed:vocab] Configured ${pairs.length} pairs (target=${args.targetPerPair}/pair, delayMs=${args.delayMs}, dryRun=${args.dryRun}, models=${getGeminiModelCandidates().join(' -> ')})`
  );

  if (args.dryRun) {
    console.log(
      '[seed:vocab] Dry-run pairs:',
      pairs
        .slice(0, args.limitPairs)
        .map((p) => `${p.nativeLang}->${p.targetLang}`)
        .join(', ')
    );
    return;
  }

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  const hasAiKey = Boolean(
    process.env.GEMINI_API_KEY || process.env.AI_API_KEY || process.env.OPENAI_API_KEY
  );
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is missing. Cannot seed vocabulary_cards.');
  }
  if (!hasAiKey) {
    throw new Error('Missing GEMINI_API_KEY, AI_API_KEY, or OPENAI_API_KEY.');
  }

  const pool = createPool(databaseUrl);
  try {
    await ensureVocabTable(pool);

    const existingRes = await pool.query(`
      SELECT LOWER(COALESCE(native_lang, 'tr')) AS native_lang,
             LOWER(COALESCE(target_lang, 'en')) AS target_lang,
             LOWER(word) AS word
      FROM vocabulary_cards
    `);

    const wordsByPair = new Map();
    for (const row of existingRes.rows) {
      const key = `${row.native_lang}->${row.target_lang}`;
      if (!wordsByPair.has(key)) wordsByPair.set(key, new Set());
      if (row.word) wordsByPair.get(key).add(row.word);
    }

    const deficitPairs = pairs
      .map((pair) => {
        const key = `${pair.nativeLang}->${pair.targetLang}`;
        const existingSet = wordsByPair.get(key) ?? new Set();
        return {
          ...pair,
          key,
          existingSet,
          currentCount: existingSet.size,
          needed: Math.max(0, args.targetPerPair - existingSet.size),
        };
      })
      .filter((entry) => entry.needed > 0)
      .sort((a, b) => a.currentCount - b.currentCount)
      .slice(0, args.limitPairs);

    if (deficitPairs.length === 0) {
      console.log('[seed:vocab] All target pairs already meet the minimum count.');
      return;
    }

    let totalInserted = 0;
    for (let idx = 0; idx < deficitPairs.length; idx += 1) {
      const entry = deficitPairs[idx];
      console.log(
        `[seed:vocab] (${idx + 1}/${deficitPairs.length}) ${entry.key}: current=${entry.currentCount}, generating=${entry.needed}`
      );
      try {
        const result = await fetchGeneratedFactsFromModel([], [], {
          factsCount: 0,
          vocabCount: entry.needed,
          targetPairs: [
            {
              nativeLang: entry.nativeLang,
              targetLang: entry.targetLang,
              cefrLevel: entry.cefrLevel,
            },
          ],
          existingVocabWords: Array.from(entry.existingSet),
        });

        const rawItems = Array.isArray(result.vocabulary) ? result.vocabulary : [];
        let pairInserted = 0;
        for (const rawItem of rawItems) {
          const valid = validateVocabularyCard(rawItem, entry.existingSet, {
            nativeLang: entry.nativeLang,
            targetLang: entry.targetLang,
          });
          if (!valid) continue;

          const media = await matchMedia3LayerMjs(pool, {
            visualIntentQueries: valid.visualIntentQueries,
            summaryEn: valid.definitionEn,
            word: valid.targetLang === 'en' ? valid.word : '',
          });
          const primary = media.primary;

          const ins = await pool.query(
            `INSERT INTO vocabulary_cards (
              id, word, phonetic, part_of_speech, cefr_level, synonyms,
              meaning_tr, definition_en, example_en, example_tr,
              quiz_options, correct_index, gif_query, gif_url,
              media_type, media_source, media_credit, poster_url,
              target_lang, native_lang, romanization, exam_tags, nuance_native,
              media_provider, media_mp4_url, media_poster_url, media_aspect_ratio,
              media_alternatives, visual_intent_queries
            ) VALUES (
              $1, $2, $3, $4, $5, $6::jsonb,
              $7, $8, $9, $10,
              $11::jsonb, $12, $13, $14,
              $15, $16, $17, $18,
              $19, $20, $21, $22::text[], $23,
              $24, $25, $26, $27,
              $28::jsonb, $29::jsonb
            )
            ON CONFLICT (word, target_lang, native_lang) DO NOTHING
            RETURNING id`,
            [
              valid.id,
              valid.word,
              valid.phonetic,
              valid.partOfSpeech,
              valid.cefrLevel,
              JSON.stringify(valid.synonyms),
              valid.meaningTr,
              valid.definitionEn,
              valid.exampleEn,
              valid.exampleTr,
              JSON.stringify(valid.quizOptions),
              valid.correctIndex,
              valid.gifQuery,
              primary?.url || null,
              primary?.type || 'gif',
              primary?.provider || null,
              primary?.credit || null,
              primary?.posterUrl || null,
              valid.targetLang,
              valid.nativeLang,
              valid.romanization,
              valid.examTags,
              valid.nuanceNative,
              primary?.provider || null,
              primary?.mp4Url || (primary?.type === 'video' ? primary.url : null),
              primary?.posterUrl || null,
              primary?.aspectRatio || null,
              JSON.stringify(media.alternatives),
              JSON.stringify(valid.visualIntentQueries),
            ]
          );

          if (ins.rows[0]) {
            entry.existingSet.add(valid.word.toLowerCase());
            pairInserted += 1;
            totalInserted += 1;
          }
        }
        console.log(`[seed:vocab] ${entry.key}: inserted ${pairInserted} cards.`);
      } catch (err) {
        console.warn(
          `[seed:vocab] ${entry.key} failed cleanly:`,
          err instanceof Error ? err.message : err
        );
      }

      if (idx + 1 < deficitPairs.length && args.delayMs > 0) {
        await sleep(args.delayMs);
      }
    }

    console.log(`[seed:vocab] Completed. Total inserted: ${totalInserted}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[seed:vocab] Fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
