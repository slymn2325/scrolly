import {
  generateRoomCode,
  isShortRoomCode,
  normalizeRoomCode,
  normalizeRoomMode,
  resolveEffectiveRoom,
  sanitizeArenaMaxPlayers,
  sanitizePlayerEmoji,
  sanitizePlayerName,
  sanitizeRoundSeconds,
  type ScrollaPlayer,
  type ScrollaRoom,
} from '@/lib/duelStore';
import {
  computeSm2NextState,
  isSrsItemDue,
  normalizeSrsItemType,
  type SrsCardState,
} from '@/lib/srs';
import type {
  CreateScrollaRoomInput,
  DailyGuessAttemptRow,
  DailyTripleAttemptDto,
  GamesRepository,
  SrsQueueItem,
  StoredChallengeRecord,
  UpsertSrsReviewInput,
} from '@/lib/repositories/types';

interface MemoryTripleEntry {
  attempt: DailyTripleAttemptDto;
  summaryFactId: string;
}

declare global {
  var __scrollyMemoryDailyGuesses: Map<string, Map<string, DailyGuessAttemptRow>> | undefined;
  var __scrollyMemoryDailyTriple: Map<string, Map<string, MemoryTripleEntry>> | undefined;
  var __scrollyMemorySrsQueue: Map<string, Map<string, SrsCardState>> | undefined;
  var __scrollyMemoryDuels: Map<string, ScrollaRoom> | undefined;
  var __scrollyMemoryChallenges: Map<string, StoredChallengeRecord> | undefined;
}

const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

