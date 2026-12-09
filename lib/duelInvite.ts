import { getDuelRoomDb } from '@/lib/dbActions';
import {
  isShortRoomCode,
  normalizeRoomCode,
  normalizeRoomMode,
  sanitizeArenaMaxPlayers,
  sanitizeRoundSeconds,
  type ScrollaRoom,
  type ScrollaRoomMode,
} from '@/lib/duelStore';

export type DuelInviteRoomState = 'open' | 'expired' | 'started' | 'full';

export interface DuelInviteSnapshot {
  code: string;
  hostName: string;
  questionCount: number;
  roomState: DuelInviteRoomState;
  mode?: ScrollaRoomMode;
  maxPlayers?: number;
  playerCount?: number;
  roundSeconds?: number;
}

export type DuelRoomLookup = (
  code: string
) => Promise<{ room: ScrollaRoom; serverNow: string } | null>;

export async function loadDuelInvite(
  rawCode: string,
  lookupRoom: DuelRoomLookup = getDuelRoomDb
): Promise<DuelInviteSnapshot | null> {
  if (!isShortRoomCode(rawCode)) return null;
  const code = normalizeRoomCode(rawCode);
  try {
    const found = await lookupRoom(code);
    if (!found) {
      return { code, hostName: '', questionCount: 0, roomState: 'expired' };
    }
    const { room } = found;
    const mode = normalizeRoomMode(room.mode);
    const maxPlayers = sanitizeArenaMaxPlayers(mode, room.maxPlayers);
    const playerCount = room.players.length;
    const roundSeconds =
      mode === 'arena' ? sanitizeRoundSeconds(room.roundSeconds) : undefined;
    const roomState: DuelInviteRoomState =
      room.status !== 'lobby'
        ? 'started'
        : playerCount >= maxPlayers
          ? 'full'
          : 'open';
    const host = room.players.find((player) => player.id === room.hostId);
    const hostName = (host?.name || room.players[0]?.name || '').trim().slice(0, 24);
    return {
      code,
      hostName,
      questionCount: room.questionCount,
      roomState,
      mode,
      maxPlayers,
      playerCount,
      roundSeconds,
    };
  } catch {
    return { code, hostName: '', questionCount: 0, roomState: 'open' };
  }
}
