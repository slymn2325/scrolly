import {
  getArenaStandings,
  normalizeDuelCategory,
  normalizeRoomMode,
  type DuelMatchHistoryParticipant,
  type DuelMatchHistoryRecord,
  type ScrollaRoom,
} from '@/lib/duelStore';
import type { ChallengeAttemptRecord } from '@/types/challenge';

export function isRoomArchivable(room: ScrollaRoom): boolean {
  if (room.players.length === 0) return false;
  if (room.status === 'lobby') return false;
  const anyScoredOrFinished = room.players.some(
    (p) => p.finishedAt !== null || typeof p.score === 'number'
  );
  const arenaCompleted =
    normalizeRoomMode(room.mode) === 'arena' &&
    (room.currentRound ?? 0) > room.questionCount;
  return anyScoredOrFinished || arenaCompleted;
}

export function shouldArchiveImmediately(room: ScrollaRoom): boolean {
  if (!isRoomArchivable(room)) return false;
  const mode = normalizeRoomMode(room.mode);
  if (mode === 'arena') {
    return (
      (room.currentRound ?? 0) > room.questionCount ||
      room.players.every((p) => p.finishedAt !== null)
    );
  }
  return room.players.some((p) => p.finishedAt !== null);
}

export function buildMatchHistoryRecord(
  room: ScrollaRoom,
  finishedAtIso: string
): {
  record: DuelMatchHistoryRecord;
  participantIds: string[];
  participantActorKeys: string[];
} {
  const standings = getArenaStandings(room);
  const participants: DuelMatchHistoryParticipant[] = standings.map((p) => ({
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    score: typeof p.score === 'number' ? p.score : 0,
    elapsedSec: typeof p.elapsedSec === 'number' ? p.elapsedSec : null,
    answers: Array.isArray(p.answers) ? p.answers : null,
    finishedAt: p.finishedAt ?? null,
  }));
  const winner = participants[0] ?? null;
  const participantIds = Array.from(new Set(room.players.map((p) => p.id).filter(Boolean)));
  const participantActorKeys = Array.from(
    new Set(
      room.players
        .map((p) => p.actorKey)
        .filter((k): k is string => typeof k === 'string' && k.length > 0)
    )
  );
  const record: DuelMatchHistoryRecord = {
    roomCode: room.code,
    mode: normalizeRoomMode(room.mode),
    category: normalizeDuelCategory(room.category),
    questionCount: room.questionCount,
    hostId: room.hostId,
    winnerId: winner?.id ?? null,
    winnerName: winner?.name ?? null,
    participants,
    startedAt: room.startsAt ?? null,
    finishedAt: finishedAtIso,
    createdAt: room.createdAt || finishedAtIso,
  };
  return { record, participantIds, participantActorKeys };
}

export function mergeParticipants(
  existing: DuelMatchHistoryParticipant[],
  incoming: DuelMatchHistoryParticipant[]
): DuelMatchHistoryParticipant[] {
  const byId = new Map<string, DuelMatchHistoryParticipant>();
  for (const p of existing) {
    if (p?.id) byId.set(p.id, p);
  }
  for (const p of incoming) {
    if (!p?.id) continue;
    const prev = byId.get(p.id);
    if (!prev) {
      byId.set(p.id, p);
    } else {
      const incomingBetter =
        (p.finishedAt !== null && prev.finishedAt === null) ||
        p.score > prev.score ||
        (p.score === prev.score && p.finishedAt !== null);
      byId.set(p.id, incomingBetter ? p : prev);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aElapsed = typeof a.elapsedSec === 'number' ? a.elapsedSec : Number.POSITIVE_INFINITY;
    const bElapsed = typeof b.elapsedSec === 'number' ? b.elapsedSec : Number.POSITIVE_INFINITY;
    if (aElapsed !== bElapsed) return aElapsed - bElapsed;
    return a.name.localeCompare(b.name);
  });
}

export function sortChallengeAttempts(attempts: ChallengeAttemptRecord[]): ChallengeAttemptRecord[] {
  return [...attempts].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
    return Date.parse(a.createdAt || '') - Date.parse(b.createdAt || '');
  });
}
