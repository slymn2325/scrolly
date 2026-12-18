import BrandLogo from '@/components/BrandLogo';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { renderSafeOgImage } from '@/lib/ogImageResponse';
import { dailyPuzzleNumber, istanbulTodayIso, parseIsoDate } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400',
};

type TileState = 'hit' | 'close' | 'miss';

function parseTripleTiles(rawResults: string | null): TileState[] {
  const raw = (rawResults || '').trim();
  if (!raw) return ['hit', 'hit', 'close'];

  const emojiTokens = Array.from(raw).filter(
    (ch) => ch === '🟩' || ch === '🟨' || ch === '🟥'
  );
  if (emojiTokens.length > 0) {
    return emojiTokens.slice(0, 5).map((ch) =>
      ch === '🟩' ? 'hit' : ch === '🟨' ? 'close' : 'miss'
    );
  }

  const parts = raw
    .split(/[,|;-]+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length > 0) {
    return parts.slice(0, 5).map((token) => {
      const asNum = Number(token);
      if (Number.isFinite(asNum)) {
        if (asNum === 1 || asNum >= 80) return 'hit';
        if (asNum >= 45) return 'close';
        return 'miss';
      }
      if (token === 'hit' || token === 'green' || token === 'g' || token === 'true') return 'hit';
      if (token === 'close' || token === 'yellow' || token === 'y') return 'close';
      return 'miss';
    });
  }

  return ['hit', 'hit', 'close'];
}

