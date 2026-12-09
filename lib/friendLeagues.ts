import { randomInt } from 'node:crypto';
import type { Language } from '@/i18n/translations';
import { getSocialRepository } from '@/lib/repositories/factory';
import {
  getProfileByDeviceId,
  isValidDeviceId,
  upsertProfileState,
} from '@/lib/dbActions';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { computeOpaquePublicLeaderboardId } from '@/lib/requestSecurity';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

export const MAX_ACTIVE_FRIEND_LEAGUES = 10;

export interface FriendLeagueRecord {
  code: string;
  name: string;
  creatorDeviceId: string;
  creatorUserId?: string | null;
  isCreator?: boolean;
  createdAt: string;
}

export interface PublicFriendLeague {
  code: string;
  name: string;
  isCreator: boolean;
  createdAt: string;
}

export function toPublicFriendLeague(
  league: Pick<FriendLeagueRecord, 'code' | 'name' | 'createdAt'> & { isCreator?: boolean },
  isCreatorOverride?: boolean
): PublicFriendLeague {
  return {
    code: league.code,
    name: league.name,
    isCreator: Boolean(isCreatorOverride ?? league.isCreator),
    createdAt: league.createdAt,
  };
}

export interface FriendLeagueMemberEntry {
  id: string;
  rank: number;
  name: string;
  avatar: string;
  weeklyXp: number;
  xp: number;
  streak: number;
  isUser: boolean;
  joinedAt: string;
}

export interface FriendLeagueSummary {
  code: string;
  name: string;
  memberCount: number;
  myRank?: number;
  myWeeklyXp?: number;
  isCreator?: boolean;
  joinedAt: string;
}

export class FriendLeagueLimitError extends Error {
  readonly code = 'max_leagues_reached';
  constructor() {
    super(`Maximum of ${MAX_ACTIVE_FRIEND_LEAGUES} active friend leagues reached.`);
    this.name = 'FriendLeagueLimitError';
  }
}

const LEAGUE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LEAGUE_CODE_REGEX = /^[A-Z0-9]{6,8}$/;
const MEMBER_AVATARS = ['🦁', '🚀', '🧬', '🦊', '🐙', '🧠', '🪐', '🦖', '🦉', '⚡'];

interface MemoryLeagueMember {
  leagueCode: string;
  deviceId: string;
  userId: string | null;
  joinedAt: string;
}

function getMemoryLeaguesMap(): Map<string, FriendLeagueRecord> {
  return getSocialRepository().getFriendLeagueMemoryMaps().leagues as Map<string, FriendLeagueRecord>;
}

function getMemoryLeagueMembersMap(): Map<string, MemoryLeagueMember[]> {
  return getSocialRepository().getFriendLeagueMemoryMaps().members as Map<string, MemoryLeagueMember[]>;
}

export function normalizeLeagueCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export function isValidLeagueCode(raw: unknown): boolean {
  return LEAGUE_CODE_REGEX.test(normalizeLeagueCode(raw));
}

function generateLeagueCode(length = 6): string {
  const safeLen = Math.max(6, Math.min(8, length));
  let code = '';
  for (let i = 0; i < safeLen; i += 1) {
    code += LEAGUE_CODE_ALPHABET[randomInt(0, LEAGUE_CODE_ALPHABET.length)];
  }
  return code;
}

export function friendLeagueInviteUrl(code: string, origin?: string): string {
  const safe = normalizeLeagueCode(code);
  const base =
    origin && /^https?:\/\//.test(origin)
      ? origin.replace(/\/$/, '')
      : PUBLIC_SITE_ORIGIN;
  return `${base}/?tab=leaderboard&league=${safe}`;
}

function pickAvatarForMember(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MEMBER_AVATARS[hash % MEMBER_AVATARS.length] ?? '🧭';
}

function sanitizeLeagueName(raw: unknown, lang: Language = 'tr'): string {
  const cleaned = sanitizeDisplayText(typeof raw === 'string' ? raw : '', 40);
  if (cleaned.length >= 2) return cleaned;
  return lang === 'en' ? 'Study Squad' : 'Arkadaş Ligi';
}

