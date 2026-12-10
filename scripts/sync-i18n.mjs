#!/usr/bin/env node
/**
 * Syncs UI translation dictionaries (`i18n/locales/<lang>.json`) across all 12
 * enabled languages, optionally translates missing keys via Gemini, and upserts
 * into Postgres `public.ui_translations`.
 *
 * Usage:
 *   node scripts/sync-i18n.mjs --dry-run
 *   node scripts/sync-i18n.mjs --lang=es --from-gemini
 *   node scripts/sync-i18n.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOCALES_DIR = path.join(ROOT_DIR, 'i18n', 'locales');
const SOURCE_HASHES_PATH = path.join(LOCALES_DIR, '.source-hashes.json');

const ENABLED_LANGS = [
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish' },
  { code: 'en', nativeName: 'English', englishName: 'English' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German' },
  { code: 'fr', nativeName: 'Français', englishName: 'French' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian' },
  { code: 'zh', nativeName: '中文', englishName: 'Simplified Chinese' },
];

const GEMINI_FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
];
const DEFAULT_AI_MODEL =
  String(process.env.GEMINI_MODEL || process.env.AI_MODEL_NAME || 'gemini-3.6-flash').trim() ||
  'gemini-3.6-flash';

function getGeminiModelCandidates() {
  const candidates = [
    process.env.GEMINI_MODEL,
    process.env.AI_MODEL_NAME,
    ...GEMINI_FALLBACK_MODELS,
  ];
  const seen = new Set();
  const out = [];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean || /^gemini-2\.0-flash/i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : [...GEMINI_FALLBACK_MODELS];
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

function getArgValue(prefix) {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

function extractJsonObject(rawText) {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function translateMissingWithGemini({ langMeta, missingEntries }) {
  const token =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.AI_API_KEY?.trim() ||
    process.env.OPENAI_API_KEY?.trim() ||
    '';
  if (!token) {
    console.warn(
      `[sync-i18n] Skipping Gemini translation for ${langMeta.code}: GEMINI_API_KEY/AI_API_KEY missing`
    );
    return {};
  }

  const systemPrompt =
    'You are a native UI localization engineer for Scrolly, a concise micro-learning mobile web app. Return ONLY valid JSON mapping the exact input keys to natural, idiomatic UI translations. Preserve placeholders like {step}, brand names (Scrolly, Scrolla, Word Lab, WhatsApp, X, XP), and emojis.';
  const userPrompt = `Translate the following English UI strings into ${langMeta.englishName} (${langMeta.nativeName}, BCP-47 base "${langMeta.code}"). Keep concise mobile button/label lengths.\n\n${JSON.stringify(
    missingEntries,
    null,
    2
  )}`;

  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || '').trim();
  const modelCandidates = getGeminiModelCandidates();
  let responseText = '';

  if (customEndpoint) {
    const res = await fetch(customEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: DEFAULT_AI_MODEL,
        response_format: { type: 'json_object' },
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Custom AI endpoint HTTP ${res.status}`);
    }
    const payload = await res.json();
    responseText = payload?.choices?.[0]?.message?.content || '';
  } else {
    let lastError = 'Gemini request failed';
    for (const modelName of modelCandidates) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(token)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (res.ok) {
        const payload = await res.json();
        const parts = payload?.candidates?.[0]?.content?.parts || [];
        responseText = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => p.text)
          .join('\n');
        break;
      }
      const errBody = await res.text().catch(() => '');
      lastError = `Gemini HTTP ${res.status} (${modelName}): ${errBody.slice(0, 200)}`;
      if (res.status === 404 || /NOT_FOUND|not\s+found/i.test(errBody)) {
        continue;
      }
      throw new Error(lastError);
    }
    if (!responseText) {
      throw new Error(lastError);
    }
  }

  const parsed = extractJsonObject(responseText);
  if (!parsed) {
    throw new Error(`Failed to parse Gemini JSON for ${langMeta.code}`);
  }
  const out = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (k in missingEntries && typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}

async function readLocaleFile(code) {
  const filePath = path.join(LOCALES_DIR, `${code}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function writeLocaleFile(code, orderedObj) {
  await fs.mkdir(LOCALES_DIR, { recursive: true });
  const filePath = path.join(LOCALES_DIR, `${code}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(orderedObj, null, 2)}\n`, 'utf8');
}

function hashSourceValue(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').slice(0, 16);
}

async function readSourceHashes() {
  try {
    const raw = await fs.readFile(SOURCE_HASHES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { exists: true, hashes: parsed };
    }
    return { exists: false, hashes: {} };
  } catch {
    return { exists: false, hashes: {} };
  }
}

async function writeSourceHashes(hashes) {
  await fs.mkdir(LOCALES_DIR, { recursive: true });
  await fs.writeFile(SOURCE_HASHES_PATH, `${JSON.stringify(hashes, null, 2)}\n`, 'utf8');
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const fromGemini = process.argv.includes('--from-gemini');
  const onlyLang = getArgValue('--lang=').toLowerCase();

  const enDict = await readLocaleFile('en');
  const enKeys = Object.keys(enDict);
  if (enKeys.length === 0) {
    throw new Error('Base locale i18n/locales/en.json is missing or empty.');
  }

  const currentEnHashes = {};
  for (const key of enKeys) {
    if (typeof enDict[key] !== 'string' || enDict[key].trim().length === 0) {
      throw new Error(`Base locale i18n/locales/en.json has an empty value for key "${key}".`);
    }
    currentEnHashes[key] = hashSourceValue(enDict[key].trim());
  }

  const { exists: manifestExists, hashes: savedHashes } = await readSourceHashes();
  const staleKeys = enKeys.filter((key) => savedHashes[key] !== currentEnHashes[key]);
  const extraManifestKeys = Object.keys(savedHashes).filter((key) => !(key in enDict));

  const targets = onlyLang ? ENABLED_LANGS.filter((item) => item.code === onlyLang) : ENABLED_LANGS;

  if (targets.length === 0) {
    throw new Error(`Unknown or disabled --lang=${onlyLang}`);
  }

  const loadedByLang = new Map();
  let hasErrors = false;

  if (!manifestExists) {
    console.warn(
      '[sync-i18n] Missing source hash manifest i18n/locales/.source-hashes.json (run `npm run i18n:sync`).'
    );
    if (dryRun) {
      hasErrors = true;
    }
  } else {
    if (staleKeys.length > 0) {
      const sample = staleKeys.slice(0, 8).join(', ');
      console.warn(
        `[sync-i18n] Detected ${staleKeys.length} stale/changed English source key(s): ${sample}${
          staleKeys.length > 8 ? ', ...' : ''
        }`
      );
      if (dryRun) {
        hasErrors = true;
      }
    }
    if (extraManifestKeys.length > 0) {
      const sample = extraManifestKeys.slice(0, 8).join(', ');
      console.warn(
        `[sync-i18n] Detected ${extraManifestKeys.length} extra key(s) in .source-hashes.json: ${sample}${
          extraManifestKeys.length > 8 ? ', ...' : ''
        }`
      );
      if (dryRun) {
        hasErrors = true;
      }
    }
  }

  for (const langMeta of targets) {
    const current = await readLocaleFile(langMeta.code);
    const missingEntries = {};
    for (const key of enKeys) {
      if (typeof current[key] !== 'string' || current[key].trim().length === 0) {
        missingEntries[key] = enDict[key];
      }
    }

    const extraKeys = Object.keys(current).filter((key) => !(key in enDict));
    const staleEntries = {};
    if (langMeta.code !== 'en' && manifestExists) {
      for (const key of staleKeys) {
        if (!(key in missingEntries)) {
          staleEntries[key] = enDict[key];
        }
      }
    }

    const missingCount = Object.keys(missingEntries).length;
    const staleCount = Object.keys(staleEntries).length;
    const toTranslate = { ...missingEntries, ...staleEntries };
    const translateCount = Object.keys(toTranslate).length;

    if (translateCount > 0 && fromGemini && !dryRun && langMeta.code !== 'en') {
      console.log(
        `[sync-i18n] Translating ${translateCount} key(s) (${missingCount} missing, ${staleCount} stale) for ${langMeta.code} via Gemini...`
      );
      const translated = await translateMissingWithGemini({
        langMeta,
        missingEntries: toTranslate,
      });
      Object.assign(current, translated);
    }

    const ordered = {};
    let remainingMissing = 0;
    for (const key of enKeys) {
      const val =
        typeof current[key] === 'string' && current[key].trim() ? current[key].trim() : '';
      if (!val) {
        remainingMissing += 1;
        ordered[key] = enDict[key];
      } else {
        ordered[key] = val;
      }
    }

    if (remainingMissing > 0) {
      console.warn(
        `[sync-i18n] ${langMeta.code}: ${remainingMissing}/${enKeys.length} missing or empty key(s)`
      );
      if (dryRun) {
        hasErrors = true;
      }
    }
    if (extraKeys.length > 0) {
      const sample = extraKeys.slice(0, 8).join(', ');
      console.warn(
        `[sync-i18n] ${langMeta.code}: ${extraKeys.length} extra key(s) not in en.json: ${sample}${
          extraKeys.length > 8 ? ', ...' : ''
        }`
      );
      if (dryRun) {
        hasErrors = true;
      }
    }
    if (remainingMissing === 0 && extraKeys.length === 0) {
      console.log(`[sync-i18n] ${langMeta.code}: ${enKeys.length}/${enKeys.length} keys ready`);
    }

    const shouldWriteLocale =
      !dryRun &&
      (missingCount > 0 ||
        extraKeys.length > 0 ||
        (fromGemini && staleCount > 0 && langMeta.code !== 'en'));

    if (shouldWriteLocale) {
      await writeLocaleFile(langMeta.code, ordered);
    }
    loadedByLang.set(langMeta.code, ordered);
  }

  if (dryRun) {
    if (hasErrors) {
      throw new Error(
        'Dry-run validation failed: missing, extra, or stale translation keys detected.'
      );
    }
    console.log(`[sync-i18n] Dry-run OK (${targets.length} locales validated, 0 DB/API writes).`);
    return;
  }

  if (!onlyLang && (!manifestExists || staleKeys.length > 0 || extraManifestKeys.length > 0)) {
    await writeSourceHashes(currentEnHashes);
    console.log(
      `[sync-i18n] Updated i18n/locales/.source-hashes.json (${enKeys.length} source hashes).`
    );
  }

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    console.log('[sync-i18n] DATABASE_URL not set; skipping Postgres ui_translations sync.');
    return;
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolveSslConfig(databaseUrl),
    max: 2,
    connectionTimeoutMillis: 10_000,
  });

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.ui_translations (
        lang TEXT PRIMARY KEY,
        strings JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    for (const [langCode, strings] of loadedByLang.entries()) {
      await pool.query(
        `INSERT INTO public.ui_translations (lang, strings, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (lang) DO UPDATE SET
           strings = EXCLUDED.strings,
           updated_at = NOW()`,
        [langCode, JSON.stringify(strings)]
      );
      console.log(`[sync-i18n] Upserted public.ui_translations row for "${langCode}"`);
    }
  } finally {
    await pool.end();
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('[sync-i18n] Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
