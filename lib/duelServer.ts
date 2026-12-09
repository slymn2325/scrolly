/**
 * Server-only Scrolla duel & arena room persistence helpers delegating to GamesRepository.
 * Keep browser-safe types and pure helpers in `@/lib/duelStore`.
 */
import type { CategoryFilter } from '@/i18n/translations';
import type { ScrollaRoom } from '@/lib/duelStore';
import { getGamesRepository } from '@/lib/repositories/factory';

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
