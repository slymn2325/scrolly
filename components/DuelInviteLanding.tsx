import Link from 'next/link';
import type { DuelInviteRoomState } from '@/lib/duelInvite';
import { normalizeRoomMode, type ScrollaRoomMode } from '@/lib/duelStore';
import {
  dailyPlayHref,
  duelInviteTitle,
  duelJoinHref,
  istanbulTodayIso,
} from '@/utils/viralShare';

interface DuelInviteLandingProps {
  code: string;
  hostName: string;
  lang: 'tr' | 'en';
  questionCount?: number | null;
  roomState?: DuelInviteRoomState;
  mode?: ScrollaRoomMode;
  maxPlayers?: number;
  playerCount?: number;
  roundSeconds?: number;
}

export default function DuelInviteLanding({
  code,
  hostName,
  lang,
  questionCount,
  roomState = 'open',
  mode,
  maxPlayers,
  playerCount,
  roundSeconds,
}: DuelInviteLandingProps) {
  const isEn = lang === 'en';
  const normalizedMode = normalizeRoomMode(mode);
  const isArena = normalizedMode === 'arena';
  const cleanHost = hostName.trim();
  const isOpen = roomState === 'open';

  const eyebrowLabel = isArena
    ? isEn
      ? `Scrolla Arena · 3–${maxPlayers ?? 40} Players`
      : `Scrolla Arena · 3–${maxPlayers ?? 40} Oyuncu`
    : isEn
      ? '1v1 duel'
      : '1v1 düello';

  if (!isOpen) {
    const newDuelHref = isEn ? '/?tab=duel&lang=en' : '/?tab=duel';
    const dailyHref = dailyPlayHref(istanbulTodayIso(), lang);

    const closedHeading =
      roomState === 'started'
        ? isArena
          ? isEn
            ? 'This Arena match has already started'
            : 'Bu Arena maçı çoktan başladı'
          : isEn
            ? 'This duel has already started'
            : 'Bu düello çoktan başladı'
        : roomState === 'full'
          ? isArena
            ? isEn
              ? 'This Arena room is full'
              : 'Bu Arena odası dolu'
            : isEn
              ? 'This duel room is full'
              : 'Bu düello odası dolu'
          : isEn
            ? 'This duel room has expired'
            : 'Bu düello odasının süresi doldu';

    const closedBody =
      roomState === 'started'
        ? isEn
          ? `Room ${code} is already in progress. Start a fresh ${isArena ? 'Arena or 1v1 duel' : '1v1 duel'} to challenge a friend, or jump into today's Daily Sprint.`
          : `${code} numaralı odada maç çoktan başladı. Bir arkadaşına meydan okumak için yeni bir düello başlat veya bugünün Günlük Sprint'ine katıl.`
        : roomState === 'full'
          ? isEn
            ? `Room ${code} has reached its player limit. Start a fresh ${isArena ? 'Arena or 1v1 duel' : '1v1 duel'} to challenge a friend, or jump into today's Daily Sprint.`
            : `${code} numaralı oda oyuncu kapasitesine ulaştı. Bir arkadaşına meydan okumak için yeni bir düello başlat veya bugünün Günlük Sprint'ine katıl.`
          : isEn
            ? `Room ${code} is no longer open. Start a fresh 1v1 duel to challenge a friend, or jump into today's Daily Sprint.`
            : `${code} numaralı oda artık açık değil. Bir arkadaşına meydan okumak için yeni bir 1v1 düello başlat veya bugünün Günlük Sprint'ine katıl.`;

    const statusBadge =
      roomState === 'started'
        ? isEn
          ? 'In progress'
          : 'Devam ediyor'
        : roomState === 'full'
          ? isArena
            ? isEn
              ? `Full (${playerCount ?? maxPlayers ?? 40}/${maxPlayers ?? 40})`
              : `Dolu (${playerCount ?? maxPlayers ?? 40}/${maxPlayers ?? 40})`
            : isEn
              ? 'Full'
              : 'Dolu'
          : isEn
            ? 'Closed'
            : 'Kapalı';

    return (
      <main className="flex h-full min-h-0 flex-col overflow-y-auto bg-cik-bg text-cik-text">
        <div
          className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-5 py-16"
          data-testid="duel-closed-fallback"
          data-room-state={roomState}
        >
          <p className="text-xs font-black uppercase tracking-[0.16em] text-cik-cta">
            {eyebrowLabel}
          </p>
          <h1 className="mt-2 font-display text-3xl font-black leading-tight tracking-tight text-cik-text">
            {closedHeading}
          </h1>
          <p className="mt-4 text-base font-medium leading-relaxed text-cik-text-2">
            {closedBody}
          </p>
          <p className="mt-3 text-sm font-bold text-cik-text-2">
            {isEn ? 'Room' : 'Oda'} {code} · {statusBadge}
          </p>
          <div className="mt-8 flex flex-col gap-3">
            <Link
              href={newDuelHref}
              data-testid="duel-start-new-cta"
              className="inline-flex h-12 w-full items-center justify-center rounded-full bg-cik-cta px-6 text-sm font-black text-cik-on-cta shadow-sticker transition hover:opacity-95"
            >
              {isEn ? 'Start a new duel' : 'Yeni düello başlat'}
            </Link>
            <Link
              href={dailyHref}
              data-testid="duel-daily-sprint-cta"
              className="inline-flex h-12 w-full items-center justify-center rounded-full border border-cik-line bg-cik-surface px-6 text-sm font-black text-cik-text transition hover:bg-cik-bg-elevated"
            >
              {isEn ? "Play today's Daily Sprint" : "Bugünün Günlük Sprint'ini oyna"}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const title = isArena
    ? isEn
      ? cleanHost
        ? `${cleanHost} invited you to Scrolla Arena`
        : 'You are invited to Scrolla Arena'
      : cleanHost
        ? `${cleanHost} seni Scrolla Arena odasına çağırdı`
        : 'Scrolla Arena odasına davet edildin'
    : duelInviteTitle(hostName, lang);

  const countLabel =
    typeof questionCount === 'number' && questionCount > 0
      ? isEn
        ? `${questionCount} questions`
        : `${questionCount} soru`
      : isEn
        ? 'Same question pack'
        : 'Aynı soru paketi';

  const arenaDetails = isArena
    ? isEn
      ? ` · ${playerCount ?? 1}/${maxPlayers ?? 40} players · ${roundSeconds ?? 20}s/round`
      : ` · ${playerCount ?? 1}/${maxPlayers ?? 40} oyuncu · ${roundSeconds ?? 20} sn/tur`
    : '';

  return (
    <main className="flex h-full min-h-0 flex-col overflow-y-auto bg-cik-bg text-cik-text">
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-5 py-16">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-cik-cta">
          {eyebrowLabel}
        </p>
        <h1 className="mt-2 font-display text-3xl font-black leading-tight tracking-tight text-cik-text">
          {title}
        </h1>
        <p className="mt-4 text-base font-medium leading-relaxed text-cik-text-2">
          {isArena
            ? isEn
              ? 'Live classroom & livestream trivia mode. Answer each round before the timer runs out and climb the podium.'
              : 'Sınıf ve canlı yayın bilgi yarışı modu. Her turda süre bitmeden yanıtla ve canlı podyuma çık.'
            : isEn
              ? 'The questions stay hidden until you join. No scores on this page.'
              : 'Sorular katılana kadar gizli. Bu sayfada skor yok.'}
        </p>
        <p className="mt-3 text-sm font-bold text-cik-text-2">
          {countLabel} · {isEn ? 'Room' : 'Oda'} {code}
          {arenaDetails}
        </p>
        <Link
          href={duelJoinHref(code, lang)}
          data-testid="duel-join-cta"
          className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-cik-cta px-6 text-sm font-black text-cik-on-cta shadow-sticker"
        >
          {isArena
            ? isEn
              ? 'Join Scrolla Arena'
              : 'Arenaya Katıl'
            : isEn
              ? 'Join the duel'
              : 'Düelloya katıl'}
        </Link>
      </div>
    </main>
  );
}
