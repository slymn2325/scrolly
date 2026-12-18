import BrandLogo from '@/components/BrandLogo';
import { getCategoryMeta } from '@/i18n/translations';
import { getScrollaRoomServer } from '@/lib/duelServer';
import {
  getArenaStandings,
  isShortRoomCode,
  normalizeRoomCode,
  normalizeRoomMode,
} from '@/lib/duelStore';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { renderSafeOgImage } from '@/lib/safeOgImage';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
};

interface PodiumRow {
  name: string;
  score: number;
  emoji: string;
}

function parsePodiumParam(raw: string | null): PodiumRow[] {
  const value = (raw || '').trim();
  if (!value) return [];
  if (value.startsWith('[')) {
    try {
      const parsed = JSON.parse(value) as Array<{ name?: string; score?: number; emoji?: string }>;
      if (Array.isArray(parsed)) {
        return parsed
          .slice(0, 3)
          .map((item) => ({
            name: String(item?.name || 'Kâşif').slice(0, 20),
            score: Math.max(0, Math.round(Number(item?.score) || 0)),
            emoji: String(item?.emoji || '⚡').slice(0, 4),
          }));
      }
    } catch {
      // Fall through to comma parsing
    }
  }
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((entry) => {
      const [namePart, scorePart] = entry.split(':');
      return {
        name: (namePart || 'Kâşif').trim().slice(0, 20),
        score: Math.max(0, Math.round(Number(scorePart) || 0)),
        emoji: '⚡',
      };
    });
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const isStory = url.searchParams.get('format') === 'story';
  const lang: EnabledLanguageCode = normalizeEnabledLanguage(url.searchParams.get('lang')) ?? 'tr';
  const isTr = lang === 'tr';

  const rawCode = url.searchParams.get('code') || '';
  const code = isShortRoomCode(rawCode) ? normalizeRoomCode(rawCode) : '';
  const foundRoom = code ? await getScrollaRoomServer(code).catch(() => null) : null;
  const liveRoom = foundRoom?.room ?? null;

  const mode = liveRoom
    ? normalizeRoomMode(liveRoom.mode)
    : normalizeRoomMode(url.searchParams.get('mode'));
  const isArena = mode === 'arena';

  const catMeta = getCategoryMeta(liveRoom?.category || url.searchParams.get('category') || 'all');
  const categoryLabel = catMeta.label[lang] ?? catMeta.label.en;
  const maxPlayers = liveRoom?.maxPlayers ?? (isArena ? 40 : 2);
  const parsedPlayers = Number(url.searchParams.get('players'));
  const playerCount =
    liveRoom?.players.length ??
    (Number.isFinite(parsedPlayers) && parsedPlayers > 0
      ? Math.floor(parsedPlayers)
      : isArena
        ? 12
        : 2);
  const roundSeconds = liveRoom?.roundSeconds ?? 20;
  const parsedQuestions = Number(url.searchParams.get('questions'));
  const questionCount =
    liveRoom?.questionCount ??
    (Number.isFinite(parsedQuestions) && parsedQuestions > 0 ? Math.floor(parsedQuestions) : 5);

  const hostPlayer = liveRoom?.players.find((p) => p.id === liveRoom.hostId) ?? liveRoom?.players[0];
  const hostName = (url.searchParams.get('host') || hostPlayer?.name || '').trim();
  const explicitTitle = (url.searchParams.get('title') || '').trim();

  const livePodium: PodiumRow[] = liveRoom
    ? getArenaStandings(liveRoom)
        .filter((p) => typeof p.score === 'number')
        .slice(0, 3)
        .map((p) => ({
          name: p.name,
          score: p.score ?? 0,
          emoji: p.emoji || '⚡',
        }))
    : [];

  const queryPodium = parsePodiumParam(url.searchParams.get('podium'));
  const podium = livePodium.length > 0 ? livePodium : queryPodium;

  const kicker = isArena
    ? isTr
      ? `SCROLLA ARENA · ${maxPlayers} KİŞİLİK CANLI MOD`
      : `SCROLLA ARENA · UP TO ${maxPlayers} PLAYERS`
    : isTr
      ? 'SCROLLA 1V1 DÜELLO'
      : 'SCROLLA 1V1 DUEL';

  const title = explicitTitle
    ? truncateText(explicitTitle, 80)
    : podium.length > 0
      ? isTr
        ? `${podium[0].name} Arenada Zirvede!`
        : `${podium[0].name} Leads the Arena!`
      : hostName
        ? isTr
          ? `${hostName} seni ${isArena ? 'Scrolla Arena' : 'Scrolla 1v1'} odasına çağırdı`
          : `${hostName} invited you to ${isArena ? 'Scrolla Arena' : 'Scrolla 1v1'}`
        : isArena
          ? isTr
            ? 'Sınıf & Canlı Yayın Bilgi Arenası'
            : 'Classroom & Livestream Trivia Arena'
          : isTr
            ? 'Aynı Sorular, Tek Kazanan'
            : 'Same Questions, One Winner';

  const subtitle = isArena
    ? isTr
      ? `${questionCount} soru · ${roundSeconds} sn/tur · ${playerCount}/${maxPlayers} kaşif`
      : `${questionCount} questions · ${roundSeconds}s/round · ${playerCount}/${maxPlayers} players`
    : isTr
      ? `${questionCount} soru · Gerçek zamanlı düello`
      : `${questionCount} questions · Real-time 1v1 showdown`;

  const medalLabels = ['1ST', '2ND', '3RD'];
  const medalColors = ['#D97706', '#64748B', '#B45309'];
  const medalBgs = ['#FEF3C7', '#F1F5F9', '#FDE68A'];

  const ogFallback = {
    title,
    subtitle,
    badge: kicker,
  };

  if (isStory) {
    return renderSafeOgImage(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: isArena
              ? 'linear-gradient(165deg, #090D16 0%, #0F172A 55%, #1E1B4B 100%)'
              : 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
            padding: '64px 56px',
            fontFamily: 'sans-serif',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              width: '100%',
              height: '100%',
              background: isArena ? '#111827' : '#FFFFFF',
              borderRadius: '36px',
              border: isArena ? '3px solid #312E81' : '3px solid #E2E8F0',
              borderTop: isArena ? '12px solid #6366F1' : '12px solid #4F46E5',
              padding: '64px 56px',
            }}
          >
            {/* Top Badges */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              }}
            >
              <span
                style={{
                  padding: '12px 24px',
                  borderRadius: '999px',
                  background: isArena ? '#1E1B4B' : '#EEF2FF',
                  border: isArena ? '2px solid #3730A3' : '2px solid #C7D2FE',
                  color: isArena ? '#E0E7FF' : '#4338CA',
                  fontSize: '24px',
                  fontWeight: 800,
                }}
              >
                {`${catMeta.emoji} ${categoryLabel}`}
              </span>
              {code ? (
                <span
                  style={{
                    padding: '12px 24px',
                    borderRadius: '999px',
                    background: '#4F46E5',
                    color: '#FFFFFF',
                    fontSize: '26px',
                    fontWeight: 800,
                    letterSpacing: '0.12em',
                  }}
                >
                  {`#${code}`}
                </span>
              ) : null}
            </div>

            {/* Hero + Podium */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
              <span
                style={{
                  fontSize: '24px',
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  color: isArena ? '#818CF8' : '#4F46E5',
                }}
              >
                {kicker}
              </span>

              <div
                style={{
                  display: 'flex',
                  fontSize: title.length > 52 ? '54px' : '64px',
                  fontWeight: 800,
                  lineHeight: 1.12,
                  color: isArena ? '#F8FAFC' : '#0F172A',
                }}
              >
                {title}
              </div>

              <div
                style={{
                  display: 'flex',
                  fontSize: '30px',
                  fontWeight: 600,
                  color: isArena ? '#94A3B8' : '#475569',
                }}
              >
                {subtitle}
              </div>

              {podium.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '12px' }}>
                  {podium.map((entry, idx) => (
                    <div
                      key={`${entry.name}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '22px 28px',
                        borderRadius: '24px',
                        background: isArena ? '#090D16' : '#F8FAFC',
                        border: `3px solid ${medalColors[idx] || '#E2E8F0'}`,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                        <span
                          style={{
                            padding: '8px 16px',
                            borderRadius: '999px',
                            background: medalBgs[idx] || '#EEF2FF',
                            color: '#0F172A',
                            fontSize: '22px',
                            fontWeight: 800,
                          }}
                        >
                          {medalLabels[idx] || `#${idx + 1}`}
                        </span>
                        <span
                          style={{
                            fontSize: '32px',
                            fontWeight: 800,
                            color: isArena ? '#F8FAFC' : '#0F172A',
                          }}
                        >
                          {entry.name}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '32px',
                          fontWeight: 800,
                          color: isArena ? '#FBBF24' : '#4F46E5',
                        }}
                      >
                        {`${entry.score} XP`}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '40px 32px',
                    borderRadius: '28px',
                    background: isArena ? '#090D16' : '#F8FAFC',
                    border: isArena ? '3px dashed #6366F1' : '3px dashed #C7D2FE',
                    fontSize: '34px',
                    fontWeight: 800,
                    color: isArena ? '#A5B4FC' : '#4F46E5',
                  }}
                >
                  {code
                    ? isTr
                      ? `Oda Kodu: ${code} · Katıl!`
                      : `Room Code: ${code} · Join Now!`
                    : isTr
                      ? 'Canlı Arena Seni Bekliyor!'
                      : 'Live Arena Awaits!'}
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <BrandLogo size={82} id="og-duel-story-logo" title="Scrolly" />
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span
                    style={{
                      fontSize: '32px',
                      fontWeight: 800,
                      color: isArena ? '#F8FAFC' : '#0F172A',
                    }}
                  >
                    Scrolla
                  </span>
                  <span
                    style={{
                      fontSize: '22px',
                      fontWeight: 700,
                      color: isArena ? '#94A3B8' : '#64748B',
                    }}
                  >
                    scrolly.live
                  </span>
                </div>
              </div>
              <span
                style={{
                  padding: '14px 28px',
                  borderRadius: '20px',
                  background: '#4F46E5',
                  color: '#FFFFFF',
                  fontSize: '24px',
                  fontWeight: 800,
                }}
              >
                {isTr ? 'Arenaya Katıl →' : 'Join Arena →'}
              </span>
            </div>
          </div>
        </div>
      ),
      {
        width: 1080,
        height: 1920,
        headers: CACHE_HEADERS,
      },
      ogFallback
    );
  }

  // Default 1200x630 Card
  return renderSafeOgImage(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: isArena
            ? 'linear-gradient(165deg, #090D16 0%, #0F172A 55%, #1E1B4B 100%)'
            : 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
          padding: '36px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            background: isArena ? '#111827' : '#FFFFFF',
            borderRadius: '28px',
            border: isArena ? '2px solid #312E81' : '2px solid #E2E8F0',
            borderTop: isArena ? '8px solid #6366F1' : '8px solid #4F46E5',
            padding: '44px 52px 36px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <span
              style={{
                fontSize: '22px',
                fontWeight: 800,
                letterSpacing: '0.08em',
                color: isArena ? '#818CF8' : '#4F46E5',
              }}
            >
              {kicker}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span
                style={{
                  padding: '8px 18px',
                  borderRadius: '999px',
                  background: isArena ? '#1E1B4B' : '#EEF2FF',
                  border: isArena ? '2px solid #3730A3' : '2px solid #C7D2FE',
                  color: isArena ? '#E0E7FF' : '#4338CA',
                  fontSize: '20px',
                  fontWeight: 800,
                }}
              >
                {`${catMeta.emoji} ${categoryLabel}`}
              </span>
              {code ? (
                <span
                  style={{
                    padding: '8px 18px',
                    borderRadius: '999px',
                    background: '#4F46E5',
                    color: '#FFFFFF',
                    fontSize: '20px',
                    fontWeight: 800,
                    letterSpacing: '0.1em',
                  }}
                >
                  {`#${code}`}
                </span>
              ) : null}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <span
              style={{
                fontSize: title.length > 52 ? '44px' : '54px',
                fontWeight: 800,
                lineHeight: 1.12,
                color: isArena ? '#F8FAFC' : '#0F172A',
              }}
            >
              {title}
            </span>
            <span
              style={{
                fontSize: '26px',
                fontWeight: 600,
                color: isArena ? '#94A3B8' : '#475569',
              }}
            >
              {subtitle}
            </span>
            {podium.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginTop: '6px' }}>
                {podium.map((entry, idx) => (
                  <div
                    key={`${entry.name}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 18px',
                      borderRadius: '999px',
                      background: isArena ? '#090D16' : '#F8FAFC',
                      border: `2px solid ${medalColors[idx] || '#E2E8F0'}`,
                      fontSize: '22px',
                      fontWeight: 800,
                      color: isArena ? '#F8FAFC' : '#0F172A',
                    }}
                  >
                    <span>{medalLabels[idx]}</span>
                    <span>{entry.name}</span>
                    <span style={{ color: isArena ? '#FBBF24' : '#4F46E5' }}>{`${entry.score} XP`}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <BrandLogo size={64} id="og-duel-card-logo" title="Scrolly" />
              <span
                style={{
                  fontSize: '24px',
                  fontWeight: 800,
                  color: isArena ? '#F8FAFC' : '#0F172A',
                }}
              >
                scrolly.live
              </span>
            </div>
            <span
              style={{
                padding: '10px 22px',
                borderRadius: '16px',
                background: '#4F46E5',
                color: '#FFFFFF',
                fontSize: '20px',
                fontWeight: 800,
              }}
            >
              {isTr ? 'Canlı Yarışa Katıl →' : 'Join Live Match →'}
            </span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: CACHE_HEADERS,
    },
    ogFallback
  );
}
