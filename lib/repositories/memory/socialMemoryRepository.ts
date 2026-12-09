import type { SocialRepository } from '@/lib/repositories/types';

declare global {
  var __scrollyMemoryStories: Map<string, unknown> | undefined;
  var __scrollyMemoryStoryUsage: Map<string, number> | undefined;
  var __scrollyMemoryStoryEvents: unknown[] | undefined;
  var __scrollyMemoryFriendLeagues: Map<string, unknown> | undefined;
  var __scrollyMemoryFriendLeagueMembers: Map<string, unknown[]> | undefined;
  var __scrollyMemoryStudioWaitlist: unknown[] | undefined;
}

export function createSocialMemoryRepository(options?: { isolated?: boolean }): SocialRepository {
  const isolatedStories = new Map<string, unknown>();
  const isolatedUsage = new Map<string, number>();
  const isolatedEvents: unknown[] = [];
  const isolatedLeagues = new Map<string, unknown>();
  const isolatedMembers = new Map<string, unknown[]>();
  const isolatedWaitlist: unknown[] = [];

  return {
    mode: 'memory',

    isPersistent(): boolean {
      return false;
    },

    getStoryMemoryMaps() {
      if (options?.isolated) {
        return {
          stories: isolatedStories,
          usage: isolatedUsage,
          events: isolatedEvents,
        };
      }
      if (!globalThis.__scrollyMemoryStories) {
        globalThis.__scrollyMemoryStories = new Map<string, unknown>();
      }
      if (!globalThis.__scrollyMemoryStoryUsage) {
        globalThis.__scrollyMemoryStoryUsage = new Map<string, number>();
      }
      if (!globalThis.__scrollyMemoryStoryEvents) {
        globalThis.__scrollyMemoryStoryEvents = [];
      }
      return {
        stories: globalThis.__scrollyMemoryStories,
        usage: globalThis.__scrollyMemoryStoryUsage,
        events: globalThis.__scrollyMemoryStoryEvents,
      };
    },

    getFriendLeagueMemoryMaps() {
      if (options?.isolated) {
        return {
          leagues: isolatedLeagues,
          members: isolatedMembers,
        };
      }
      if (!globalThis.__scrollyMemoryFriendLeagues) {
        globalThis.__scrollyMemoryFriendLeagues = new Map<string, unknown>();
      }
      if (!globalThis.__scrollyMemoryFriendLeagueMembers) {
        globalThis.__scrollyMemoryFriendLeagueMembers = new Map<string, unknown[]>();
      }
      return {
        leagues: globalThis.__scrollyMemoryFriendLeagues,
        members: globalThis.__scrollyMemoryFriendLeagueMembers,
      };
    },

    getStudioWaitlistMemoryList() {
      if (options?.isolated) {
        return isolatedWaitlist;
      }
      if (!globalThis.__scrollyMemoryStudioWaitlist) {
        globalThis.__scrollyMemoryStudioWaitlist = [];
      }
      return globalThis.__scrollyMemoryStudioWaitlist;
    },

    async hasDeviceState(deviceId: string): Promise<boolean> {
      const { leagues, members } = this.getFriendLeagueMemoryMaps();
      for (const league of leagues.values()) {
        if ((league as { creatorDeviceId?: string })?.creatorDeviceId === deviceId) {
          return true;
        }
      }
      for (const memberList of members.values()) {
        if (memberList.some((m) => (m as { deviceId?: string })?.deviceId === deviceId)) {
          return true;
        }
      }
      return false;
    },

    async queryRaw<T = Record<string, unknown>>(): Promise<{ rows: T[]; rowCount: number | null }> {
      return { rows: [], rowCount: 0 };
    },
  };
}
