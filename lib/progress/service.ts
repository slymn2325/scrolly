import { getProgressRepository } from '@/lib/repositories/factory';
import type {
  DbLeaderboardRow,
  PersistedProfileDto,
  ProfileUpsertInput,
} from '@/lib/progress/types';
import type { RecordQuizSubmissionInput } from '@/lib/repositories/types';

export async function getProfileByDeviceId(
  deviceId: string
): Promise<{ profile: PersistedProfileDto | null; source: 'postgres' | 'memory' }> {
  return getProgressRepository().getProgressByDeviceId(deviceId);
}

export async function getProfileByUserId(
  userId: string
): Promise<{ profile: PersistedProfileDto | null; source: 'postgres' | 'memory' }> {
  return getProgressRepository().getProgressByUserId(userId);
}

export async function upsertProfileState(input: ProfileUpsertInput): Promise<{
  profile: PersistedProfileDto | null;
  persisted: boolean;
  source: 'postgres' | 'memory';
  xpAwarded?: number;
}> {
  return getProgressRepository().upsertProgress(input);
}

export async function getLeaderboardRows(
  mode: 'daily' | 'weekly' | 'all',
  limit = 25,
  clientDate?: string
): Promise<{ rows: DbLeaderboardRow[]; source: 'postgres' | 'memory' }> {
  return getProgressRepository().getLeaderboardRows(mode, limit, clientDate);
}

export async function recordQuizSubmission(input: RecordQuizSubmissionInput): Promise<{
  persisted: boolean;
  xpAwarded: number;
  safeScore: number;
  source: 'postgres' | 'memory';
}> {
  return getProgressRepository().recordQuizSubmission(input);
}
