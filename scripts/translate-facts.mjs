#!/usr/bin/env node
/**
 * Repeatable batch translation CLI for Scrolly fact cards.
 *
 * Translates all active facts in `public/data/facts/*.json` into per-language
 * overlay files (`data/fact-translations/<lang>.json`) keyed by canonical slug,
 * runs strict schema/numeric/quiz/sourceUrl QA validation, and optionally
 * upserts validated translations into Postgres `facts.translations` JSONB while
 * preserving manual DB edits on re-runs.
 *
 * Usage:
 *   node scripts/translate-facts.mjs --langs=es,de,fr,pt
 *   node scripts/translate-facts.mjs --langs=all --delay-ms=750
 *   node scripts/translate-facts.mjs --langs=es,de,fr,pt --dry-run
 *   node scripts/translate-facts.mjs --langs=es,de,fr,pt --validate-only
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  ENABLED_TRANSLATION_LANGS,
  ENABLED_TRANSLATION_LANG_MAP,
  buildFactTranslationPrompt,
  extractJsonObject,
  getGeminiModelCandidates,
  isGeminiModelNotFound,
  sanitizeTranslatedFactPayload,
  validateTranslatedFactPayload,
} from '../lib/factTranslationPipeline.mjs';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FACTS_DIR = path.join(ROOT_DIR, 'public', 'data', 'facts');
const GENERATED_FACTS_PATH = path.join(ROOT_DIR, 'data', 'factsGenerated.json');
const OVERLAYS_DIR = path.join(ROOT_DIR, 'data', 'fact-translations');
const DUPLICATE_SLUGS_PATH = path.join(ROOT_DIR, 'lib', 'duplicateSlugs.json');

const CATEGORY_SHARD_FILES = [
  'space.json',
  'nature.json',
  'human_body.json',
  'history.json',
  'science.json',
  'records.json',
  'statistics.json',
  'psychology.json',
  'tech_ai.json',
  'economics.json',
  'art_design.json',
  'philosophy.json',
  'food_science.json',
  'geography.json',
  'mythology.json',
  'etymology.json',
  'everyday_physics.json',
];

const LLM_TIMEOUT_MS = 25_000;
const MAX_RATE_LIMIT_RETRIES = 4;

function loadDotEnvIfPresent() {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, envName);
    if (!fsSync.existsSync(envPath)) continue;
    try {
      const content = fsSync.readFileSync(envPath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        if (!key || process.env[key] !== undefined) continue;
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
      }
    } catch {
      // Ignore unreadable env files
    }
  }
}

function getArgValue(prefix) {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFactPrimarySlug(fact) {
  return String(fact.slug || fact.en?.slug || fact.tr?.slug || fact.id || '').trim();
}

function buildFallbackGuessChallenge(factId, localized) {
  if (localized.guessChallenge) return localized.guessChallenge;
  const quiz = localized.quiz;
  if (!quiz || !Array.isArray(quiz.options) || quiz.options.length < 2) return undefined;
  const correctOpt = quiz.options[quiz.correctIndex] ?? quiz.options[0];
  const distractorIdx = quiz.correctIndex === 0 ? 1 : 0;
  const distractorOpt = quiz.options[distractorIdx] ?? quiz.options[1];
  let hash = 0;
  for (let i = 0; i < factId.length; i += 1) {
    hash += factId.charCodeAt(i);
  }
  const putCorrectFirst = hash % 2 === 0;
  return {
    type: 'binary',
    prompt: quiz.question,
    options: putCorrectFirst ? [correctOpt, distractorOpt] : [distractorOpt, correctOpt],
    correctOptionIndex: putCorrectFirst ? 0 : 1,
  };
}

function loadCanonicalCorpusFacts() {
  let retiredSlugs = new Set();
  if (fsSync.existsSync(DUPLICATE_SLUGS_PATH)) {
    const rawDup = JSON.parse(fsSync.readFileSync(DUPLICATE_SLUGS_PATH, 'utf8'));
    retiredSlugs = new Set(Object.keys(rawDup || {}));
  }

  const facts = [];
  const seenKeys = new Set();

  const collectKeys = (raw, primarySlug) =>
    [raw.id, primarySlug, raw.slug, raw.tr?.slug, raw.en?.slug].filter(
      (k) => typeof k === 'string' && k.trim().length > 0
    );

  const pushRawList = (rawList) => {
    if (!Array.isArray(rawList)) return;
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object' || !raw.en?.factText || !raw.en?.title) continue;
      const primarySlug = getFactPrimarySlug(raw);
      if (!primarySlug || retiredSlugs.has(primarySlug)) continue;
      const keys = collectKeys(raw, primarySlug);
      if (keys.some((k) => seenKeys.has(k))) continue;
      keys.forEach((k) => seenKeys.add(k));

      const enriched = {
        ...raw,
        slug: primarySlug,
        tr: {
          ...raw.tr,
          guessChallenge: buildFallbackGuessChallenge(`${raw.id}-tr`, raw.tr),
        },
        en: {
          ...raw.en,
          guessChallenge: buildFallbackGuessChallenge(`${raw.id}-en`, raw.en),
        },
      };
      facts.push({ fact: enriched, slug: primarySlug });
    }
  };

  for (const filename of CATEGORY_SHARD_FILES) {
    const filePath = path.join(FACTS_DIR, filename);
    if (!fsSync.existsSync(filePath)) continue;
    pushRawList(JSON.parse(fsSync.readFileSync(filePath, 'utf8')));
  }

  if (fsSync.existsSync(GENERATED_FACTS_PATH)) {
    pushRawList(JSON.parse(fsSync.readFileSync(GENERATED_FACTS_PATH, 'utf8')));
  }

  return facts;
}

async function readOverlayFile(langCode) {
  const filePath = path.join(OVERLAYS_DIR, `${langCode}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Missing or unreadable file starts fresh
  }
  return {};
}

async function writeOverlayFileAtomic(langCode, data) {
  await fs.mkdir(OVERLAYS_DIR, { recursive: true });
  const sorted = {};
  for (const key of Object.keys(data).sort()) {
    sorted[key] = data[key];
  }
  const filePath = path.join(OVERLAYS_DIR, `${langCode}.json`);
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

function resolveSslConfig(connectionString) {
  if (process.env.DATABASE_CA_CERT) {
    return { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT };
  }
  const lower = connectionString.toLowerCase();
  const isLocalHost =
    lower.includes('@localhost:') ||
    lower.includes('@localhost/') ||
    lower.includes('@127.0.0.1:') ||
    lower.includes('@127.0.0.1/');
  if (lower.includes('sslmode=disable') || (isLocalHost && !lower.includes('sslmode=require'))) {
    return false;
  }
  return { rejectUnauthorized: false };
}

async function upsertFactTranslationToDb(pool, slug, langCode, payload, overwriteDb) {
  const patch = JSON.stringify({ [langCode]: payload });
  const sql = overwriteDb
    ? `UPDATE facts
       SET translations = COALESCE(facts.translations, '{}'::jsonb) || $2::jsonb
       WHERE slug = $1`
    : `UPDATE facts
       SET translations = $2::jsonb || COALESCE(facts.translations, '{}'::jsonb)
       WHERE slug = $1`;
  const res = await pool.query(sql, [slug, patch]);
  return (res.rowCount ?? 0) > 0;
}

async function translateFactViaGemini(fact, langMeta, canonicalSlug, token) {
  const { systemPrompt, userPrompt } = buildFactTranslationPrompt(fact, langMeta);
  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || '').trim();
  const modelCandidates = getGeminiModelCandidates();

  for (const modelName of modelCandidates) {
    let attempt = 0;
    while (attempt <= MAX_RATE_LIMIT_RETRIES) {
      attempt += 1;
      try {
        let res;
        let contentText = '';

        if (customEndpoint) {
          res = await fetch(customEndpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
            body: JSON.stringify({
              model: modelName,
              response_format: { type: 'json_object' },
              temperature: 0.25,
              max_tokens: 4096,
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            }),
          });
        } else {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            modelName
          )}:generateContent`;
          res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'x-goog-api-key': token,
            },
            signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0.25,
                maxOutputTokens: 4096,
                responseMimeType: 'application/json',
              },
            }),
          });
        }

        const rawText = await res.text();
        if (res.status === 429 || res.status === 503) {
          const retryAfterHeader = Number(res.headers.get('retry-after') || '0');
          const backoffMs =
            Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
              ? retryAfterHeader * 1000
              : Math.min(30_000, 1500 * 2 ** (attempt - 1));
          console.warn(
            `[translate-facts] Rate-limited (${res.status}) on ${modelName} for ${canonicalSlug}/${langMeta.code}; retrying in ${backoffMs}ms`
          );
          if (attempt <= MAX_RATE_LIMIT_RETRIES) {
            await sleep(backoffMs);
            continue;
          }
          break;
        }

        if (!res.ok) {
          console.warn(
            `[translate-facts] model=${modelName} status=${res.status} notFound=${isGeminiModelNotFound(
              res.status,
              rawText
            )} slug=${canonicalSlug} lang=${langMeta.code}`
          );
          break;
        }

        if (customEndpoint) {
          const json = rawText ? JSON.parse(rawText) : null;
          contentText = json?.choices?.[0]?.message?.content || '';
        } else {
          const json = rawText ? JSON.parse(rawText) : null;
          const parts = json?.candidates?.[0]?.content?.parts ?? [];
          contentText = parts
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => String(p.text))
            .join('\n')
            .trim();
        }

        const parsed = extractJsonObject(contentText);
        if (!parsed) {
          console.warn(
            `[translate-facts] model=${modelName} returned unparseable JSON for ${canonicalSlug}/${langMeta.code}`
          );
          break;
        }

        const sanitized = sanitizeTranslatedFactPayload(parsed, fact, canonicalSlug);
        if (!sanitized) {
          console.warn(
            `[translate-facts] model=${modelName} sanitized to null for ${canonicalSlug}/${langMeta.code}`
          );
          break;
        }

        const qa = validateTranslatedFactPayload(sanitized, fact, parsed);
        if (!qa.valid) {
          console.warn(
            `[translate-facts] QA gate rejected ${canonicalSlug}/${langMeta.code} (${modelName}): ${qa.errors.join('; ')}`
          );
          break;
        }

        return { payload: sanitized, model: modelName };
      } catch (err) {
        console.warn(
          `[translate-facts] model=${modelName} error for ${canonicalSlug}/${langMeta.code}:`,
          err?.message || err
        );
        break;
      }
    }
  }

  return null;
}

function parseTargetLangs() {
  const raw = getArgValue('--langs=') || getArgValue('--lang=');
  if (!raw || raw.toLowerCase() === 'all') {
    return [...ENABLED_TRANSLATION_LANGS];
  }
  const codes = raw
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const selected = [];
  for (const code of codes) {
    const meta = ENABLED_TRANSLATION_LANG_MAP.get(code);
    if (!meta) {
      throw new Error(
        `Unsupported language code "${code}". Allowed: ${ENABLED_TRANSLATION_LANGS.map((l) => l.code).join(', ')}`
      );
    }
    if (!selected.some((item) => item.code === meta.code)) {
      selected.push(meta);
    }
  }
  return selected;
}

async function main() {
  loadDotEnvIfPresent();

  const dryRun = hasFlag('--dry-run');
  const validateOnly = hasFlag('--validate-only');
  const force = hasFlag('--force');
  const noDb = hasFlag('--no-db');
  const overwriteDb = hasFlag('--overwrite-db');
  const delayMsRaw = Number(getArgValue('--delay-ms=') || '600');
  const delayMs = Number.isFinite(delayMsRaw) && delayMsRaw >= 0 ? delayMsRaw : 600;
  const limitRaw = Number(getArgValue('--limit=') || '0');
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 0;

  const targetLangs = parseTargetLangs();
  const corpus = loadCanonicalCorpusFacts();

  console.log(
    `[translate-facts] Loaded ${corpus.length} canonical facts from ${CATEGORY_SHARD_FILES.length} shards.`
  );
  console.log(
    `[translate-facts] Target languages: ${targetLangs.map((l) => l.code).join(', ')} (dryRun=${dryRun}, validateOnly=${validateOnly}, force=${force})`
  );

  const token = String(process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
  if (!dryRun && !validateOnly && !token) {
    console.error(
      '[translate-facts] Missing GEMINI_API_KEY or AI_API_KEY. Use --dry-run or --validate-only without credentials.'
    );
    process.exit(1);
  }

  let dbPool = null;
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!dryRun && !validateOnly && !noDb && databaseUrl) {
    dbPool = new Pool({
      connectionString: databaseUrl,
      ssl: resolveSslConfig(databaseUrl),
      max: 4,
    });
    console.log(
      `[translate-facts] Postgres sync enabled (preserveManualEdits=${!overwriteDb}).`
    );
  }

  let totalTranslated = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  let totalDbUpserted = 0;

  try {
    for (const langMeta of targetLangs) {
      const overlay = await readOverlayFile(langMeta.code);
      let langTranslated = 0;
      let langSkipped = 0;
      let langFailed = 0;
      let processedForLang = 0;

      for (const { fact, slug } of corpus) {
        const existing = overlay[slug];
        if (existing && !force) {
          const existingQa = validateTranslatedFactPayload(existing, fact);
          if (existingQa.valid) {
            langSkipped += 1;
            totalSkipped += 1;
            continue;
          }
          if (validateOnly) {
            console.error(
              `[translate-facts] QA failure in ${langMeta.code}/${slug}: ${existingQa.errors.join('; ')}`
            );
            langFailed += 1;
            totalFailed += 1;
            continue;
          }
        } else if (validateOnly) {
          // In --validate-only mode, report missing translations as failures
          console.error(`[translate-facts] Missing translation for ${langMeta.code}/${slug}`);
          langFailed += 1;
          totalFailed += 1;
          continue;
        }

        if (limit > 0 && processedForLang >= limit) {
          break;
        }
        processedForLang += 1;

        if (dryRun) {
          langTranslated += 1;
          totalTranslated += 1;
          continue;
        }

        const result = await translateFactViaGemini(fact, langMeta, slug, token);
        if (!result) {
          langFailed += 1;
          totalFailed += 1;
          console.error(`[translate-facts] Failed to translate ${slug} -> ${langMeta.code}`);
        } else {
          overlay[slug] = result.payload;
          await writeOverlayFileAtomic(langMeta.code, overlay);
          langTranslated += 1;
          totalTranslated += 1;

          if (dbPool) {
            try {
              const updated = await upsertFactTranslationToDb(
                dbPool,
                slug,
                langMeta.code,
                result.payload,
                overwriteDb
              );
              if (updated) totalDbUpserted += 1;
            } catch (dbErr) {
              console.warn(
                `[translate-facts] DB upsert failed for ${slug}/${langMeta.code}:`,
                dbErr?.message || dbErr
              );
            }
          }
        }

        if (delayMs > 0) {
          await sleep(delayMs);
        }
      }

      console.log(
        `[translate-facts] [${langMeta.code}] ${dryRun ? 'pending' : 'translated'}=${langTranslated}, skipped=${langSkipped}, failed=${langFailed}`
      );
    }
  } finally {
    if (dbPool) {
      await dbPool.end();
    }
  }

  console.log(
    `[translate-facts] Summary: ${dryRun ? 'pending' : 'translated'}=${totalTranslated}, skipped=${totalSkipped}, failed=${totalFailed}, dbUpserted=${totalDbUpserted}`
  );

  if (totalFailed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[translate-facts] Fatal error:', err);
  process.exit(1);
});