export function isLeagueCreator(params: {
  creatorDeviceId?: string | null;
  creatorUserId?: string | null;
  viewerDeviceId?: string | null;
  viewerUserId?: string | null;
  viewerLinkedDeviceIds?: string[];
}): boolean {
  const creatorDevice = (params.creatorDeviceId || '').trim();
  const creatorUser = (params.creatorUserId || '').trim();
  const viewerDevice = (params.viewerDeviceId || '').trim();
  const viewerUser = (params.viewerUserId || '').trim();

  if (viewerDevice && creatorDevice && viewerDevice === creatorDevice) {
    return true;
  }
  if (viewerUser && creatorUser && viewerUser === creatorUser) {
    return true;
  }
  if (
    creatorDevice &&
    Array.isArray(params.viewerLinkedDeviceIds) &&
    params.viewerLinkedDeviceIds.includes(creatorDevice)
  ) {
    return true;
  }
  return false;
}

async function ensureMemberProfileExists(params: {
  deviceId: string;
  userId?: string | null;
  username?: string;
}): Promise<void> {
  const existing = await getProfileByDeviceId(params.deviceId).catch(() => ({
    persisted: false,
    profile: null,
  }));
  if (existing.profile) return;
  const fallbackName = sanitizeDisplayText(params.username || '', 28) || 'Merak Kâşifi';
  await upsertProfileState({
    deviceId: params.deviceId,
    userId: params.userId ?? undefined,
    username: fallbackName,
  }).catch(() => {});
}

export async function createFriendLeague(input: {
  name: string;
  deviceId: string;
  userId?: string | null;
  linkedDeviceIds?: string[];
  username?: string;
  lang?: Language;
}): Promise<PublicFriendLeague> {
  const cleanDevice = input.deviceId.trim().slice(0, 128);
  const cleanUser = input.userId?.trim() || null;
  const leagueName = sanitizeLeagueName(input.name, input.lang);
  const createdAt = new Date().toISOString();

  const currentLeagues = await listUserFriendLeagues({
    deviceId: cleanDevice,
    userId: cleanUser,
    linkedDeviceIds: input.linkedDeviceIds,
  });
  if (currentLeagues.length >= MAX_ACTIVE_FRIEND_LEAGUES) {
    throw new FriendLeagueLimitError();
  }

  await ensureMemberProfileExists({
    deviceId: cleanDevice,
    userId: cleanUser,
    username: input.username,
  });

  if (!getSocialRepository().isPersistent()) {
    const leagues = getMemoryLeaguesMap();
    const membersMap = getMemoryLeagueMembersMap();
    let code = generateLeagueCode(6);
    for (let i = 0; i < 6 && leagues.has(code); i += 1) {
      code = generateLeagueCode(6);
    }
    const league: FriendLeagueRecord = {
      code,
      name: leagueName,
      creatorDeviceId: cleanDevice,
      creatorUserId: cleanUser,
      isCreator: true,
      createdAt,
    };
    leagues.set(code, league);
    membersMap.set(code, [
      {
        leagueCode: code,
        deviceId: cleanDevice,
        userId: cleanUser,
        joinedAt: createdAt,
      },
    ]);
    return toPublicFriendLeague(league, true);
  }
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateLeagueCode(6);
    const insRes = await pool.query<{
      code: string;
      name: string;
      creator_device_id: string;
      creator_user_id: string | null;
      created_at: Date | string;
    }>(
      `INSERT INTO friend_leagues (code, name, creator_device_id, creator_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO NOTHING
       RETURNING code, name, creator_device_id, creator_user_id, created_at`,
      [code, leagueName, cleanDevice, cleanUser]
    );
    const row = insRes.rows[0];
    if (!row) continue;

    await pool.query(
      `INSERT INTO friend_league_members (league_code, device_id, user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (league_code, device_id) DO UPDATE SET
         user_id = COALESCE(friend_league_members.user_id, EXCLUDED.user_id)`,
      [row.code, cleanDevice, cleanUser]
    );

    return toPublicFriendLeague(
      {
        code: row.code,
        name: row.name,
        createdAt:
          row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      },
      true
    );
  }

  throw new Error('Failed to create friend league.');
}

