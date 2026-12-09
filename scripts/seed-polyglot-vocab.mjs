import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateUnifiedCards,
  getAiGenerationToken,
  getGeminiModelCandidates,
  redactSecrets,
} from '@/lib/aiCardGenerator';
import { closePool, ensureSchema, getPool, hasDatabaseUrl } from '@/lib/dbCore';
import { matchMedia3Layer, toMediaAlternativeArray } from '@/lib/mediaMatcher';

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
      pairs.slice(0, args.limitPairs).map((p) => `${p.nativeLang}->${p.targetLang}`).join(', ')
    );
    return;
  }

  if (!hasDatabaseUrl()) {
    throw new Error('DATABASE_URL is missing. Cannot seed vocabulary_cards.');
  }
  if (!getAiGenerationToken()) {
    throw new Error('Missing GEMINI_API_KEY, AI_API_KEY, or OPENAI_API_KEY.');
  }

  try {
    await ensureSchema();
    const pool = getPool();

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
        let pairInserted = 0;
        let remaining = entry.needed;

        while (remaining > 0) {
          const batchCount = Math.min(6, remaining);
          const result = await generateUnifiedCards({
            cardType: 'language',
            nativeLang: entry.nativeLang,
            targetLang: entry.targetLang,
            cefrLevel: entry.cefrLevel,
            count: batchCount,
            existingWords: Array.from(entry.existingSet),
          });

          if (!result.ok || result.languageCards.length === 0) {
            if (result.error) {
              console.warn(`[seed:vocab] ${entry.key} batch returned no cards: ${redactSecrets(result.error)}`);
            }
            break;
          }

          let batchInserted = 0;
          for (const valid of result.languageCards) {
            const media = await matchMedia3Layer({
              emotionQuery: valid.visualIntentQueries.emotionQuery,
              actionQuery: valid.visualIntentQueries.actionQuery,
              cinematicQuery: valid.visualIntentQueries.cinematicQuery,
              summary: valid.definitionTarget,
              word: valid.targetLang === 'en' ? valid.word : undefined,
            });
            const primary = media.primary;
            const alternatives = toMediaAlternativeArray(media.alternatives);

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
                JSON.stringify(alternatives),
                JSON.stringify(valid.visualIntentQueries),
              ]
            );

            if (ins.rows[0]) {
              entry.existingSet.add(valid.word.toLowerCase());
              pairInserted += 1;
              batchInserted += 1;
              totalInserted += 1;
            }
          }

          remaining -= batchInserted;
          if (batchInserted === 0) break;
        }
        console.log(`[seed:vocab] ${entry.key}: inserted ${pairInserted} cards.`);
      } catch (err) {
        console.warn(
          `[seed:vocab] ${entry.key} failed cleanly:`,
          redactSecrets(err instanceof Error ? err.message : String(err))
        );
      }

      if (idx + 1 < deficitPairs.length && args.delayMs > 0) {
        await sleep(args.delayMs);
      }
    }

    console.log(`[seed:vocab] Completed. Total inserted: ${totalInserted}`);
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error(
    '[seed:vocab] Fatal:',
    redactSecrets(err instanceof Error ? err.message : String(err))
  );
  process.exit(1);
});
