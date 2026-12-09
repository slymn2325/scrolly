import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import MainLandmark from '@/components/cikartma/MainLandmark';
import type { CategoryFilter } from '@/i18n/categoryCatalog';
import { resolveDuelCategoryLabel, type DuelInviteStatus } from '@/lib/duelInvite';
import {
  normalizeRoomMode,
  type ScrollaRoomMode,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';
import { duelInviteTitle, duelJoinHref } from '@/utils/viralShare';

interface DuelInviteLandingProps {
  code: string;
  hostName: string;
  lang: 'tr' | 'en';
  status?: DuelInviteStatus;
  questionCount?: number | null;
  mode?: ScrollaRoomMode;
  maxPlayers?: number;
  playerCount?: number;
  roundSeconds?: number;
  category?: CategoryFilter;
  roomStatus?: ScrollaRoomStatus | null;
}

export default function DuelInviteLanding({
  code,
  hostName,
  lang,
  status = 'active',
  questionCount,
  mode,
  maxPlayers,
  playerCount,
  roundSeconds,
  category,
}: DuelInviteLandingProps) {
  const isEn = lang === 'en';
  const isExpired = status === 'not_found';
  const normalizedMode = normalizeRoomMode(mode);
  const isArena = !isExpired && normalizedMode === 'arena';
  const cleanHost = hostName.trim();
  const homeHref = isEn ? '/en' : '/';
  const createRoomHref = isEn ? '/en?tab=duel' : '/?tab=duel';
  const categoryLabel = resolveDuelCategoryLabel(category, lang);

  const kicker = isExpired
    ? isEn
      ? 'Room expired'
      : 'Oda süresi doldu'
    : isArena
      ? isEn
        ? `Scrolla Arena · 3–${maxPlayers ?? 40} Players`
        : `Scrolla Arena · 3–${maxPlayers ?? 40} Oyuncu`
      : isEn
        ? '1v1 duel'
        : '1v1 düello';

  const title = isExpired
    ? isEn
      ? 'This room has expired or closed'
      : 'Bu oda kapandı veya süresi doldu'
    : isArena
      ? isEn
        ? cleanHost
          ? `${cleanHost} invited you to Scrolla Arena`
          : 'You are invited to Scrolla Arena'
        : cleanHost
          ? `${cleanHost} seni Scrolla Arena odasına çağırdı`
          : 'Scrolla Arena odasına davet edildin'
      : duelInviteTitle(hostName, lang);

  const bodyCopy = isExpired
    ? isEn
      ? `Room ${code} is no longer active. Start a fresh 1v1 duel or Scrolla Arena room and invite your friends.`
      : `${code} numaralı oda artık aktif değil. Yeni bir 1v1 düello veya Scrolla Arena odası oluşturup arkadaşlarını davet edebilirsin.`
    : isArena
      ? isEn
        ? 'Live classroom & livestream trivia mode. Answer each round before the timer runs out and climb the podium.'
        : 'Sınıf ve canlı yayın bilgi yarışı modu. Her turda süre bitmeden yanıtla ve canlı podyuma çık.'
      : isEn
        ? 'The questions stay hidden until you join. No scores on this page.'
        : 'Sorular katılana kadar gizli. Bu sayfada skor yok.';

  const countLabel =
    typeof questionCount === 'number' && questionCount > 0
      ? isEn
        ? `${questionCount} questions`
        : `${questionCount} soru`
      : isEn
        ? 'Same question pack'
        : 'Aynı soru paketi';

  const roomMetaParts = isExpired
    ? []
    : isArena
      ? [
          countLabel,
          categoryLabel,
          isEn
            ? `${playerCount ?? 1}/${maxPlayers ?? 40} players`
            : `${playerCount ?? 1}/${maxPlayers ?? 40} oyuncu`,
          isEn ? `${roundSeconds ?? 20}s/round` : `${roundSeconds ?? 20} sn/tur`,
          isEn ? `Room ${code}` : `Oda ${code}`,
        ].filter(Boolean)
      : [countLabel, categoryLabel, isEn ? `Room ${code}` : `Oda ${code}`].filter(Boolean);

  const primaryCtaLabel = isExpired
    ? isEn
      ? 'Create a new room'
      : 'Yeni oda oluştur'
    : isArena
      ? isEn
        ? 'Join Scrolla Arena'
        : 'Arenaya Katıl'
      : isEn
        ? 'Join the duel'
        : 'Düelloya katıl';

  const secondaryCtaLabel = isEn ? 'Explore Scrolly feed' : 'Scrolly akışını keşfet';
  const productDescription = isEn
    ? 'Scrolly · Bite-sized sourced facts and live trivia · scrolly.live'
    : 'Scrolly · Kaynaklı kısa bilgiler ve canlı bilgi yarışı · scrolly.live';

  return (
    <MainLandmark className="flex h-full min-h-0 flex-col overflow-y-auto bg-cik-bg text-cik-text">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 py-12">
        <header className="mb-8">
          <Link
            href={homeHref}
            data-testid="duel-brand-home-link"
            className="group inline-flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus focus-visible:ring-offset-2 rounded-lg"
          >
            <BrandLogo size={28} id="duel-invite-brand" title="Scrolly" className="rounded-lg shadow-e1" />
            <span className="text-base font-bold tracking-tight text-cik-text transition-colors group-hover:text-cik-cta">
              Scrolly
            </span>
          </Link>
        </header>

        <section aria-labelledby="duel-invite-headline">
          <p
            data-testid="duel-mode-kicker"
            className="mb-3 text-xs font-bold uppercase tracking-[0.08em] text-cik-cta"
          >
            {kicker}
          </p>
          <h1
            id="duel-invite-headline"
            className="mb-4 font-display text-[2rem] font-extrabold leading-[1.18] tracking-tight text-cik-text"
          >
            {title}
          </h1>
          <p className="mb-5 text-[15px] leading-relaxed text-cik-text-2">
            {bodyCopy}
          </p>
          {roomMetaParts.length > 0 && (
            <p
              data-testid="duel-room-meta"
              className="mb-7 text-sm font-semibold text-cik-text"
            >
              {roomMetaParts.join(' · ')}
            </p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <Link
            href={isExpired ? createRoomHref : duelJoinHref(code, lang)}
            data-testid={isExpired ? 'duel-create-cta' : 'duel-join-cta'}
            className="inline-flex w-full items-center justify-center rounded-full bg-cik-cta px-6 py-3.5 text-center text-[15px] font-semibold text-cik-on-cta shadow-sticker transition-colors hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus focus-visible:ring-offset-2"
          >
            {primaryCtaLabel}
          </Link>
          <Link
            href={homeHref}
            data-testid="duel-explore-feed-cta"
            className="inline-flex w-full items-center justify-center rounded-full border border-cik-line bg-cik-surface px-6 py-3.5 text-center text-[15px] font-semibold text-cik-text transition-colors hover:bg-cik-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus focus-visible:ring-offset-2"
          >
            {secondaryCtaLabel}
          </Link>
        </section>

        <footer className="mt-7">
          <p className="text-center text-xs text-cik-text-3">
            {productDescription}
          </p>
        </footer>
      </div>
    </MainLandmark>
  );
}
