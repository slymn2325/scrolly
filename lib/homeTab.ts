import { isShortRoomCode } from '@/lib/duelStore';
import type { DockTabId } from '@/utils/fluentAssets';

export type HomeSearchParamsRecord = Record<string, string | string[] | undefined>;

function readParam(
  params: HomeSearchParamsRecord | URLSearchParams | null | undefined,
  key: string
): string | null {
  if (!params) return null;
  if (params instanceof URLSearchParams) {
    return params.get(key);
  }
  const raw = params[key];
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val : null;
}

export interface ResolvedHomeTab {
  tab: DockTabId;
  explicitTab: DockTabId | null;
}

/**
 * Resolves the initial home shell tab from URL query parameters identically on
 * the server (SSR) and client (hydration) so deep-linked tabs render without
 * hydration mismatches or post-hydration loading skeletons.
 */
export function resolveInitialHomeTab(
  params?: HomeSearchParamsRecord | URLSearchParams | null
): ResolvedHomeTab {
  const rawMode = readParam(params, 'mode')?.trim().toLowerCase() ?? null;
  const rawTab = readParam(params, 'tab')?.trim().toLowerCase() ?? null;
  const leagueParam = readParam(params, 'league')?.trim().toUpperCase() ?? null;
  const roomParam = readParam(params, 'room');
  const duelParam = readParam(params, 'duel');

  let explicitTab: DockTabId | null = null;
  if (rawTab === 'quiz' || rawMode === 'daily') explicitTab = 'quiz';
  else if (rawTab === 'leaderboard') explicitTab = 'leaderboard';
  else if (rawTab === 'duel') explicitTab = 'duel';
  else if (rawTab === 'profile' || rawTab === 'diploma') explicitTab = 'diploma';
  else if (rawTab === 'language' || rawTab === 'dil') explicitTab = 'explore';

  if (leagueParam && /^[A-Z0-9]{6,8}$/.test(leagueParam)) {
    explicitTab = 'leaderboard';
  }

  if ((roomParam && isShortRoomCode(roomParam)) || (duelParam && isShortRoomCode(duelParam))) {
    explicitTab = 'duel';
  }

  return {
    tab: explicitTab ?? 'explore',
    explicitTab,
  };
}
