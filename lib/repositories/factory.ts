import {
  createAuthMemoryRepository,
  type MemoryAuthStores,
} from '@/lib/repositories/memory/authMemoryRepository';
import { createContentMemoryRepository } from '@/lib/repositories/memory/contentMemoryRepository';
import { createGamesMemoryRepository } from '@/lib/repositories/memory/gamesMemoryRepository';
import { createProgressMemoryRepository } from '@/lib/repositories/memory/progressMemoryRepository';
import { createSocialMemoryRepository } from '@/lib/repositories/memory/socialMemoryRepository';
import { createAuthPostgresRepository } from '@/lib/repositories/postgres/authPostgresRepository';
import { createContentPostgresRepository } from '@/lib/repositories/postgres/contentPostgresRepository';
import { createGamesPostgresRepository } from '@/lib/repositories/postgres/gamesPostgresRepository';
import { createProgressPostgresRepository } from '@/lib/repositories/postgres/progressPostgresRepository';
import { createSocialPostgresRepository } from '@/lib/repositories/postgres/socialPostgresRepository';
import type {
  AuthRepository,
  ContentRepository,
  DomainRepositories,
  GamesRepository,
  PersistenceMode,
  PgQueryable,
  ProgressRepository,
  SocialRepository,
} from '@/lib/repositories/types';

/**
 * Single authoritative check for PostgreSQL availability.
 * Domain services and API routes MUST NOT call this directly; they call repository methods.
 */
export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function getPersistenceMode(): PersistenceMode {
  return hasDatabaseUrl() ? 'postgres' : 'memory';
}

export function createMemoryRepositories(options?: { isolated?: boolean }): DomainRepositories {
  const authStoresRef: { current: MemoryAuthStores | null } = { current: null };
  const progressBundle = createProgressMemoryRepository(authStoresRef, options);
  const authBundle = createAuthMemoryRepository(() => progressBundle.stores.profilesMap, options);
  authStoresRef.current = authBundle.stores;

  return {
    mode: 'memory',
    auth: authBundle.repo,
    progress: progressBundle.repo,
    content: createContentMemoryRepository(options),
    games: createGamesMemoryRepository(options),
    social: createSocialMemoryRepository(options),
  };
}

export function createPostgresRepositories(injectedDb?: PgQueryable): DomainRepositories {
  return {
    mode: 'postgres',
    auth: createAuthPostgresRepository(injectedDb),
    progress: createProgressPostgresRepository(injectedDb),
    content: createContentPostgresRepository(injectedDb),
    games: createGamesPostgresRepository(injectedDb),
    social: createSocialPostgresRepository(injectedDb),
  };
}

let cachedMemoryRepos: DomainRepositories | null = null;
let cachedPostgresRepos: DomainRepositories | null = null;

export function getRepositories(): DomainRepositories {
  if (hasDatabaseUrl()) {
    if (!cachedPostgresRepos) {
      cachedPostgresRepos = createPostgresRepositories();
    }
    return cachedPostgresRepos;
  }
  if (!cachedMemoryRepos) {
    cachedMemoryRepos = createMemoryRepositories();
  }
  return cachedMemoryRepos;
}

export function getAuthRepository(): AuthRepository {
  return getRepositories().auth;
}

export function getProgressRepository(): ProgressRepository {
  return getRepositories().progress;
}

export function getContentRepository(): ContentRepository {
  return getRepositories().content;
}

export function getGamesRepository(): GamesRepository {
  return getRepositories().games;
}

export function getSocialRepository(): SocialRepository {
  return getRepositories().social;
}