export async function joinFriendLeague(input: {
  code: string;
  deviceId: string;
  userId?: string | null;
  linkedDeviceIds?: string[];
  username?: string;
}): Promise<PublicFriendLeague | null> {
  const code = normalizeLeagueCode(input.code);
  if (!isValidLeagueCode(code) || !isValidDeviceId(input.deviceId)) return null;
  const cleanDevice = input.deviceId.trim().slice(0, 128);
  const cleanUser = input.userId?.trim() || null;

  const currentLeagues = await listUserFriendLeagues({
    deviceId: cleanDevice,
    userId: cleanUser,
    linkedDeviceIds: input.linkedDeviceIds,
  });
  const alreadyMember = currentLeagues.some((item) => item.code === code);
  if (!alreadyMember && currentLeagues.length >= MAX_ACTIVE_FRIEND_LEAGUES) {
    throw new FriendLeagueLimitError();
  }

  if (!getSocialRepository().isPersistent()) {
    const league = getMemoryLeaguesMap().get(code);
    if (!league) return null;
    await ensureMemberProfileExists({
      deviceId: cleanDevice,
      userId: cleanUser,
      username: input.username,
    });
    const membersMap = getMemoryLeagueMembersMap();
    const list = membersMap.get(code) ?? [];
    const idx = list.findIndex((m) => m.deviceId === cleanDevice);
    if (idx >= 0) {
      if (!list[idx].userId && cleanUser) {
        list[idx] = { ...list[idx], userId: cleanUser };
      }
    } else {
      list.push({
        leagueCode: code,
        deviceId: cleanDevice,
        userId: cleanUser,
        joinedAt: new Date().toISOString(),
      });
    }
    membersMap.set(code, list);
    return toPublicFriendLeague(
      league,
      isLeagueCreator({
        creatorDeviceId: league.creatorDeviceId,
        creatorUserId: league.creatorUserId,
        viewerDeviceId: cleanDevice,
        viewerUserId: cleanUser,
        viewerLinkedDeviceIds: input.linkedDeviceIds,
      })
    );
  }
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };
  const leagueRes = await pool.query<{
    code: string;
    name: string;
    creator_device_id: string;
    creator_user_id: string | null;
    created_at: Date | string;
  }>(
    `SELECT code, name, creator_device_id, creator_user_id, created_at
     FROM friend_leagues
     WHERE code = $1
     LIMIT 1`,
    [code]
  );
  const leagueRow = leagueRes.rows[0];
  if (!leagueRow) return null;

  await ensureMemberProfileExists({
    deviceId: cleanDevice,
    userId: cleanUser,
    username: input.username,
  });

  await pool.query(
    `INSERT INTO friend_league_members (league_code, device_id, user_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (league_code, device_id) DO UPDATE SET
       user_id = COALESCE(friend_league_members.user_id, EXCLUDED.user_id)`,
    [code, cleanDevice, cleanUser]
  );

  return toPublicFriendLeague(
    {
      code: leagueRow.code,
      name: leagueRow.name,
      createdAt:
        leagueRow.created_at instanceof Date
          ? leagueRow.created_at.toISOString()
          : String(leagueRow.created_at),
    },
    isLeagueCreator({
      creatorDeviceId: leagueRow.creator_device_id,
      creatorUserId: leagueRow.creator_user_id,
      viewerDeviceId: cleanDevice,
      viewerUserId: cleanUser,
      viewerLinkedDeviceIds: input.linkedDeviceIds,
    })
  );
}

export async function leaveFriendLeague(input: {
  code: string;
  deviceId: string;
  userId?: string | null;
  linkedDeviceIds?: string[];
}): Promise<
  | { ok: true; code: string; left: boolean; deletedEmptyLeague: boolean }
  | { ok: false; error: 'invalid_code' | 'invalid_device_id' }