function tileColors(state: TileState): { bg: string; border: string; label: string } {
  if (state === 'hit') {
    return { bg: '#059669', border: '#A7F3D0', label: 'SPOT ON' };
  }
  if (state === 'close') {
    return { bg: '#D97706', border: '#FDE68A', label: 'CLOSE' };
  }
  return { bg: '#DC2626', border: '#FECACA', label: 'TRY' };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const isStory = url.searchParams.get('format') === 'story';
  const lang: EnabledLanguageCode = normalizeEnabledLanguage(url.searchParams.get('lang')) ?? 'tr';

  const isoDate = parseIsoDate(url.searchParams.get('date')) || istanbulTodayIso();
  const parsedPuzzle = Number(url.searchParams.get('puzzle'));
  const puzzleNum =
    Number.isFinite(parsedPuzzle) && parsedPuzzle > 0
      ? Math.floor(parsedPuzzle)
      : dailyPuzzleNumber(isoDate);

  const rawScore = Number(
    url.searchParams.get('score') ?? url.searchParams.get('intuition') ?? '88'
  );
  const scorePct = Number.isFinite(rawScore)
    ? Math.max(0, Math.min(100, Math.round(rawScore)))
    : 88;
  const rawStreak = Number(url.searchParams.get('streak') ?? '0');
  const streak = Number.isFinite(rawStreak) && rawStreak > 0 ? Math.floor(rawStreak) : 0;

  const tiles = parseTripleTiles(
    url.searchParams.get('results') ?? url.searchParams.get('grid')
  );

  const isTr = lang === 'tr';
  const kicker = isTr ? "GÜNÜN 3'LÜ TAHMİNİ" : 'DAILY TRIPLE GUESS';
  const title = isTr ? `Scrolly Günlük #${puzzleNum}` : `Scrolly Daily #${puzzleNum}`;
  const scoreLabel = isTr ? `Sezgi Skoru` : `Intuition Score`;
  const scoreFormatted = isTr ? `%${scorePct}` : `${scorePct}%`;
  const subtitle = isTr
    ? '3 sayısal tahmin · Cevapsız spoiler-free skor kartı'
    : '3 numeric guesses · Spoiler-free intuition card';
  const ctaText = isTr
    ? 'Bugünün 3 sorusunu çöz → scrolly.live/daily'
    : 'Play today’s 3 guesses → scrolly.live/daily';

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
            background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 52%, #EEF2FF 100%)',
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
              background: '#FFFFFF',
              borderRadius: '36px',
              border: '3px solid #E2E8F0',
              borderTop: '12px solid #4F46E5',
              padding: '64px 56px',
            }}
          >
            {/* Header */}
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
                  background: '#EEF2FF',
                  border: '2px solid #C7D2FE',
                  color: '#4338CA',
                  fontSize: '24px',
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                }}
              >
                {kicker}
              </span>
              {streak > 0 ? (
                <span
                  style={{
                    padding: '12px 24px',
                    borderRadius: '999px',
                    background: '#FEF3C7',
                    border: '2px solid #FDE68A',
                    color: '#92400E',
                    fontSize: '24px',
                    fontWeight: 800,
                  }}
                >
                  {isTr ? `🔥 ${streak} Gün Seri` : `🔥 ${streak}d Streak`}
                </span>
              ) : (
                <span style={{ fontSize: '24px', fontWeight: 700, color: '#64748B' }}>
                  {isoDate}
                </span>
              )}
            </div>

            {/* Center Score & Tiles */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '34px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '56px', fontWeight: 800, color: '#0F172A' }}>{title}</div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '44px 72px',
                  borderRadius: '32px',
                  background: '#F8FAFC',
                  border: '3px solid #E2E8F0',
                  gap: '8px',
                }}
              >
                <span
                  style={{
                    fontSize: '26px',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    color: '#475569',
                  }}
                >
                  {scoreLabel.toUpperCase()}
                </span>
                <span
                  style={{
                    fontSize: '140px',
                    fontWeight: 800,
                    lineHeight: 1.0,
                    color: '#4F46E5',
                  }}
                >
                  {scoreFormatted}
                </span>
              </div>

              {/* 3 Result Tiles */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
                {tiles.map((tile, idx) => {
                  const palette = tileColors(tile);
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '176px',
                        height: '176px',
                        borderRadius: '32px',
                        background: palette.bg,
                        border: `4px solid ${palette.border}`,
                        color: '#FFFFFF',
                        gap: '8px',
                      }}
                    >
                      <span style={{ fontSize: '42px', fontWeight: 800 }}>{`#${idx + 1}`}</span>
                      <span style={{ fontSize: '20px', fontWeight: 800, letterSpacing: '0.06em' }}>
                        {palette.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontSize: '30px', fontWeight: 600, color: '#475569' }}>
                {subtitle}
              </div>
            </div>

            {/* Footer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '22px 32px',
                  borderRadius: '24px',
                  background: '#4F46E5',
                  color: '#FFFFFF',
                  fontSize: '28px',
                  fontWeight: 800,
                }}
              >
                <span>{ctaText}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                  <BrandLogo size={76} id="og-daily-story-logo" title="Scrolly" />
                  <span style={{ fontSize: '32px', fontWeight: 800, color: '#0F172A' }}>
                    Scrolly
                  </span>
                </div>
                <span style={{ fontSize: '24px', fontWeight: 700, color: '#64748B' }}>
                  scrolly.live/daily
                </span>
              </div>
            </div>
          </div>
        </div>
      ),
      {
        width: 1080,
        height: 1920,
        headers: CACHE_HEADERS,
        fallbackKicker: kicker,
        fallbackTitle: title,
        fallbackSubtitle: subtitle,
      }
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
          background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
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
            background: '#FFFFFF',
            borderRadius: '28px',
            border: '2px solid #E2E8F0',
            borderTop: '8px solid #4F46E5',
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
                color: '#4F46E5',
              }}
            >
              {kicker}
            </span>
            <span style={{ fontSize: '22px', fontWeight: 700, color: '#64748B' }}>{isoDate}</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              gap: '32px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '640px' }}>
              <span style={{ fontSize: '54px', fontWeight: 800, lineHeight: 1.1, color: '#0F172A' }}>
                {title}
              </span>
              <span style={{ fontSize: '26px', fontWeight: 600, lineHeight: 1.35, color: '#475569' }}>
                {subtitle}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginTop: '8px' }}>
                {tiles.map((tile, idx) => {
                  const palette = tileColors(tile);
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '74px',
                        height: '74px',
                        borderRadius: '18px',
                        background: palette.bg,
                        color: '#FFFFFF',
                        fontSize: '26px',
                        fontWeight: 800,
                      }}
                    >
                      {`#${idx + 1}`}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '30px 44px',
                borderRadius: '24px',
                background: '#F8FAFC',
                border: '2px solid #E2E8F0',
                gap: '4px',
              }}
            >
              <span style={{ fontSize: '20px', fontWeight: 800, color: '#475569' }}>
                {scoreLabel.toUpperCase()}
              </span>
              <span style={{ fontSize: '84px', fontWeight: 800, lineHeight: 1.0, color: '#4F46E5' }}>
                {scoreFormatted}
              </span>
            </div>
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
              <BrandLogo size={64} id="og-daily-card-logo" title="Scrolly" />
              <span style={{ fontSize: '26px', fontWeight: 800, color: '#0F172A' }}>
                scrolly.live/daily
              </span>
            </div>
            {streak > 0 ? (
              <span
                style={{
                  padding: '10px 20px',
                  borderRadius: '999px',
                  background: '#FEF3C7',
                  border: '2px solid #FDE68A',
                  color: '#92400E',
                  fontSize: '22px',
                  fontWeight: 800,
                }}
              >
                {isTr ? `🔥 ${streak} Gün Seri` : `🔥 ${streak}d Streak`}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: CACHE_HEADERS,
      fallbackKicker: kicker,
      fallbackTitle: title,
      fallbackSubtitle: subtitle,
    }
  );
}
