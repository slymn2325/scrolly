import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getCategoryMeta } from '@/i18n/translations';
import {
  ensureSchema,
  getAllFactsServer,
  getPool,
  getVocabularyCardsFilteredServer,
  hasDatabaseUrl,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import {
  getDefaultTargetLang,
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getEmailFromAddress } from '@/lib/mailer';
import { createRequestBudget } from '@/lib/requestBudget';
import { timingSafeStringEqual } from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { buildFactHref, getFactPrimarySlug } from '@/utils/factsData';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const WEEKLY_DIGEST_LOCK_KEY = 87201402;
const DIGEST_BATCH_BUDGET_MS = 20_000;
const DIGEST_CONCURRENCY = 5;
const DIGEST_SEND_TIMEOUT_MS = 5_000;
const DIGEST_MIN_REMAINING_MS = 1_500;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

interface DigestCopy {
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  missBadgePrefix: string;
  readBtn: string;
  vocabSectionTitle: string;
  vocabCta: string;
  footerNote: string;
}

const DIGEST_COPY: Partial<Record<EnabledLanguageCode, DigestCopy>> = {
  tr: {
    subject: 'Scrolly Haftalık Özet: En Çok Yanılınan 5 Gerçek + 1 Dil Kartı',
    preheader: 'Bu hafta topluluğun en çok yanıldığı 5 şaşırtıcı bilgi ve haftanın kelimesi.',
    heading: 'En Çok Yanılınan 5 Gerçek + 1 Dil Kartı',
    intro: 'Geçen hafta Scrolly keşifçilerinin tahminlerinde en çok yanıldığı 5 bilimsel gerçeği ve haftanın dil kartını senin için seçtik.',
    missBadgePrefix: 'Ortalama isabet',
    readBtn: 'Kartı Keşfet →',
    vocabSectionTitle: 'Haftanın Dil Kartı',
    vocabCta: 'Word Lab’da Dinle →',
    footerNote: 'Bu e-postayı Scrolly haftalık özet aboneliğin açık olduğu için aldın.',
  },
  en: {
    subject: 'Scrolly Weekly Digest: Top 5 Most-Missed Facts + 1 Word Card',
    preheader: 'The 5 surprising facts explorers missed most this week, plus 1 curated word card.',
    heading: 'Top 5 Most-Missed Facts + 1 Word Card',
    intro: 'Here are the 5 primary-source discoveries that surprised the Scrolly community most this week, along with your featured Word Lab card.',
    missBadgePrefix: 'Avg accuracy',
    readBtn: 'Explore Card →',
    vocabSectionTitle: 'Word Card of the Week',
    vocabCta: 'Practice in Word Lab →',
    footerNote: 'You received this weekly digest because weekly digest emails are enabled on your Scrolly profile.',
  },
  es: {
    subject: 'Resumen Semanal de Scrolly: 5 Datos Más Fallados + 1 Tarjeta de Idioma',
    preheader: 'Los 5 descubrimientos más sorprendentes de esta semana y una tarjeta de vocabulario.',
    heading: '5 Datos Más Sorprendentes + 1 Tarjeta de Idioma',
    intro: 'Seleccionamos los 5 datos científicos donde más falló la comunidad esta semana junto a tu tarjeta semanal.',
    missBadgePrefix: 'Precisión media',
    readBtn: 'Explorar →',
    vocabSectionTitle: 'Tarjeta de Idioma de la Semana',
    vocabCta: 'Practicar →',
    footerNote: 'Recibiste este resumen porque activaste el resumen semanal en Scrolly.',
  },
  de: {
    subject: 'Scrolly Wochenrückblick: 5 Meistunterschätzte Fakten + 1 Sprachkarte',
    preheader: 'Die 5 überraschendsten Fakten der Woche und deine Sprachkarte.',
    heading: '5 Meistunterschätzte Fakten + 1 Sprachkarte',
    intro: 'Diese 5 geprüften Fakten haben die Scrolly-Community diese Woche am meisten überrascht.',
    missBadgePrefix: 'Ø Trefferquote',
    readBtn: 'Entdecken →',
    vocabSectionTitle: 'Sprachkarte der Woche',
    vocabCta: 'Im Sprachlabor üben →',
    footerNote: 'Du erhältst diese Mail, weil dein wöchentlicher Scrolly-Digest aktiv ist.',
  },
};

function getDigestCopy(lang: EnabledLanguageCode): DigestCopy {
  return DIGEST_COPY[lang] ?? DIGEST_COPY.en!;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderBreaks(value: string): string {
  return String(value || '').replace(/[\r\n\0]+/g, ' ').trim();
}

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

interface DigestFactItem {
  fact: FactCard;
  avgAccuracy: number | null;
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

function resolveFactCopyForLang(fact: FactCard, lang: EnabledLanguageCode) {
  const translated = fact.translations?.[lang];
  const base = lang === 'tr' ? fact.tr : fact.en;
  const title = (translated?.title || base.title || fact.en.title).trim();
  const summary = (translated?.factText || base.factText || fact.en.factText).trim();
  const source = (
    translated?.sourceName ||
    base.sourceName ||
    fact.sourceName ||
    base.sourceHint ||
    'Scrolly'
  ).trim();
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label[lang] ?? catMeta.label.en;
  const slug = getFactPrimarySlug(fact);
  const href = `${PUBLIC_SITE_ORIGIN}${buildFactHref(slug, lang === 'tr' ? 'tr' : 'en')}`;
  return { title, summary, source, emoji: fact.emoji || catMeta.emoji, catLabel, href };
}

function buildWeeklyDigestEmail(params: {
  lang: EnabledLanguageCode;
  facts: DigestFactItem[];
  vocab: VocabularyCard | null;
}): { subject: string; html: string; text: string } {
  const { lang, facts, vocab } = params;
  const copy = getDigestCopy(lang);
  const dir = getLanguageMeta(lang)?.dir ?? 'ltr';

  const factHtmlRows = facts
    .map((item, idx) => {
      const f = resolveFactCopyForLang(item.fact, lang);
      const statBadge =
        item.avgAccuracy !== null
          ? `<span style="display:inline-block;margin-left:8px;padding:3px 10px;border-radius:999px;background-color:#FEE2E2;color:#991B1B;font-size:11px;font-weight:700;">${escapeHtml(copy.missBadgePrefix)}: %${item.avgAccuracy}</span>`
          : '';
      return `
        <tr>
          <td style="padding:0 0 14px 0;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:16px;">
              <tr>
                <td style="padding:16px 18px;">
                  <div style="font-size:11px;font-weight:800;color:#4F46E5;text-transform:uppercase;letter-spacing:0.05em;">
                    #${idx + 1} · ${escapeHtml(f.emoji)} ${escapeHtml(f.catLabel)}
                    ${statBadge}
                  </div>
                  <h2 style="margin:8px 0 6px 0;font-size:17px;font-weight:800;line-height:1.35;color:#0F172A;">
                    ${escapeHtml(f.title)}
                  </h2>
                  <p style="margin:0 0 10px 0;font-size:14px;line-height:1.55;color:#475569;">
                    ${escapeHtml(f.summary)}
                  </p>
                  <div style="font-size:12px;font-weight:700;">
                    <a href="${escapeHtml(f.href)}" style="color:#4F46E5;text-decoration:none;">${escapeHtml(copy.readBtn)}</a>
                    <span style="color:#64748B;"> · ${escapeHtml(f.source)}</span>
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('\n');

  const vocabTargetUrl =
    lang === 'en'
      ? `${PUBLIC_SITE_ORIGIN}/en/?category=vocabulary`
      : `${PUBLIC_SITE_ORIGIN}/?category=vocabulary`;

  const vocabBlockHtml = vocab
    ? `
      <tr>
        <td style="padding:6px 0 18px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0F172A;border:1.5px solid #312E81;border-radius:18px;color:#F8FAFC;">
            <tr>
              <td style="padding:20px;">
                <div style="font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#818CF8;">
                  🌐 ${escapeHtml(copy.vocabSectionTitle)} · ${escapeHtml((vocab.cefrLevel || 'B2').toUpperCase())}
                </div>
                <div style="margin:8px 0 4px 0;font-size:26px;font-weight:800;color:#F8FAFC;">
                  ${escapeHtml(vocab.word)}
                  <span style="font-size:15px;font-weight:600;color:#A5B4FC;margin-left:8px;">${escapeHtml(vocab.romanization || vocab.phonetic)}</span>
                </div>
                <div style="margin:0 0 8px 0;font-size:16px;font-weight:700;color:#34D399;">
                  ${escapeHtml(lang === 'en' ? vocab.definitionEn : vocab.meaningTr || vocab.definitionEn)}
                </div>
                <p style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:#CBD5E1;">
                  “${escapeHtml(vocab.exampleEn)}”
                </p>
                <a href="${escapeHtml(vocabTargetUrl)}" style="display:inline-block;padding:10px 18px;border-radius:12px;background-color:#4F46E5;color:#FFFFFF;font-size:12px;font-weight:800;text-decoration:none;">
                  ${escapeHtml(copy.vocabCta)}
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(copy.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;">
    <tr>
      <td align="center" style="padding:28px 14px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:24px 24px 18px 24px;border-bottom:1px solid #E2E8F0;">
              <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;color:#4F46E5;">SCROLLY WEEKLY DIGEST</div>
              <h1 style="margin:6px 0 8px 0;font-size:22px;font-weight:800;line-height:1.25;color:#0F172A;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0;font-size:14px;line-height:1.55;color:#475569;">${escapeHtml(copy.intro)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px 8px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                ${factHtmlRows}
                ${vocabBlockHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 22px 24px;border-top:1px solid #E2E8F0;background-color:#F8FAFC;text-align:center;">
              <p style="margin:0 0 8px 0;font-size:12px;color:#64748B;">${escapeHtml(copy.footerNote)}</p>
              <a href="${escapeHtml(PUBLIC_SITE_ORIGIN)}" style="font-size:12px;font-weight:800;color:#4F46E5;text-decoration:none;">scrolly.live</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    copy.heading,
    '',
    copy.intro,
    '',
    ...facts.map((item, idx) => {
      const f = resolveFactCopyForLang(item.fact, lang);
      return `${idx + 1}. ${f.title}\n${f.summary}\n${f.href}`;
    }),
    ...(vocab
      ? [
          '',
          `${copy.vocabSectionTitle}: ${vocab.word} (${vocab.romanization || vocab.phonetic}) — ${
            lang === 'en' ? vocab.definitionEn : vocab.meaningTr || vocab.definitionEn
          }`,
          vocabTargetUrl,
        ]
      : []),
    '',
    copy.footerNote,
  ];

  return {
    subject: copy.subject,
    html,
    text: textLines.join('\n'),
  };
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; error?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, error: 'resend_unconfigured' };
    }
    return { ok: true };
  }

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: params.signal ?? AbortSignal.timeout(DIGEST_SEND_TIMEOUT_MS),
      body: JSON.stringify({
        from: stripHeaderBreaks(getEmailFromAddress()),
        to: [stripHeaderBreaks(params.to)],
        subject: stripHeaderBreaks(params.subject),
        html: params.html,
        text: params.text,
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
    const lockClient = dryRun ? null : await pool.connect();
    let lockAcquired = false;

    try {
      if (lockClient) {
        const lockRes = await lockClient.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [WEEKLY_DIGEST_LOCK_KEY]
        );
        lockAcquired = Boolean(lockRes.rows[0]?.locked);
        if (!lockAcquired) {
          return NextResponse.json(
            {
              ok: false,
              skipped: true,
              error: 'weekly_digest_locked',
            },
            { status: 409, headers: NO_STORE_HEADERS }
          );
        }
      }

      const batchBudget = createRequestBudget(DIGEST_BATCH_BUDGET_MS);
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

      const emailCacheByLangPair = new Map<
        string,
        Promise<{ subject: string; html: string; text: string }>
      >();

      const getRenderedEmail = (uiLang: EnabledLanguageCode, targetLang: EnabledLanguageCode) => {
        const pairKey = `${uiLang}->${targetLang}`;
        let pending = emailCacheByLangPair.get(pairKey);
        if (!pending) {
          pending = selectWeeklyVocabCard(uiLang, targetLang).then((vocab) =>
            buildWeeklyDigestEmail({
              lang: uiLang,
              facts: topFacts,
              vocab,
            })
          );
          emailCacheByLangPair.set(pairKey, pending);
        }
        return pending;
      };

      let sentCount = 0;
      let failedCount = 0;
      let nextIndex = 0;
      let stoppedEarly = false;

      const workerCount = Math.max(1, Math.min(DIGEST_CONCURRENCY, recipients.length));
      const runWorker = async () => {
        while (true) {
          const currentIndex = nextIndex;
          if (currentIndex >= recipients.length) return;
          if (batchBudget.isExpired(DIGEST_MIN_REMAINING_MS)) {
            stoppedEarly = true;
            return;
          }
          nextIndex += 1;

          const recipient = recipients[currentIndex];
          const rendered = await getRenderedEmail(recipient.uiLang, recipient.targetLang);

          if (batchBudget.isExpired(DIGEST_MIN_REMAINING_MS)) {
            stoppedEarly = true;
            return;
          }

          const { signal, cleanup } = batchBudget.createAttemptSignal(DIGEST_SEND_TIMEOUT_MS);
          let delivery: { ok: boolean; error?: string };
          try {
            delivery = await sendViaResend({
              to: recipient.email,
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
              signal,
            });
          } finally {
            cleanup();
          }

          if (delivery.ok) {
            await pool.query(
              `UPDATE profiles
               SET weekly_digest_last_sent_at = NOW()
               WHERE device_id = ANY($1::text[])`,
              [recipient.deviceIds]
            );
            sentCount += 1;
          } else {
            failedCount += 1;
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const processedCount = sentCount + failedCount;
      return NextResponse.json(
        {
          ok: true,
          dryRun: false,
          eligibleCount: recipients.length,
          sentCount,
          failedCount,
          remainingCount: Math.max(0, recipients.length - processedCount),
          stoppedEarly,
          factCount: topFacts.length,
        },
        { headers: NO_STORE_HEADERS }
      );
    } finally {
      if (lockClient) {
        if (lockAcquired) {
          await lockClient
            .query('SELECT pg_advisory_unlock($1)', [WEEKLY_DIGEST_LOCK_KEY])
            .catch(() => {});
        }
        lockClient.release();
      }
    }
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