> {
  const code = normalizeLeagueCode(input.code);
  if (!isValidLeagueCode(code)) {
    return { ok: false, error: 'invalid_code' };
  }
  if (!isValidDeviceId(input.deviceId)) {
    return { ok: false, error: 'invalid_device_id' };
  }

  const cleanDevice = input.deviceId.trim().slice(0, 128);
  const cleanUser = input.userId?.trim() || null;
  const deviceSet = new Set<string>([cleanDevice, ...(input.linkedDeviceIds ?? [])]);

  if (!getSocialRepository().isPersistent()) {
    const leagues = getMemoryLeaguesMap();
    const membersMap = getMemoryLeagueMembersMap();
    const list = membersMap.get(code) ?? [];
    const remaining = list.filter(
      (m) => !deviceSet.has(m.deviceId) && !(cleanUser && m.userId === cleanUser)
    );
    const left = remaining.length !== list.length;
    let deletedEmptyLeague = false;
    if (remaining.length === 0) {
      membersMap.delete(code);
      if (leagues.has(code)) {
        leagues.delete(code);
        deletedEmptyLeague = true;
      }
    } else {
      membersMap.set(code, remaining);
    }
    return { ok: true, code, left, deletedEmptyLeague };
  }
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };
  const deviceList = Array.from(deviceSet);

  const delRes = await pool.query(
    `DELETE FROM friend_league_members
     WHERE league_code = $1
       AND (
         device_id = ANY($2::text[])
         OR ($3::text IS NOT NULL AND user_id = $3)
       )`,
    [code, deviceList, cleanUser]
  );
  const left = (delRes.rowCount ?? 0) > 0;

  const countRes = await pool.query<{ remaining: number }>(
    `SELECT COUNT(*)::INT AS remaining
     FROM friend_league_members
     WHERE league_code = $1`,
    [code]
  );
  const remaining = Number(countRes.rows[0]?.remaining ?? 0);
  let deletedEmptyLeague = false;

  if (remaining === 0) {
    const delLeague = await pool.query(
      `DELETE FROM friend_leagues
       WHERE code = $1
         AND NOT EXISTS (
           SELECT 1 FROM friend_league_members WHERE league_code = $1
         )`,
      [code]
    );
    deletedEmptyLeague = (delLeague.rowCount ?? 0) > 0;
  }

  return { ok: true, code, left, deletedEmptyLeague };
}

export async function deleteFriendLeagueByCreator(input: {
  code: string;
  deviceId: string;
  userId?: string | null;
  linkedDeviceIds?: string[];
}): Promise<
  | { ok: true; code: string; deleted: true }
  | {
      ok: false;
      error: 'invalid_code' | 'invalid_device_id' | 'not_found' | 'forbidden_not_creator';
    }
> {
  const code = normalizeLeagueCode(input.code);
  if (!isValidLeagueCode(code)) {
    return { ok: false, error: 'invalid_code' };
  }
  if (!isValidDeviceId(input.deviceId)) {
    return { ok: false, error: 'invalid_device_id' };
  }

  const cleanDevice = input.deviceId.trim().slice(0, 128);
  const cleanUser = input.userId?.trim() || null;

  if (!getSocialRepository().isPersistent()) {
    const leagues = getMemoryLeaguesMap();
    const membersMap = getMemoryLeagueMembersMap();
    const league = leagues.get(code);
    if (!league) {
      return { ok: false, error: 'not_found' };
    }
    const allowed = isLeagueCreator({
      creatorDeviceId: league.creatorDeviceId,
      creatorUserId: league.creatorUserId,
      viewerDeviceId: cleanDevice,
      viewerUserId: cleanUser,
      viewerLinkedDeviceIds: input.linkedDeviceIds,
    });
    if (!allowed) {
      return { ok: false, error: 'forbidden_not_creator' };
    }
    membersMap.delete(code);
    leagues.delete(code);
    return { ok: true, code, deleted: true };
  }
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };
  const leagueRes = await pool.query<{
    code: string;
    creator_device_id: string;
    creator_user_id: string | null;
  }>(
    `SELECT code, creator_device_id, creator_user_id
     FROM friend_leagues
     WHERE code = $1
     LIMIT 1`,
    [code]
  );
  const leagueRow = leagueRes.rows[0];
  if (!leagueRow) {
    return { ok: false, error: 'not_found' };
  }

  const allowed = isLeagueCreator({
    creatorDeviceId: leagueRow.creator_device_id,
    creatorUserId: leagueRow.creator_user_id,
    viewerDeviceId: cleanDevice,
    viewerUserId: cleanUser,
    viewerLinkedDeviceIds: input.linkedDeviceIds,
  });
  if (!allowed) {
    return { ok: false, error: 'forbidden_not_creator' };
  }

  await pool.query(`DELETE FROM friend_league_members WHERE league_code = $1`, [code]);
  await pool.query(`DELETE FROM friend_leagues WHERE code = $1`, [code]);

  return { ok: true, code, deleted: true };
}

