import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  ensureSchema,
  getAllFactsServer,
  getPool,
  getVocabularyCardsFilteredServer,
  hasDatabaseUrl,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import {
  buildDigestUnsubscribeUrl,
  buildWeeklyDigestEmail,
  stripHeaderBreaks,
  type DigestFactItem,
} from '@/lib/digestEmail';
import {
  getDefaultTargetLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getEmailFromAddress } from '@/lib/mailer';
import { timingSafeStringEqual } from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { getFactPrimarySlug } from '@/utils/factsData';

export const dynamic = 'force-dynamic';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function verifyCronSecret(request: Request): boolean {
  const expected =
    process.env.AUTH_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.ADMIN_API_SECRET?.trim() ||
    '';
  if (!expected) return false;

  const authHeader = (request.headers.get('authorization') || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const bearerToken = bearerMatch?.[1]?.trim() || '';
  const cronHeader = (request.headers.get('x-cron-secret') || '').trim();
  const authSecretHeader = (request.headers.get('x-auth-secret') || '').trim();

  const candidate = bearerToken || cronHeader || authSecretHeader;
  if (!candidate) return false;
  return timingSafeStringEqual(candidate, expected);
}

async function selectTop5MostMissedFacts(): Promise<DigestFactItem[]> {
  const fallbackPool = loadSeedFactsFromDisk();

  if (!hasDatabaseUrl()) {
    return fallbackPool.slice(0, 5).map((fact, idx) => ({
      fact,
      avgAccuracy: 38 + idx * 4,
    }));
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const allFacts = await getAllFactsServer();
    const bySlug = new Map<string, FactCard>();
    for (const f of allFacts) {
      bySlug.set(getFactPrimarySlug(f), f);
    }

    const missedRes = await pool.query<{
      slug: string;
      avg_accuracy: string | number | null;
      guess_attempts: number | null;
    }>(
      `SELECT slug, avg_accuracy, guess_attempts
       FROM fact_engagement_summary
       ORDER BY
         CASE WHEN guess_attempts > 0 THEN 0 ELSE 1 END ASC,
         avg_accuracy ASC,
         guess_attempts DESC,
         created_at DESC
       LIMIT 10`
    );

    const picked: DigestFactItem[] = [];
    const seen = new Set<string>();
    for (const row of missedRes.rows) {
      const fact = bySlug.get(row.slug);
      if (!fact || seen.has(fact.id)) continue;
      seen.add(fact.id);
      const avg = Number(row.avg_accuracy);
      picked.push({
        fact,
        avgAccuracy:
          Number(row.guess_attempts) > 0 && Number.isFinite(avg)
            ? Math.max(0, Math.min(100, Math.round(avg)))
            : null,
      });
      if (picked.length >= 5) break;
    }

    for (const f of allFacts.length > 0 ? allFacts : fallbackPool) {
      if (picked.length >= 5) break;
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      picked.push({ fact: f, avgAccuracy: null });
    }

    return picked;
  } catch (err) {
    console.warn('[weekly-digest] Falling back to seed facts:', err);
    return fallbackPool.slice(0, 5).map((fact) => ({ fact, avgAccuracy: null }));
  }
}

async function selectWeeklyVocabCard(
  nativeLang: EnabledLanguageCode,
  targetLang: EnabledLanguageCode
): Promise<VocabularyCard | null> {
  const weekSeed = Math.floor(Date.now() / (7 * 86_400_000));
  const filtered = await getVocabularyCardsFilteredServer({
    nativeLang,
    targetLang,
    limit: 50,
  }).catch(() => ({ vocabulary: [] as VocabularyCard[] }));
  const pool = filtered.vocabulary.length > 0 ? filtered.vocabulary : getVocabularyFacts();
  if (pool.length === 0) return null;
  return pool[weekSeed % pool.length] ?? pool[0];
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, error: 'resend_unconfigured' };
    }
    return { ok: true };
  }

  const safeUnsubscribeUrl = params.unsubscribeUrl
    ? stripHeaderBreaks(params.unsubscribeUrl)
    : '';
  const extraHeaders = safeUnsubscribeUrl
    ? {
        'List-Unsubscribe': `<${safeUnsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      }
    : undefined;

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: stripHeaderBreaks(getEmailFromAddress()),
        to: [stripHeaderBreaks(params.to)],
        subject: stripHeaderBreaks(params.subject),
        html: params.html,
        text: params.text,
        ...(extraHeaders ? { headers: extraHeaders } : {}),
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `resend_http_${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'resend_network_error' };
  }
}

interface OptedInRecipient {
  email: string;
  uiLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  deviceIds: string[];
}

