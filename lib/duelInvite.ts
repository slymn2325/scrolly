import { getCategoryMeta, type CategoryFilter } from '@/i18n/categoryCatalog';
import { getScrollaRoomServer } from '@/lib/duelServer';
import {
  isShortRoomCode,
  normalizeDuelCategory,
  normalizeRoomCode,
  normalizeRoomMode,
  sanitizeArenaMaxPlayers,
  sanitizeRoundSeconds,
  type ScrollaRoom,
  type ScrollaRoomMode,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';
import { duelInviteTitle } from '@/utils/viralShare';

export type DuelInviteStatus = 'active' | 'not_found' | 'unavailable';
export type DuelInviteRoomState = 'open' | 'expired' | 'started' | 'full';

export interface DuelInviteSnapshot {
  code: string;
  status: DuelInviteStatus;
  hostName: string;
  questionCount: number;
  roomState?: DuelInviteRoomState;
  mode: ScrollaRoomMode;
  maxPlayers: number;
  playerCount: number;
  roundSeconds: number;
  category: CategoryFilter;
  roomStatus: ScrollaRoomStatus | null;
}

export interface DuelInviteCopy {
  kicker: string;
  ogKicker: string;
  title: string;
  description: string;
  ogSubtitle: string;
  categoryLabel: string | null;
}

function emptyInviteSnapshot(code: string, status: Exclude<DuelInviteStatus, 'active'>): DuelInviteSnapshot {
  return {
    code,
    status,
    hostName: '',
    questionCount: 0,
    roomState: status === 'not_found' ? 'expired' : 'open',
    mode: '1v1',
    maxPlayers: 2,
    playerCount: 0,
    roundSeconds: 20,
    category: 'all',
    roomStatus: null,
  };
}

export function resolveDuelCategoryLabel(
  category: CategoryFilter | null | undefined,
  lang: 'tr' | 'en'
): string | null {
  if (!category || category === 'all') return null;
  const meta = getCategoryMeta(category);
  if (!meta || meta.id === 'all') return null;
  return meta.label[lang] || meta.label.en || null;
}

export function resolveDuelInviteCopy(
  invite: DuelInviteSnapshot | null,
  lang: 'tr' | 'en'
): DuelInviteCopy {
  const isEn = lang === 'en';
  const cleanHost = (invite?.hostName || '').trim();
  const categoryLabel = resolveDuelCategoryLabel(invite?.category, lang);

  if (invite?.status === 'not_found') {
    if (isEn) {
      return {
        kicker: 'Room expired',
        ogKicker: 'ROOM EXPIRED',
        title: 'This room has expired or closed',
        description: `Room ${invite.code} has expired or closed. Create a new Scrolly duel or Scrolla Arena room.`,
        ogSubtitle: `Room ${invite.code} is no longer active. Create a new Scrolly duel or Arena room.`,
        categoryLabel: null,
      };
    }
    return {
      kicker: 'Oda süresi doldu',
      ogKicker: 'ODA SÜRESİ DOLDU',
      title: 'Bu oda kapandı veya süresi doldu',
      description: `${invite.code} numaralı oda kapandı veya süresi doldu. Yeni bir Scrolly düellosu veya Scrolla Arena odası oluştur.`,
      ogSubtitle: `${invite.code} numaralı oda artık aktif değil. Yeni bir Scrolly düellosu veya Arena odası oluştur.`,
      categoryLabel: null,
    };
  }

  if (invite?.status === 'active' && invite.mode === 'arena') {
    const details = (
      isEn
        ? [
            invite.questionCount > 0 ? `${invite.questionCount} questions` : null,
            categoryLabel,
            `${invite.playerCount}/${invite.maxPlayers} players`,
            `${invite.roundSeconds}s/round`,
          ]
        : [
            invite.questionCount > 0 ? `${invite.questionCount} soru` : null,
            categoryLabel,
            `${invite.playerCount}/${invite.maxPlayers} oyuncu`,
            `${invite.roundSeconds} sn/tur`,
          ]
    )
      .filter(Boolean)
      .join(' · ');

    if (isEn) {
      return {
        kicker: `Scrolla Arena · 3–${invite.maxPlayers} Players`,
        ogKicker: `SCROLLA ARENA · 3–${invite.maxPlayers} PLAYERS`,
        title: cleanHost
          ? `${cleanHost} invited you to Scrolla Arena`
          : 'You are invited to Scrolla Arena',
        description: `Live classroom & livestream trivia mode. ${details}.`,
        ogSubtitle: `Live trivia · ${details}.`,
        categoryLabel,
      };
    }

    return {
      kicker: `Scrolla Arena · 3–${invite.maxPlayers} Oyuncu`,
      ogKicker: `SCROLLA ARENA · 3–${invite.maxPlayers} OYUNCU`,
      title: cleanHost
        ? `${cleanHost} seni Scrolla Arena odasına çağırdı`
        : 'Scrolla Arena odasına davet edildin',
      description: `Sınıf ve canlı yayın bilgi yarışı modu. ${details}.`,
      ogSubtitle: `Canlı bilgi yarışı · ${details}.`,
      categoryLabel,
    };
  }

  if (isEn) {
    return {
      kicker: '1v1 duel',
      ogKicker: '1V1 DUEL',
      title: duelInviteTitle(cleanHost, 'en'),
      description: 'Same questions, one winner. Join a Scrolly 1v1 duel.',
      ogSubtitle: 'Same questions, one winner. Join the Scrolly duel.',
      categoryLabel,
    };
  }

  return {
    kicker: '1v1 düello',
    ogKicker: '1V1 DÜELLO',
    title: duelInviteTitle(cleanHost, 'tr'),
    description: 'Aynı sorular, tek kazanan. Scrolly 1v1 düellosuna katıl.',
    ogSubtitle: 'Aynı sorular, tek kazanan. Scrolly düellosuna katıl.',
    categoryLabel,
  };
}

export type DuelRoomLookup = (
  code: string
) => Promise<{ room: ScrollaRoom; serverNow: string } | null>;

export async function loadDuelInvite(
  rawCode: string,
  lookupRoom: DuelRoomLookup = getScrollaRoomServer
): Promise<DuelInviteSnapshot | null> {
  if (!isShortRoomCode(rawCode)) return null;
  const code = normalizeRoomCode(rawCode);
  try {
    const found = await lookupRoom(code);
    if (!found) {
      return emptyInviteSnapshot(code, 'not_found');
    }
    const { room } = found;
    const mode = normalizeRoomMode(room.mode);
    const maxPlayers = sanitizeArenaMaxPlayers(mode, room.maxPlayers);
    const playerCount = Array.isArray(room.players) ? room.players.length : 0;
    const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);
    const category = normalizeDuelCategory(room.category);
    const roomStatus = room.status ?? null;
    const roomState: DuelInviteRoomState =
      roomStatus && roomStatus !== 'lobby'
        ? 'started'
        : playerCount >= maxPlayers
          ? 'full'
          : 'open';
    const host = room.players.find((player) => player.id === room.hostId);
    const hostName = (host?.name || room.players[0]?.name || '').trim().slice(0, 24);
    return {
      code,
      status: 'active',
      hostName,
      questionCount: room.questionCount,
      roomState,
      mode,
      maxPlayers,
      playerCount,
      roundSeconds,
      category,
      roomStatus,
    };
  } catch {
    return emptyInviteSnapshot(code, 'unavailable');
  }
}