export async function getFriendLeagueBoard(input: {
  code: string;
  viewerDeviceId?: string | null;
  viewerUserId?: string | null;
  viewerLinkedDeviceIds?: string[];
}): Promise<{
  league: PublicFriendLeague;
  entries: FriendLeagueMemberEntry[];
} | null> {
  const code = normalizeLeagueCode(input.code);
  if (!isValidLeagueCode(code)) return null;

  const cleanViewerDevice = isValidDeviceId(input.viewerDeviceId)
    ? input.viewerDeviceId!.trim().slice(0, 128)
    : '';
  const linkedSet = new Set(input.viewerLinkedDeviceIds ?? []);

  interface RawMemberRow {
    deviceId: string;
    userId: string | null;
    name: string;
    weeklyXp: number;
    xp: number;
    streak: number;
    joinedAt: string;
  }

  let league: PublicFriendLeague;
  let rawMembers: RawMemberRow[];

  if (!getSocialRepository().isPersistent()) {
    const foundLeague = getMemoryLeaguesMap().get(code) ?? null;
    if (!foundLeague) return null;
    league = toPublicFriendLeague(
      foundLeague,
      isLeagueCreator({
        creatorDeviceId: foundLeague.creatorDeviceId,
        creatorUserId: foundLeague.creatorUserId,
        viewerDeviceId: cleanViewerDevice,
        viewerUserId: input.viewerUserId,
        viewerLinkedDeviceIds: input.viewerLinkedDeviceIds,
      })
    );
    const members = getMemoryLeagueMembersMap().get(code) ?? [];
    rawMembers = await Promise.all(
      members.map(async (m) => {
        const { profile: prof } = await getProfileByDeviceId(m.deviceId).catch(() => ({
          profile: null,
        }));
        const userId = prof?.userId || m.userId || null;
        const weeklyXp = prof ? (prof.weeklyXp > 0 ? prof.weeklyXp : prof.xp) : 0;
        return {
          deviceId: m.deviceId,
          userId,
          name: sanitizeDisplayText(prof?.username || 'Merak Kâşifi', 28) || 'Merak Kâşifi',
          weeklyXp,
          xp: prof?.xp ?? 0,
          streak: prof?.streak ?? 0,
          joinedAt: m.joinedAt,
        };
      })
    );
  } else {
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };
    const leagueRes = await pool.query<{
      code: string;
      name: string;
      creator_device_id: string;
      creator_user_id: string | null;
      created_at: Date | string;
    }>(
      `SELECT code, name, creator_device_id, creator_user_id, created_at
       FROM friend_leagues
       WHERE code = $1
       LIMIT 1`,
      [code]
    );
    const leagueRow = leagueRes.rows[0];
    if (!leagueRow) return null;

    league = toPublicFriendLeague(
      {
        code: leagueRow.code,
        name: leagueRow.name,
        createdAt:
          leagueRow.created_at instanceof Date
            ? leagueRow.created_at.toISOString()
            : String(leagueRow.created_at),
      },
      isLeagueCreator({
        creatorDeviceId: leagueRow.creator_device_id,
        creatorUserId: leagueRow.creator_user_id,
        viewerDeviceId: cleanViewerDevice,
        viewerUserId: input.viewerUserId,
        viewerLinkedDeviceIds: input.viewerLinkedDeviceIds,
      })
    );

    const membersRes = await pool.query<{
      device_id: string;
      resolved_user_id: string | null;
      username: string | null;
      xp: number;
      weekly_xp: number;
      streak: number;
      joined_at: Date | string;
    }>(
      `SELECT
         m.device_id,
         COALESCE(m.user_id, ud.user_id) AS resolved_user_id,
         COALESCE(NULLIF(TRIM(up.display_name), ''), 'Merak Kâşifi') AS username,
         COALESCE(up.xp, 0)::INT AS xp,
         CASE WHEN COALESCE(up.weekly_xp, 0) > 0 THEN COALESCE(up.weekly_xp, 0) ELSE COALESCE(up.xp, 0) END::INT AS weekly_xp,
         COALESCE(up.streak, 0)::INT AS streak,
         m.joined_at
       FROM friend_league_members m
       LEFT JOIN user_devices ud ON ud.device_id = m.device_id
       LEFT JOIN user_progress up ON (
         (COALESCE(m.user_id, ud.user_id) IS NOT NULL AND up.user_id = COALESCE(m.user_id, ud.user_id))
         OR (COALESCE(m.user_id, ud.user_id) IS NULL AND up.device_id = m.device_id AND up.user_id IS NULL)
       )
       WHERE m.league_code = $1`,
      [code]
    );

    rawMembers = membersRes.rows.map((r) => ({
      deviceId: r.device_id,
      userId: r.resolved_user_id || null,
      name: sanitizeDisplayText(r.username || 'Merak Kâşifi', 28) || 'Merak Kâşifi',
      weeklyXp: Math.max(0, Number(r.weekly_xp) || 0),
      xp: Math.max(0, Number(r.xp) || 0),
      streak: Math.max(0, Number(r.streak) || 0),
      joinedAt: r.joined_at instanceof Date ? r.joined_at.toISOString() : String(r.joined_at),
    }));
  }

  // Deduplicate authenticated users across multiple devices within the same league
  const byIdentity = new Map<string, RawMemberRow>();
  for (const row of rawMembers) {
    const key = row.userId ? `u:${row.userId}` : `d:${row.deviceId}`;
    const prev = byIdentity.get(key);
    if (!prev) {
      byIdentity.set(key, row);
      continue;
    }
    const rowWins =
      row.weeklyXp > prev.weeklyXp ||
      (row.weeklyXp === prev.weeklyXp &&
        (row.xp > prev.xp || (cleanViewerDevice && row.deviceId === cleanViewerDevice)));
    if (rowWins) {
      byIdentity.set(key, row);
    }
  }

  const sorted = Array.from(byIdentity.values()).sort(
    (a, b) =>
      b.weeklyXp - a.weeklyXp ||
      b.xp - a.xp ||
      b.streak - a.streak ||
      a.joinedAt.localeCompare(b.joinedAt)
  );

  const entries: FriendLeagueMemberEntry[] = sorted.map((row, idx) => {
    const isUser = Boolean(
      (cleanViewerDevice && row.deviceId === cleanViewerDevice) ||
        (input.viewerUserId && row.userId === input.viewerUserId) ||
        linkedSet.has(row.deviceId)
    );
    const opaqueId = isUser ? row.deviceId : computeOpaquePublicLeaderboardId(row.deviceId);
    return {
      id: opaqueId,
      rank: idx + 1,
      name: row.name,
      avatar: pickAvatarForMember(opaqueId),
      weeklyXp: row.weeklyXp,
      xp: row.xp,
      streak: row.streak,
      isUser,
      joinedAt: row.joinedAt,
    };
  });

  return { league, entries };
}

