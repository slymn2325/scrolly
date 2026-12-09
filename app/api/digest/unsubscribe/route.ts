import { NextResponse } from 'next/server';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { escapeHtml, verifyDigestUnsubscribeToken } from '@/lib/digestEmail';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

type UnsubLang = 'tr' | 'en';

function resolveLang(url: URL, request: Request): UnsubLang {
  const param = (url.searchParams.get('lang') || '').trim().toLowerCase();
  if (param === 'tr') return 'tr';
  if (param === 'en') return 'en';
  const acceptLang = (request.headers.get('accept-language') || '').toLowerCase();
  return acceptLang.startsWith('tr') ? 'tr' : 'en';
}

function prefersJson(request: Request): boolean {
  const accept = (request.headers.get('accept') || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

function renderConfirmationHtml(params: {
  ok: boolean;
  lang: UnsubLang;
  email?: string;
}): string {
  const { ok, lang, email } = params;
  const homeUrl = lang === 'en' ? `${PUBLIC_SITE_ORIGIN}/en` : PUBLIC_SITE_ORIGIN;

  const title = ok
    ? lang === 'tr'
      ? 'Haftalık özet aboneliğinden çıkıldı'
      : 'Unsubscribed from Weekly Digest'
    : lang === 'tr'
      ? 'Geçersiz abonelikten çıkma bağlantısı'
      : 'Invalid unsubscribe link';

  const body = ok
    ? lang === 'tr'
      ? `${email ? `${escapeHtml(email)} adresi için ` : ''}Scrolly haftalık özet e-postaları kapatıldı. İstediğin zaman Profil → Ayarlar bölümünden tekrar açabilirsin.`
      : `Scrolly weekly digest emails have been turned off${email ? ` for ${escapeHtml(email)}` : ''}. You can re-enable them anytime in Profile → Settings.`
    : lang === 'tr'
      ? 'Bu bağlantı geçersiz veya bozulmuş. Haftalık özet tercihini Scrolly Profil → Ayarlar bölümünden güncelleyebilirsin.'
      : 'This unsubscribe link is invalid or malformed. You can manage your weekly digest preference anytime in Scrolly Profile → Settings.';

  const cta = lang === 'tr' ? "Scrolly'ye dön" : 'Back to Scrolly';
  const badgeBg = ok ? '#D1FAE5' : '#FEE2E2';
  const badgeColor = ok ? '#065F46' : '#991B1B';
  const badgeText = ok
    ? lang === 'tr'
      ? 'ABONELİK KAPATILDI'
      : 'UNSUBSCRIBED'
    : lang === 'tr'
      ? 'BAĞLANTI GEÇERSİZ'
      : 'INVALID LINK';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} — Scrolly</title>
</head>
<body style="margin:0;padding:24px;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F8FAFC;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;box-sizing:border-box;">
  <main style="width:100%;max-width:440px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:20px;padding:28px 24px;box-shadow:0 12px 32px -12px rgba(15,23,42,0.12);text-align:center;">
    <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;letter-spacing:0.06em;">${escapeHtml(badgeText)}</span>
    <h1 style="margin:16px 0 10px 0;font-size:22px;line-height:1.3;font-weight:800;color:#0F172A;">${escapeHtml(title)}</h1>
    <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#475569;">${body}</p>
    <a href="${escapeHtml(homeUrl)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#4F46E5;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(cta)}</a>
  </main>
</body>
</html>`;
}

async function extractToken(request: Request, url: URL): Promise<string> {
  const queryToken = (url.searchParams.get('token') || '').trim();
  if (queryToken) return queryToken;
  if (request.method !== 'POST') return '';

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  try {
    if (contentType.includes('application/json')) {
      const json = (await request.json()) as { token?: unknown } | null;
      return typeof json?.token === 'string' ? json.token.trim() : '';
    }
    const raw = await request.text();
    const params = new URLSearchParams(raw);
    return (params.get('token') || '').trim();
  } catch {
    return '';
  }
}

async function disableDigestForEmail(email: string): Promise<{ persisted: boolean; updatedCount: number }> {
  if (!hasDatabaseUrl()) {
    return { persisted: false, updatedCount: 0 };
  }
  await ensureSchema();
  const pool = getPool();
  const res = await pool.query(
    `UPDATE profiles p
     SET weekly_digest_opt_in = FALSE,
         updated_at = NOW()
     FROM users u
     WHERE p.user_id = u.id
       AND LOWER(TRIM(u.email)) = $1`,
    [email]
  );
  return { persisted: true, updatedCount: res.rowCount ?? 0 };
}

async function handleUnsubscribe(request: Request, isPost: boolean) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`digest_unsubscribe:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const lang = resolveLang(url, request);
  const token = await extractToken(request, url);
  const email = verifyDigestUnsubscribeToken(token);

  if (!email) {
    if (isPost || prefersJson(request)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_token' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    return new NextResponse(renderConfirmationHtml({ ok: false, lang }), {
      status: 400,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
      },
    });
  }

  try {
    const result = await disableDigestForEmail(email);
    if (isPost || prefersJson(request)) {
      return NextResponse.json(
        {
          ok: true,
          unsubscribed: true,
          persisted: result.persisted,
          updatedCount: result.updatedCount,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
    return new NextResponse(renderConfirmationHtml({ ok: true, lang, email }), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
      },
    });
  } catch (err) {
    console.error('[API /api/digest/unsubscribe] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'unsubscribe_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: Request) {
  return handleUnsubscribe(request, false);
}

export async function POST(request: Request) {
  return handleUnsubscribe(request, true);
}
