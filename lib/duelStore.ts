import {
  CATEGORY_SELECTOR_OPTIONS,
  normalizeCategoryFilterId,
  type CategoryFilter,
} from '@/i18n/translations';
import { sanitizeDisplayText } from '@/lib/originPolicy';

const ALLOWED_REACTION_GIF_HOSTS = new Set([
  'media.giphy.com',
  'media0.giphy.com',
  'media1.giphy.com',
  'media2.giphy.com',
  'media3.giphy.com',
  'media4.giphy.com',
  'i.giphy.com',
]);

export const DUEL_VALID_CATEGORIES: ReadonlySet<CategoryFilter> = new Set<CategoryFilter>(
  CATEGORY_SELECTOR_OPTIONS.map((item) => item.id)
);

export function normalizeDuelCategory(raw: unknown): CategoryFilter {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : 'all';
  if (clean === 'english') return 'vocabulary';
  const normalized = normalizeCategoryFilterId(clean);
  return DUEL_VALID_CATEGORIES.has(normalized as CategoryFilter)
    ? (normalized as CategoryFilter)
    : 'all';
}

export type ScrollaRoomMode = '1v1' | 'arena' | 'duel';

export function normalizeRoomMode(raw: unknown): '1v1' | 'arena' {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return clean === 'arena' ? 'arena' : '1v1';
}

export function sanitizeArenaMaxPlayers(mode: ScrollaRoomMode, rawMax?: unknown): number {
  if (normalizeRoomMode(mode) !== 'arena') return 2;
  const parsed = Number(rawMax);
  if (!Number.isFinite(parsed)) return 40;
  return Math.max(3, Math.min(40, Math.floor(parsed)));
}

export function sanitizeRoundSeconds(rawSeconds?: unknown): number {
  const parsed = Number(rawSeconds);
  if (!Number.isFinite(parsed)) return 20;
  return Math.max(5, Math.min(120, Math.round(parsed)));
}

export interface ScrollaReactionGif {
  url: string;
  title?: string;
  sentAt: string;
}

export interface ScrollaPlayer {
  id: string;
  name: string;
  emoji: string;
  ready: boolean;
  score: number | null;
  finishedAt: string | null;
  joinedAt: string;
  elapsedSec?: number | null;
  answers?: boolean[] | null;
  reactionGif?: ScrollaReactionGif | null;
  lastAnsweredRound?: number | null;
  actorKey?: string;
}

export type ScrollaRoomStatus = 'lobby' | 'countdown' | 'started';

export type DuelAnswerKeyEntry = number | { tr: number; en: number };
export type DuelAnswerKeyMap = Record<string, DuelAnswerKeyEntry>;

export interface DuelMatchHistoryParticipant {
  id: string;
  name: string;
  emoji: string;
  score: number;
  elapsedSec: number | null;
  answers: boolean[] | null;
  finishedAt: string | null;
}

export interface DuelMatchHistoryRecord {
  roomCode: string;
  mode: '1v1' | 'arena';
  category: CategoryFilter;
  questionCount: number;
  hostId: string;
  winnerId: string | null;
  winnerName: string | null;
  participants: DuelMatchHistoryParticipant[];
  startedAt: string | null;
  finishedAt: string;
  createdAt: string;
}

export interface ScrollaRoom {
  code: string;
  mode: ScrollaRoomMode;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
  answerKey?: DuelAnswerKeyMap;
  isPublic?: boolean;
  hostId: string;
  players: ScrollaPlayer[];
  kickedIds: string[];
  kickedActorKeys?: string[];
  status: ScrollaRoomStatus;
  startsAt: string | null;
  maxPlayers?: number;
  roundSeconds?: number;
  currentRound?: number;
  createdAt: string;
  updatedAt: string;
}

const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const DUMMY_ACTOR_IDS = new Set([
  'default',
  'local-default-player',
  'server',
  'unknown',
  'anonymous',
  'null',
  'undefined',
]);

export function isDummyActorId(raw: unknown): boolean {
  if (typeof raw !== 'string') return true;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length < 3) return true;
  return DUMMY_ACTOR_IDS.has(trimmed);
}

export function generateRoomCode(length = 6): string {
  let out = '';
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    cryptoApi.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isShortRoomCode(raw: string): boolean {
  const trimmed = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(trimmed);
}

export function sanitizePlayerName(name?: string | null): string {
  return sanitizeDisplayText(name, 24, 'Kâşif');
}

export function sanitizePlayerEmoji(emoji?: string | null): string {
  const clean = sanitizeDisplayText(emoji, 12);
  return clean || '⚡';
}

export function sanitizeElapsedSec(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(3600, Math.round(num));
}

export function sanitizeAnswersArray(raw: unknown): boolean[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, 20).map((entry) => Boolean(entry));
}

