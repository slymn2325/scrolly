import { getPool } from '@/lib/db/pool';
import { ensureSchema } from '@/lib/db/schema';
import type { PgQueryable, SocialRepository } from '@/lib/repositories/types';

export function createSocialPostgresRepository(injectedDb?: PgQueryable): SocialRepository {
  const getDb = async (): Promise<PgQueryable> => {
    if (injectedDb) return injectedDb;
    await ensureSchema();
    return getPool();
  };

  return {
    mode: 'postgres',

    isPersistent(): boolean {
      return true;
    },

    getStoryMemoryMaps() {
      return {
        stories: new Map<string, unknown>(),
        usage: new Map<string, number>(),
        events: [],
      };
    },

    getFriendLeagueMemoryMaps() {
      return {
        leagues: new Map<string, unknown>(),
        members: new Map<string, unknown[]>(),
      };
    },

    getStudioWaitlistMemoryList() {
      return [];
    },

    async queryRaw<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      const db = await getDb();
      return db.query<T>(sql, params);
    },
  };
}