async function handleWeeklyDigest(request: Request) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  let bodyDryRun = false;
  let bodyForce = false;
  if (request.method === 'POST') {
    try {
      const json = (await request.json()) as { dryRun?: unknown; force?: unknown } | null;
      if (json && typeof json === 'object') {
        bodyDryRun = Boolean(json.dryRun);
        bodyForce = Boolean(json.force);
      }
    } catch {
      // Empty POST body is fine for scheduled triggers
    }
  }

  const dryRun = bodyDryRun || url.searchParams.get('dryRun') === '1';
  const force = bodyForce || url.searchParams.get('force') === '1';

  const topFacts = await selectTop5MostMissedFacts();
  if (!hasDatabaseUrl()) {
    const sampleEmail = buildWeeklyDigestEmail({
      lang: 'tr',
      facts: topFacts,
      vocab: await selectWeeklyVocabCard('tr', 'en'),
    });
    return NextResponse.json(
      {
        ok: true,
        source: 'local',
        dryRun: true,
        eligibleCount: 0,
        sentCount: 0,
        failedCount: 0,
        factCount: topFacts.length,
        previewSubject: sampleEmail.subject,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const forceClause = force
      ? ''
      : `AND (p.weekly_digest_last_sent_at IS NULL OR p.weekly_digest_last_sent_at < NOW() - INTERVAL '6 days')`;

    const res = await pool.query<{
      device_id: string;
      email: string;
      ui_lang: string | null;
      native_lang: string | null;
      active_target_lang: string | null;
    }>(
      `SELECT p.device_id,
              LOWER(TRIM(u.email)) AS email,
              p.ui_lang,
              p.native_lang,
              p.active_target_lang
       FROM profiles p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.weekly_digest_opt_in = TRUE
         AND u.email IS NOT NULL
         AND TRIM(u.email) <> ''
         ${forceClause}
       ORDER BY p.updated_at DESC
       LIMIT 500`
    );

    const byEmail = new Map<string, OptedInRecipient>();
    for (const row of res.rows) {
      const email = String(row.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      const uiLang =
        normalizeEnabledLanguage(row.ui_lang) ??
        normalizeEnabledLanguage(row.native_lang) ??
        'tr';
      const targetLang =
        normalizeEnabledLanguage(row.active_target_lang) ?? getDefaultTargetLang(uiLang);

      const existing = byEmail.get(email);
      if (existing) {
        existing.deviceIds.push(row.device_id);
      } else {
        byEmail.set(email, {
          email,
          uiLang,
          targetLang,
          deviceIds: [row.device_id],
        });
      }
    }

    const recipients = Array.from(byEmail.values());
    if (dryRun) {
      return NextResponse.json(
        {
          ok: true,
          dryRun: true,
          eligibleCount: recipients.length,
          sentCount: 0,
          failedCount: 0,
          factCount: topFacts.length,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const vocabCacheByLangPair = new Map<string, VocabularyCard | null>();

    let sentCount = 0;
    let failedCount = 0;
    const sentDeviceIds: string[] = [];

    for (const recipient of recipients) {
      const pairKey = `${recipient.uiLang}->${recipient.targetLang}`;
      let vocab: VocabularyCard | null;
      if (vocabCacheByLangPair.has(pairKey)) {
        vocab = vocabCacheByLangPair.get(pairKey) ?? null;
      } else {
        vocab = await selectWeeklyVocabCard(recipient.uiLang, recipient.targetLang);
        vocabCacheByLangPair.set(pairKey, vocab);
      }

      const unsubscribeUrl = buildDigestUnsubscribeUrl(recipient.email, recipient.uiLang);
      const rendered = buildWeeklyDigestEmail({
        lang: recipient.uiLang,
        facts: topFacts,
        vocab,
        unsubscribeUrl,
      });

      const delivery = await sendViaResend({
        to: recipient.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        unsubscribeUrl,
      });

      if (delivery.ok) {
        sentCount += 1;
        sentDeviceIds.push(...recipient.deviceIds);
      } else {
        failedCount += 1;
      }
    }

    if (sentDeviceIds.length > 0) {
      await pool.query(
        `UPDATE profiles
         SET weekly_digest_last_sent_at = NOW()
         WHERE device_id = ANY($1::text[])`,
        [sentDeviceIds]
      );
    }

    return NextResponse.json(
      {
        ok: true,
        dryRun: false,
        eligibleCount: recipients.length,
        sentCount,
        failedCount,
        factCount: topFacts.length,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API /api/cron/weekly-digest] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'weekly_digest_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: Request) {
  return handleWeeklyDigest(request);
}

export async function POST(request: Request) {
  return handleWeeklyDigest(request);
}
