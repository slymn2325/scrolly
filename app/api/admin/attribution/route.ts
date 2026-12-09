import { NextResponse } from 'next/server';
import { getMemoryUsersById } from '@/lib/auth';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { getMemoryGrowthEvents, getMemoryProfileMap } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { verifyAdminBearerSecret } from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

interface AttributionBucket {
  date: string;
  source: string;
  medium: string;
  campaign: string;
  newDevices: number;
  activeDevices: number;
  challengeCompletions: number;
  signups: number;
}

interface ChannelSummary {
  source: string;
  medium: string;
  campaign: string;
  newDevices: number;
  activeDevices: number;
  challengeCompletions: number;
  signups: number;
}

function normChannel(value: string | null | undefined, fallback: string): string {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return clean || fallback;
}

function parseDaysParam(request: Request): number {
  try {
    const url = new URL(request.url);
    const raw = Number(url.searchParams.get('days'));
    if (Number.isFinite(raw) && raw >= 1) {
      return Math.min(90, Math.floor(raw));
    }
  } catch {
    // Use default window
  }
  return 30;
}

function buildChannelSummaries(daily: AttributionBucket[]): {
  totals: {
    newDevices: number;
    activeDevices: number;
    challengeCompletions: number;
    signups: number;
  };
  channels: ChannelSummary[];
} {
  const channelMap = new Map<string, ChannelSummary>();
  const totals = {
    newDevices: 0,
    activeDevices: 0,
    challengeCompletions: 0,
    signups: 0,
  };

  for (const row of daily) {
    totals.newDevices += row.newDevices;
    totals.activeDevices += row.activeDevices;
    totals.challengeCompletions += row.challengeCompletions;
    totals.signups += row.signups;

    const key = `${row.source}|${row.medium}|${row.campaign}`;
    const existing = channelMap.get(key) ?? {
      source: row.source,
      medium: row.medium,
      campaign: row.campaign,
      newDevices: 0,
      activeDevices: 0,
      challengeCompletions: 0,
      signups: 0,
    };
    existing.newDevices += row.newDevices;
    existing.activeDevices += row.activeDevices;
    existing.challengeCompletions += row.challengeCompletions;
    existing.signups += row.signups;
    channelMap.set(key, existing);
  }

  const channels = Array.from(channelMap.values()).sort(
    (a, b) =>
      b.newDevices - a.newDevices ||
      b.signups - a.signups ||
      b.challengeCompletions - a.challengeCompletions
  );

  return { totals, channels };
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`admin_attribution:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const hasAuthHeader = Boolean(request.headers.get('authorization')?.trim());
  if (!verifyAdminBearerSecret(request)) {
    return NextResponse.json(
      { ok: false, error: hasAuthHeader ? 'forbidden' : 'unauthorized' },
      { status: hasAuthHeader ? 403 : 401, headers: NO_STORE_HEADERS }
    );
  }

  const days = parseDaysParam(request);
  const cutoffMs = Date.now() - days * 86_400_000;

  if (!hasDatabaseUrl()) {
    const bucketMap = new Map<string, AttributionBucket>();
    const ensureBucket = (
      date: string,
      source: string,
      medium: string,
      campaign: string
    ): AttributionBucket => {
      const key = `${date}|${source}|${medium}|${campaign}`;
      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = {
          date,
          source,
          medium,
          campaign,
          newDevices: 0,
          activeDevices: 0,
          challengeCompletions: 0,
          signups: 0,
        };
        bucketMap.set(key, bucket);
      }
      return bucket;
    };

    for (const profile of getMemoryProfileMap().values()) {
      const createdIso = profile.createdAt || profile.updatedAt;
      const createdMs = Date.parse(createdIso);
      if (Number.isFinite(createdMs) && createdMs >= cutoffMs) {
        const date = createdIso.slice(0, 10);
        const bucket = ensureBucket(
          date,
          normChannel(profile.acquisitionSource, 'direct'),
          normChannel(profile.acquisitionMedium, 'none'),
          normChannel(profile.acquisitionCampaign, '')
        );
        bucket.newDevices += 1;
        if (profile.xp > 0 || profile.streak > 0 || profile.seenIds.length > 0) {
          bucket.activeDevices += 1;
        }
      }
    }

    for (const ev of getMemoryGrowthEvents()) {
      const createdMs = Date.parse(ev.createdAt);
      if (!Number.isFinite(createdMs) || createdMs < cutoffMs) continue;
      const isChallengeCompletion =
        ev.eventSlug.startsWith('challenge-') &&
        (ev.eventType === 'challenge_complete' || ev.eventType === 'quiz_answer');
      if (!isChallengeCompletion) continue;
      const bucket = ensureBucket(
        ev.createdAt.slice(0, 10),
        normChannel(ev.acquisitionSource, 'direct'),
        normChannel(ev.acquisitionMedium, 'none'),
        normChannel(ev.acquisitionCampaign, '')
      );
      bucket.challengeCompletions += 1;
    }

    for (const user of getMemoryUsersById().values()) {
      const createdMs = Date.parse(user.createdAt);
      if (!Number.isFinite(createdMs) || createdMs < cutoffMs) continue;
      const bucket = ensureBucket(
        user.createdAt.slice(0, 10),
        normChannel(user.acquisitionSource, 'direct'),
        normChannel(user.acquisitionMedium, 'none'),
        normChannel(user.acquisitionCampaign, '')
      );
      bucket.signups += 1;
    }

    const daily = Array.from(bucketMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || b.newDevices - a.newDevices
    );
    const { totals, channels } = buildChannelSummaries(daily);

    return NextResponse.json(
      {
        ok: true,
        source: 'memory',
        days,
        generatedAt: new Date().toISOString(),
        totals,
        channels,
        daily,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const [deviceRows, challengeRows, signupRows] = await Promise.all([
      pool.query<{
        day: string;
        source: string;
        medium: string;
        campaign: string;
        new_devices: string;
        active_devices: string;
      }>(
        `SELECT
           TO_CHAR(COALESCE(created_at, updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
           COALESCE(NULLIF(LOWER(TRIM(acquisition_source)), ''), 'direct') AS source,
           COALESCE(NULLIF(LOWER(TRIM(acquisition_medium)), ''), 'none') AS medium,
           COALESCE(LOWER(TRIM(acquisition_campaign)), '') AS campaign,
           COUNT(*)::text AS new_devices,
           COUNT(*) FILTER (
             WHERE COALESCE(xp, 0) > 0
                OR COALESCE(streak, 0) > 0
                OR last_active_date IS NOT NULL
           )::text AS active_devices
         FROM profiles
         WHERE COALESCE(created_at, updated_at) >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY 1, 2, 3, 4`,
        [days]
      ),
      pool.query<{
        day: string;
        source: string;
        medium: string;
        campaign: string;
        completions: string;
      }>(
        `SELECT
           TO_CHAR(g.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
           COALESCE(
             NULLIF(LOWER(TRIM(COALESCE(g.acquisition_source, p.acquisition_source))), ''),
             'direct'
           ) AS source,
           COALESCE(
             NULLIF(LOWER(TRIM(COALESCE(g.acquisition_medium, p.acquisition_medium))), ''),
             'none'
           ) AS medium,
           COALESCE(
             LOWER(TRIM(COALESCE(g.acquisition_campaign, p.acquisition_campaign))),
             ''
           ) AS campaign,
           COUNT(*)::text AS completions
         FROM growth_events g
         LEFT JOIN profiles p ON p.device_id = g.device_id
         WHERE g.created_at >= NOW() - ($1::int * INTERVAL '1 day')
           AND g.event_slug LIKE 'challenge-%'
           AND g.event_type IN ('challenge_complete', 'quiz_answer')
         GROUP BY 1, 2, 3, 4`,
        [days]
      ),
      pool.query<{
        day: string;
        source: string;
        medium: string;
        campaign: string;
        signups: string;
      }>(
        `SELECT
           TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
           COALESCE(NULLIF(LOWER(TRIM(acquisition_source)), ''), 'direct') AS source,
           COALESCE(NULLIF(LOWER(TRIM(acquisition_medium)), ''), 'none') AS medium,
           COALESCE(LOWER(TRIM(acquisition_campaign)), '') AS campaign,
           COUNT(*)::text AS signups
         FROM users
         WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY 1, 2, 3, 4`,
        [days]
      ),
    ]);

    const bucketMap = new Map<string, AttributionBucket>();
    const ensureBucket = (
      date: string,
      source: string,
      medium: string,
      campaign: string
    ): AttributionBucket => {
      const key = `${date}|${source}|${medium}|${campaign}`;
      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = {
          date,
          source,
          medium,
          campaign,
          newDevices: 0,
          activeDevices: 0,
          challengeCompletions: 0,
          signups: 0,
        };
        bucketMap.set(key, bucket);
      }
      return bucket;
    };

    for (const row of deviceRows.rows) {
      const b = ensureBucket(row.day, row.source, row.medium, row.campaign);
      b.newDevices += Number(row.new_devices) || 0;
      b.activeDevices += Number(row.active_devices) || 0;
    }

    for (const row of challengeRows.rows) {
      const b = ensureBucket(row.day, row.source, row.medium, row.campaign);
      b.challengeCompletions += Number(row.completions) || 0;
    }

    for (const row of signupRows.rows) {
      const b = ensureBucket(row.day, row.source, row.medium, row.campaign);
      b.signups += Number(row.signups) || 0;
    }

    const daily = Array.from(bucketMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || b.newDevices - a.newDevices
    );
    const { totals, channels } = buildChannelSummaries(daily);

    return NextResponse.json(
      {
        ok: true,
        source: 'postgres',
        days,
        generatedAt: new Date().toISOString(),
        totals,
        channels,
        daily,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/admin/attribution] Query failed:', err);
    return NextResponse.json(
      { ok: false, error: 'attribution_query_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