export async function listUserFriendLeagues(input: {
  deviceId?: string | null;
  userId?: string | null;
  linkedDeviceIds?: string[];
}): Promise<FriendLeagueSummary[]> {
  const cleanDevice = isValidDeviceId(input.deviceId)
    ? input.deviceId!.trim().slice(0, 128)
    : '';
  const userId = input.userId || null;
  const linkedDevices = Array.isArray(input.linkedDeviceIds) ? input.linkedDeviceIds : [];
  const deviceSet = new Set<string>(
    [cleanDevice, ...linkedDevices].map((d) => d.trim()).filter(Boolean)
  );
  if (deviceSet.size === 0 && !userId) return [];

  if (!getSocialRepository().isPersistent()) {
    const leagues = getMemoryLeaguesMap();
    const membersMap = getMemoryLeagueMembersMap();
    const result: FriendLeagueSummary[] = [];
    for (const [code, members] of membersMap.entries()) {
      const mine = members.find(
        (m) => deviceSet.has(m.deviceId) || (userId && m.userId === userId)
      );
      if (!mine) continue;
      const league = leagues.get(code);
      if (!league) continue;
      const board = await getFriendLeagueBoard({
        code,
        viewerDeviceId: cleanDevice,
        viewerUserId: userId,
        viewerLinkedDeviceIds: linkedDevices,
      });
      const myEntry = board?.entries.find((e) => e.isUser);
      result.push({
        code,
        name: league.name,
        memberCount: Math.max(1, board?.entries.length ?? members.length),
        myRank: myEntry?.rank ?? 1,
        myWeeklyXp: myEntry?.weeklyXp ?? 0,
        isCreator: isLeagueCreator({
          creatorDeviceId: league.creatorDeviceId,
          creatorUserId: league.creatorUserId,
          viewerDeviceId: cleanDevice,
          viewerUserId: userId,
          viewerLinkedDeviceIds: linkedDevices,
        }),
        joinedAt: mine.joinedAt,
      });
    }
    return result.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  }
  const pool = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => getSocialRepository().queryRaw<T>(sql, params) };
  const deviceArray = Array.from(deviceSet);
  const res = await pool.query<{
    code: string;
    name: string;
    creator_device_id: string;
    creator_user_id: string | null;
    member_count: number;
    my_rank: number;
    my_weekly_xp: number;
    joined_at: Date | string;
  }>(
    `WITH my_codes AS (
       SELECT
         m.league_code,
         MAX(m.joined_at) AS joined_at
       FROM friend_league_members m
       WHERE (CARDINALITY($1::text[]) > 0 AND m.device_id = ANY($1::text[]))
          OR ($2::text IS NOT NULL AND m.user_id = $2)
       GROUP BY m.league_code
     ),
     member_scores AS (
       SELECT
         m.league_code,
         COALESCE(m.user_id, p.user_id, 'd:' || m.device_id) AS identity_key,
         BOOL_OR(
           (CARDINALITY($1::text[]) > 0 AND m.device_id = ANY($1::text[]))
           OR ($2::text IS NOT NULL AND COALESCE(m.user_id, ud.user_id) = $2)
         ) AS is_me,
         MAX(
           CASE WHEN COALESCE(up.weekly_xp, 0) > 0 THEN COALESCE(up.weekly_xp, 0) ELSE COALESCE(up.xp, 0) END
         )::INT AS weekly_xp,
         MAX(COALESCE(up.xp, 0))::INT AS total_xp,
         MAX(COALESCE(up.streak, 0))::INT AS streak,
         MIN(m.joined_at) AS first_joined_at
       FROM friend_league_members m
       INNER JOIN my_codes mc ON mc.league_code = m.league_code
       LEFT JOIN user_devices ud ON ud.device_id = m.device_id
       LEFT JOIN user_progress up ON (
         (COALESCE(m.user_id, ud.user_id) IS NOT NULL AND up.user_id = COALESCE(m.user_id, ud.user_id))
         OR (COALESCE(m.user_id, ud.user_id) IS NULL AND up.device_id = m.device_id AND up.user_id IS NULL)
       )
       GROUP BY m.league_code, COALESCE(m.user_id, ud.user_id, 'd:' || m.device_id)
     ),
     ranked AS (
       SELECT
         ms.league_code,
         ms.is_me,
         ms.weekly_xp,
         ROW_NUMBER() OVER (
           PARTITION BY ms.league_code
           ORDER BY ms.weekly_xp DESC, ms.total_xp DESC, ms.streak DESC, ms.first_joined_at ASC
         )::INT AS rk,
         COUNT(*) OVER (PARTITION BY ms.league_code)::INT AS member_count
       FROM member_scores ms
     )
     SELECT
       fl.code,
       fl.name,
       fl.creator_device_id,
       fl.creator_user_id,
       COALESCE(MAX(r.member_count), 1)::INT AS member_count,
       COALESCE(MAX(r.rk) FILTER (WHERE r.is_me), 1)::INT AS my_rank,
       COALESCE(MAX(r.weekly_xp) FILTER (WHERE r.is_me), 0)::INT AS my_weekly_xp,
       mc.joined_at
     FROM my_codes mc
     INNER JOIN friend_leagues fl ON fl.code = mc.league_code
     LEFT JOIN ranked r ON r.league_code = fl.code
     GROUP BY fl.code, fl.name, fl.creator_device_id, fl.creator_user_id, mc.joined_at
     ORDER BY mc.joined_at DESC`,
    [deviceArray, userId]
  );

  return res.rows.map((r) => ({
    code: r.code,
    name: r.name,
    memberCount: Math.max(1, Number(r.member_count) || 1),
    myRank: Math.max(1, Number(r.my_rank) || 1),
    myWeeklyXp: Math.max(0, Number(r.my_weekly_xp) || 0),
    isCreator: isLeagueCreator({
      creatorDeviceId: r.creator_device_id,
      creatorUserId: r.creator_user_id,
      viewerDeviceId: cleanDevice,
      viewerUserId: userId,
      viewerLinkedDeviceIds: linkedDevices,
    }),
    joinedAt: r.joined_at instanceof Date ? r.joined_at.toISOString() : String(r.joined_at),
  }));
}