export function sanitizeSelectedOptionIndex(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 5) return null;
  return num;
}

export function sanitizeSelectedOptionIndices(
  raw: unknown,
  maxLen = 20
): (number | null)[] | null {
  if (!Array.isArray(raw)) return null;
  const boundedMax = Math.max(1, Math.min(20, Math.floor(maxLen)));
  return raw.slice(0, boundedMax).map((entry) => sanitizeSelectedOptionIndex(entry));
}

export function resolveCorrectIndexFromAnswerKey(
  answerKey: DuelAnswerKeyMap | undefined,
  cardId: string | undefined,
  lang: 'tr' | 'en' = 'tr'
): number | null {
  if (!answerKey || !cardId) return null;
  const entry = answerKey[cardId];
  if (typeof entry === 'number') {
    return Number.isInteger(entry) && entry >= 0 && entry <= 5 ? entry : null;
  }
  if (entry && typeof entry === 'object') {
    const candidate = lang === 'en' ? entry.en : entry.tr;
    return Number.isInteger(candidate) && candidate >= 0 && candidate <= 5 ? candidate : null;
  }
  return null;
}

export function computeDuelRoomEtag(room: ScrollaRoom, kicked: boolean): string {
  const playerSig = room.players
    .map(
      (p) =>
        `${p.id}:${p.ready ? 1 : 0}:${p.score ?? ''}:${p.lastAnsweredRound ?? ''}:${p.finishedAt ?? ''}:${p.reactionGif?.sentAt ?? ''}`
    )
    .join(',');
  return `W/"${room.code}-${room.updatedAt}-${room.status}-${room.currentRound ?? 0}-${room.players.length}-${kicked ? 1 : 0}-${playerSig.length}"`;
}

export function sanitizeReactionGifUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (/[\s"'<>]/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port !== '') return null;
    if (!ALLOWED_REACTION_GIF_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function toPublicScrollaRoom(room: ScrollaRoom): ScrollaRoom {
  const {
    kickedActorKeys: _ignoredKeys,
    answerKey: _ignoredAnswerKey,
    players,
    ...rest
  } = room;
  const normalizedMode = normalizeRoomMode(room.mode);
  return {
    ...rest,
    isPublic: Boolean(room.isPublic),
    mode: normalizedMode,
    maxPlayers: sanitizeArenaMaxPlayers(normalizedMode, room.maxPlayers),
    roundSeconds: sanitizeRoundSeconds(room.roundSeconds),
    currentRound: Math.max(0, Math.floor(Number(room.currentRound) || 0)),
    players: players.map(({ actorKey: _ignoredActor, ...playerRest }) => playerRest),
  };
}

/**
 * Resolves live status from `startsAt` against current server clock so
 * countdown automatically transitions to `'started'` once 5s expires.
 */
export function resolveEffectiveRoom(room: ScrollaRoom, nowMs = Date.now()): ScrollaRoom {
  const normalizedMode = normalizeRoomMode(room.mode);
  const maxPlayers = sanitizeArenaMaxPlayers(normalizedMode, room.maxPlayers);
  const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);
  const baseCurrentRound = Math.max(0, Math.floor(Number(room.currentRound) || 0));

  if (room.status === 'countdown' && room.startsAt) {
    const targetMs = Date.parse(room.startsAt);
    if (Number.isFinite(targetMs) && nowMs >= targetMs) {
      return {
        ...room,
        mode: normalizedMode,
        maxPlayers,
        roundSeconds,
        currentRound: Math.max(1, baseCurrentRound),
        status: 'started',
      };
    }
  }
  return {
    ...room,
    mode: normalizedMode,
    maxPlayers,
    roundSeconds,
    currentRound: baseCurrentRound,
  };
}

export function getArenaRoundRemainingSec(room: ScrollaRoom, nowMs = Date.now()): number {
  const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);
  if (room.status !== 'started' || !room.startsAt) return roundSeconds;
  const startMs = Date.parse(room.startsAt);
  if (!Number.isFinite(startMs)) return roundSeconds;
  const elapsedSec = Math.max(0, (nowMs - startMs) / 1000);
  return Math.max(0, Math.ceil(roundSeconds - elapsedSec));
}

export function getArenaStandings(room: ScrollaRoom): ScrollaPlayer[] {
  return [...room.players].sort((a, b) => {
    const scoreA = typeof a.score === 'number' ? a.score : -1;
    const scoreB = typeof b.score === 'number' ? b.score : -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const elapsedA = typeof a.elapsedSec === 'number' ? a.elapsedSec : 999999;
    const elapsedB = typeof b.elapsedSec === 'number' ? b.elapsedSec : 999999;
    if (elapsedA !== elapsedB) return elapsedA - elapsedB;
    return Date.parse(a.joinedAt || '') - Date.parse(b.joinedAt || '');
  });
}