export function createGamesMemoryRepository(options?: { isolated?: boolean }): GamesRepository {
  const isolatedDailyGuesses = new Map<string, Map<string, DailyGuessAttemptRow>>();
  const isolatedDailyTriple = new Map<string, Map<string, MemoryTripleEntry>>();
  const isolatedSrsQueue = new Map<string, Map<string, SrsCardState>>();
  const isolatedDuels = new Map<string, ScrollaRoom>();
  const isolatedChallenges = new Map<string, StoredChallengeRecord>();

  const getDailyGuessesMap = () => {
    if (options?.isolated) return isolatedDailyGuesses;
    if (!globalThis.__scrollyMemoryDailyGuesses) {
      globalThis.__scrollyMemoryDailyGuesses = new Map();
    }
    return globalThis.__scrollyMemoryDailyGuesses;
  };

  const getDailyTripleMap = () => {
    if (options?.isolated) return isolatedDailyTriple;
    if (!globalThis.__scrollyMemoryDailyTriple) {
      globalThis.__scrollyMemoryDailyTriple = new Map();
    }
    return globalThis.__scrollyMemoryDailyTriple;
  };

  const getSrsMap = () => {
    if (options?.isolated) return isolatedSrsQueue;
    if (!globalThis.__scrollyMemorySrsQueue) {
      globalThis.__scrollyMemorySrsQueue = new Map();
    }
    return globalThis.__scrollyMemorySrsQueue;
  };

  const getDuelsMap = () => {
    const map = options?.isolated
      ? isolatedDuels
      : (globalThis.__scrollyMemoryDuels ??= new Map<string, ScrollaRoom>());
    const cutoff = Date.now() - ROOM_TTL_MS;
    for (const [k, room] of map.entries()) {
      const updatedMs = Date.parse(room.updatedAt || room.createdAt);
      if (Number.isFinite(updatedMs) && updatedMs < cutoff) {
        map.delete(k);
      }
    }
    return map;
  };

  const getChallengesMap = () => {
    if (options?.isolated) return isolatedChallenges;
    if (!globalThis.__scrollyMemoryChallenges) {
      globalThis.__scrollyMemoryChallenges = new Map();
    }
    return globalThis.__scrollyMemoryChallenges;
  };

  const repo: GamesRepository = {
    mode: 'memory',

    async listDailyGuessAttemptsForDate(date: string) {
      const dateMap = getDailyGuessesMap().get(date);
      const attempts = dateMap ? Array.from(dateMap.values()) : [];
      return { attempts, source: 'memory' as const };
    },

    async recordDailyGuessAttempt(input: DailyGuessAttemptRow) {
      const allDates = getDailyGuessesMap();
      let dateMap = allDates.get(input.guessDate);
      if (!dateMap) {
        dateMap = new Map();
        allDates.set(input.guessDate, dateMap);
      }
      if (!dateMap.has(input.deviceId)) {
        dateMap.set(input.deviceId, { ...input });
      }
      return { source: 'memory' as const };
    },

    async getDailyTriple(date: string, deviceId: string | null) {
      const allMap = getDailyTripleMap();
      const scores: number[] = [];
      for (const devMap of allMap.values()) {
        const dateEntry = devMap.get(date);
        if (dateEntry) scores.push(dateEntry.attempt.intuitionScore);
      }
      const totalParticipants = scores.length;
      const avgIntuition =
        scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : null;

      if (!deviceId) {
        return {
          rawEntry: null,
          completedDates: [],
          totalParticipants,
          avgIntuition,
          source: 'memory' as const,
        };
      }

      const deviceMap = allMap.get(deviceId);
      const entry = deviceMap?.get(date) ?? null;
      const completedDates = deviceMap ? Array.from(deviceMap.keys()) : [];
      return {
        rawEntry: entry
          ? {
              factId: entry.summaryFactId,
              accuracyPct: entry.attempt.intuitionScore,
              createdAt: entry.attempt.completedAt,
              attempt: entry.attempt,
            }
          : null,
        completedDates,
        totalParticipants,
        avgIntuition,
        source: 'memory' as const,
      };
    },

    async submitDailyTriple(input) {
      const map = getDailyTripleMap();
      let deviceMap = map.get(input.deviceId);
      if (!deviceMap) {
        deviceMap = new Map();
        map.set(input.deviceId, deviceMap);
      }
      if (!deviceMap.has(input.date)) {
        deviceMap.set(input.date, {
          attempt: input.attempt,
          summaryFactId: input.summaryFactId,
        });
      }
      return { saved: true, source: 'memory' as const };
    },

    async getDueSrsItems(
      deviceId: string,
      opts?: { itemType?: string; includeFuture?: boolean; limit?: number }
    ): Promise<{ items: SrsQueueItem[]; source: 'memory' }> {
      const cleanDevice = deviceId.trim().slice(0, 128);
      if (!cleanDevice) return { items: [], source: 'memory' };
      const deviceMap = getSrsMap().get(cleanDevice);
      if (!deviceMap) return { items: [], source: 'memory' };

      const itemType = opts?.itemType ? normalizeSrsItemType(opts.itemType) : undefined;
      const includeFuture = Boolean(opts?.includeFuture);
      const limit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 40)));
      const now = new Date();

      const filtered = Array.from(deviceMap.values())
        .filter(
          (item) =>
            (!itemType || item.itemType === itemType) && (includeFuture || isSrsItemDue(item, now))
        )
        .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
        .slice(0, limit);

      const items: SrsQueueItem[] = filtered.map((item, idx) => ({
        id: idx + 1,
        deviceId: cleanDevice,
        itemType: item.itemType,
        itemId: item.itemId,
        easeFactor: item.easeFactor,
        intervalDays: item.intervalDays,
        repetitions: item.repetitions,
        nextReviewAt: item.nextReviewAt,
        lastReviewedAt: item.lastReviewedAt,
        createdAt: item.createdAt ?? new Date().toISOString(),
      }));

      return { items, source: 'memory' };
    },

    async upsertSrsReview(
      input: UpsertSrsReviewInput
    ): Promise<{ item: SrsQueueItem | null; source: 'memory' }> {
      const deviceId = input.deviceId.trim().slice(0, 128);
      const itemType = normalizeSrsItemType(input.itemType);
      const itemId = input.itemId.trim().slice(0, 160);
      if (!deviceId || !itemId) return { item: null, source: 'memory' };

      const allMap = getSrsMap();
      let deviceMap = allMap.get(deviceId);
      if (!deviceMap) {
        deviceMap = new Map();
        allMap.set(deviceId, deviceMap);
      }

      const key = `${itemType}:${itemId}`;
      const existing = deviceMap.get(key);
      const nextState =
        input.sm2State ?? computeSm2NextState({ ...existing, itemType, itemId }, input.quality);
      deviceMap.set(key, nextState);

      return {
        item: {
          id: 1,
          deviceId,
          itemType: nextState.itemType,
          itemId: nextState.itemId,
          easeFactor: nextState.easeFactor,
          intervalDays: nextState.intervalDays,
          repetitions: nextState.repetitions,
          nextReviewAt: nextState.nextReviewAt,
          lastReviewedAt: nextState.lastReviewedAt,
          createdAt: nextState.createdAt ?? new Date().toISOString(),
        },
        source: 'memory',
      };
    },

    async createScrollaRoom(params: CreateScrollaRoomInput) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const map = getDuelsMap();
      const hostId = params.hostId.trim().slice(0, 128);
      const hostName = sanitizePlayerName(params.hostName);
      const hostEmoji = sanitizePlayerEmoji(params.hostEmoji);
      const mode = normalizeRoomMode(params.mode);
      const maxPlayers = sanitizeArenaMaxPlayers(mode, params.maxPlayers);
      const roundSeconds = sanitizeRoundSeconds(params.roundSeconds);

      let code = generateRoomCode(6);
      while (map.has(code)) {
        code = generateRoomCode(6);
      }

      const hostPlayer: ScrollaPlayer = {
        id: hostId,
        name: hostName,
        emoji: hostEmoji,
        ready: false,
        score: null,
        finishedAt: null,
        joinedAt: nowIso,
        lastAnsweredRound: null,
        ...(params.hostActorKey ? { actorKey: params.hostActorKey } : {}),
      };

      const room: ScrollaRoom = {
        code,
        mode,
        category: params.category,
        questionCount: params.questionCount,
        cardIds: params.cardIds,
        hostId: hostPlayer.id,
        players: [hostPlayer],
        kickedIds: [],
        kickedActorKeys: [],
        status: 'lobby',
        startsAt: null,
        maxPlayers,
        roundSeconds,
        currentRound: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      map.set(code, room);
      return { room, serverNow: nowIso, source: 'memory' as const };
    },

    async getScrollaRoom(rawCode: string) {
      if (!isShortRoomCode(rawCode)) return null;
      const code = normalizeRoomCode(rawCode);
      const nowMs = Date.now();
      const room = getDuelsMap().get(code);
      if (!room) return null;
      return {
        room: resolveEffectiveRoom(room, nowMs),
        serverNow: new Date(nowMs).toISOString(),
        source: 'memory' as const,
      };
    },

    async mutateScrollaRoom(rawCode, mutator) {
      const fallbackNow = new Date().toISOString();
      if (!isShortRoomCode(rawCode)) {
        return {
          ok: false,
          status: 400,
          error: 'invalid_code',
          serverNow: fallbackNow,
          source: 'memory' as const,
        };
      }
      const code = normalizeRoomCode(rawCode);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const map = getDuelsMap();
      const existing = map.get(code);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: 'room_not_found',
          serverNow: nowIso,
          source: 'memory' as const,
        };
      }
      const effective = resolveEffectiveRoom(existing, nowMs);
      const outcome = mutator(structuredClone(effective), nowIso);
      if (outcome.errorCode) {
        return {
          ok: false,
          status: outcome.errorStatus || 400,
          error: outcome.errorCode,
          room: effective,
          serverNow: nowIso,
          source: 'memory' as const,
        };
      }
      const updated = { ...outcome.next, updatedAt: nowIso };
      if (updated.players.length === 0) {
        map.delete(code);
      } else {
        map.set(code, updated);
      }
      return { ok: true, status: 200, room: updated, serverNow: nowIso, source: 'memory' as const };
    },

    async createChallenge(record: StoredChallengeRecord) {
      getChallengesMap().set(record.code, { ...record });
      return { record: { ...record }, source: 'memory' as const };
    },

    async getChallengeByCode(code: string) {
      const found = getChallengesMap().get(code.trim().toUpperCase()) ?? null;
      return { record: found ? { ...found } : null, source: 'memory' as const };
    },
  };

  return repo;
}
