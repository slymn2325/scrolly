import type { CategoryFilter } from '@/i18n/translations';
import type { ScrollaRoom } from '@/lib/duelStore';
import { getContentRepository, getGamesRepository } from '@/lib/repositories/factory';
import { getGlobalProgressStores } from '@/lib/repositories/memory/progressMemoryRepository';
import type { PersistedProfileDto } from '@/lib/progress/types';
import type { CategoryId } from '@/types/fact';

export type {
  DbLeaderboardRow,
  PersistedProfileDto,
  ProfileUpsertInput,
} from '@/lib/progress/types';

export {
  deduplicateLeaderboardRows,
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeHandle,
  sanitizeNonNegInt,
  sanitizeStringArray,
  sanitizeUsername,
  sanitizeVocabNotebook,
} from '@/lib/progress/sanitizers';

export {
  getLeaderboardRows,
  getProfileByDeviceId,
  getProfileByUserId,
  recordQuizSubmission,
  upsertProfileState,
} from '@/lib/progress/service';

export async function getFactGifUrlDb(slugOrId: string): Promise<string | null> {
  return getContentRepository().getFactGifUrl(slugOrId);
}

export async function updateFactGifUrlDb(
  slugOrId: string,
  gifUrl: string,
  gifQuery?: string,
  _mediaMeta?: Record<string, unknown>
): Promise<void> {
  return getContentRepository().updateFactGifUrl(slugOrId, gifUrl, gifQuery);
}

export async function updateFactGifQueryOnlyDb(slugOrId: string, gifQuery: string): Promise<void> {
  return getContentRepository().updateFactGifQueryOnly(slugOrId, gifQuery);
}

export async function getVocabularyGifUrlDb(
  idOrWord: string,
  fallbackWord?: string
): Promise<string | null> {
  return getContentRepository().getVocabularyGifUrl(idOrWord, fallbackWord);
}

export async function updateVocabularyGifUrlDb(
  idOrWord: string,
  gifUrl: string,
  gifQuery?: string,
  fallbackWord?: string,
  _mediaMeta?: Record<string, unknown>
): Promise<void> {
  return getContentRepository().updateVocabularyGifUrl(idOrWord, gifUrl, gifQuery, fallbackWord);
}

export async function updateVocabularyGifQueryOnlyDb(
  idOrWord: string,
  gifQuery: string,
  fallbackWord?: string
): Promise<void> {
  return getContentRepository().updateVocabularyGifQueryOnly(idOrWord, gifQuery, fallbackWord);
}

export async function createDuelRoomDb(params: {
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
}): Promise<{ room: ScrollaRoom; serverNow: string; source: 'postgres' | 'memory' }> {
  return getGamesRepository().createScrollaRoom(params);
}

export async function getDuelRoomDb(
  code: string
): Promise<{ room: ScrollaRoom; serverNow: string; source: 'postgres' | 'memory' } | null> {
  return getGamesRepository().getScrollaRoom(code);
}

export async function mutateDuelRoomDb(
  code: string,
  mutator: (
    room: ScrollaRoom,
    nowIso: string
  ) => { next: ScrollaRoom; errorStatus?: number; errorCode?: string }
): Promise<{
  ok: boolean;
  room?: ScrollaRoom;
  serverNow: string;
  status: number;
  error?: string;
  source: 'postgres' | 'memory';
}> {
  return getGamesRepository().mutateScrollaRoom(code, mutator);
}

export function getMemoryProfileMap(): Map<string, PersistedProfileDto> {
  return getGlobalProgressStores().profilesMap;
}

export type { CategoryId };
