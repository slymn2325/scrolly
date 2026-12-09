import Link from 'next/link';
import MainLandmark from '@/components/cikartma/MainLandmark';
import { normalizeRoomMode, type ScrollaRoomMode } from '@/lib/duelStore';
import { duelInviteTitle, duelJoinHref } from '@/utils/viralShare';

interface DuelInviteLandingProps {
  code: string;
  hostName: string;
  lang: 'tr' | 'en';
  questionCount?: number | null;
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
  mode,
  maxPlayers,
  playerCount,
  roundSeconds,
}: DuelInviteLandingProps) {
  const isEn = lang === 'en';
  const normalizedMode = normalizeRoomMode(mode);
  const isArena = normalizedMode === 'arena';
  const cleanHost = hostName.trim();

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
    <MainLandmark className="flex h-full min-h-0 flex-col overflow-y-auto bg-cik-bg text-cik-text">
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-5 py-16">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-cik-cta">
          {isArena
            ? isEn
              ? `Scrolla Arena · 3–${maxPlayers ?? 40} Players`
              : `Scrolla Arena · 3–${maxPlayers ?? 40} Oyuncu`
            : isEn
              ? '1v1 duel'
              : '1v1 düello'}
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
    </MainLandmark>
  );
}
