/**
 * Server-only Scrolla duel & arena room persistence helpers delegating to GamesRepository.
 * Keep browser-safe types and pure helpers in `@/lib/duelStore`.
 */
import type { CategoryFilter } from '@/i18n/translations';
import { registerDuelRoomFetcher } from '@/lib/duelEvents';
import type {
  DuelAnswerKeyMap,
  DuelMatchHistoryRecord,
  ScrollaRoom,
} from '@/lib/duelStore';
import { getGamesRepository } from '@/lib/repositories/factory';
import { isRoomArchivable } from '@/lib/repositories/gamesHelpers';

export { isRoomArchivable };

export async function createScrollaRoomServer(params: {
  hostId: string;
  hostActorKey?: string;
  hostName: string;
  hostEmoji?: string;
  mode?: unknown;
  maxPlayers?: unknown;
  roundSeconds?: unknown;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
  answerKey?: DuelAnswerKeyMap;
  isPublic?: boolean;
}): Promise<{ room: ScrollaRoom; serverNow: string }> {
  const { room, serverNow } = await getGamesRepository().createScrollaRoom(params);
  return { room, serverNow };
}

export async function getScrollaRoomServer(
  rawCode: string
): Promise<{ room: ScrollaRoom; serverNow: string } | null> {
  const res = await getGamesRepository().getScrollaRoom(rawCode);
  return res ? { room: res.room, serverNow: res.serverNow } : null;
}

// Register fetcher for PostgreSQL LISTEN/NOTIFY fan-out
registerDuelRoomFetcher(getScrollaRoomServer);

export async function listPublicScrollaRoomsServer(options?: {
  mode?: '1v1' | 'arena';
  category?: string;
  limit?: number;
}): Promise<{ rooms: ScrollaRoom[]; serverNow: string }> {
  const { rooms, serverNow } = await getGamesRepository().listPublicScrollaRooms(options);
  return { rooms, serverNow };
}

export async function listDuelMatchHistoryServer(options?: {
  playerId?: string | null;
  actorKeys?: string[];
  limit?: number;
}): Promise<DuelMatchHistoryRecord[]> {
  return getGamesRepository().listDuelMatchHistory(options);
}

export async function mutateScrollaRoomServer(
  rawCode: string,
  mutator: (
    room: ScrollaRoom,
    nowIso: string
  ) => { next: ScrollaRoom; errorStatus?: number; errorCode?: string }
): Promise<{ ok: boolean; room?: ScrollaRoom; serverNow: string; status: number; error?: string }> {
  const { ok, room, serverNow, status, error } = await getGamesRepository().mutateScrollaRoom(
    rawCode,
    mutator
  );
  return { ok, room, serverNow, status, error };
}
