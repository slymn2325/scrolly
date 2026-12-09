import { NextResponse } from 'next/server';
import type { Language } from '@/i18n/translations';
import { getSessionUserFromRequest } from '@/lib/auth';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { deriveLiveNotifications } from '@/lib/notifications';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { readSignedDeviceIdFromRequest } from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function resolveLang(url: URL): Language {
  return (url.searchParams.get('lang') || '').trim().toLowerCase() === 'tr' ? 'tr' : 'en';
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`notifications_get:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited', items: [] },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const lang = resolveLang(url);

  if (!hasDatabaseUrl()) {
    return NextResponse.json(
      { ok: true, source: 'client_fallback', items: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const boundDeviceId = readSignedDeviceIdFromRequest(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);

  const deviceIds = Array.from(
    new Set(
      [boundDeviceId, ...(sessionUser?.linkedDeviceIds ?? [])].filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      )
    )
  );

  if (deviceIds.length === 0 && !sessionUser) {
    return NextResponse.json(
      { ok: true, source: 'guest', items: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const profileRes = sessionUser
      ? await pool.query<{
          streak: number | null;
          last_active_date: string | Date | null;
          last_visit_date: string | null;
          last_daily_quiz_date: string | null;
          xp: number | null;
          seen_ids: unknown;
          badges: unknown;
          updated_at: string | Date | null;
        }>(
          `SELECT streak, last_active_date, last_visit_date, last_daily_quiz_date,
                  xp, seen_ids, badges, updated_at
           FROM profiles
           WHERE user_id = $1
              OR (array_length($2::text[], 1) IS NOT NULL AND device_id = ANY($2::text[]))
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`,
          [sessionUser.id, deviceIds]
        )
      : await pool.query<{
          streak: number | null;
          last_active_date: string | Date | null;
          last_visit_date: string | null;
          last_daily_quiz_date: string | null;
          xp: number | null;
          seen_ids: unknown;
          badges: unknown;
          updated_at: string | Date | null;
        }>(
          `SELECT streak, last_active_date, last_visit_date, last_daily_quiz_date,
                  xp, seen_ids, badges, updated_at
           FROM profiles
           WHERE device_id = ANY($1::text[])
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`,
          [deviceIds]
        );

    const profileRow = profileRes.rows[0] ?? null;

    let dueVocabCount = 0;
    let latestDueVocabAt: string | null = null;
    if (deviceIds.length > 0) {
      const srsRes = await pool.query<{
        due_count: string | number | null;
        latest_due_at: string | Date | null;
      }>(
        `SELECT COUNT(*)::int AS due_count,
                MAX(next_review_at) AS latest_due_at
         FROM user_srs_queue
         WHERE device_id = ANY($1::text[])
           AND item_type = 'vocab'
           AND next_review_at <= NOW()`,
        [deviceIds]
      );
      const srsRow = srsRes.rows[0];
      dueVocabCount = Math.max(0, Number(srsRow?.due_count ?? 0) || 0);
      if (srsRow?.latest_due_at) {
        latestDueVocabAt =
          srsRow.latest_due_at instanceof Date
            ? srsRow.latest_due_at.toISOString()
            : String(srsRow.latest_due_at);
      }
    }

    const lastActiveDate =
      profileRow?.last_active_date instanceof Date
        ? profileRow.last_active_date.toISOString().slice(0, 10)
        : typeof profileRow?.last_active_date === 'string'
          ? profileRow.last_active_date.slice(0, 10)
          : null;

    const profileUpdatedAt =
      profileRow?.updated_at instanceof Date
        ? profileRow.updated_at.toISOString()
        : typeof profileRow?.updated_at === 'string'
          ? profileRow.updated_at
          : null;

    const badges = Array.isArray(profileRow?.badges)
      ? profileRow.badges.filter((b): b is string => typeof b === 'string')
      : (sessionUser?.badges ?? []);

    const seenCount = Array.isArray(profileRow?.seen_ids)
      ? profileRow.seen_ids.length
      : (sessionUser?.seenIds.length ?? 0);

    const items = deriveLiveNotifications({
      lang,
      streak: Math.max(0, Number(profileRow?.streak ?? sessionUser?.streak ?? 0) || 0),
      lastActiveDate,
      lastVisitDate: profileRow?.last_visit_date ?? sessionUser?.lastVisitDate ?? null,
      lastDailyQuizDate: profileRow?.last_daily_quiz_date ?? sessionUser?.lastDailyQuizDate ?? null,
      xp: Math.max(0, Number(profileRow?.xp ?? sessionUser?.xp ?? 0) || 0),
      seenCount,
      badges,
      dueVocabCount,
      latestDueVocabAt,
      profileUpdatedAt,
    });

    return NextResponse.json(
      { ok: true, source: 'postgres', items },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.warn('[API /api/notifications GET] Degraded cleanly:', err);
    return NextResponse.json(
      { ok: true, source: 'client_fallback', items: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}
