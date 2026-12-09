'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Users } from 'lucide-react';
import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import { formatValueWithUnit } from '@/lib/formatUnit';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { hashSeedString, mulberry32 } from '@/utils/seededRandom';

export interface GuessBellBucket {
  bucketIndex: number;
  bucketMin: number;
  bucketMax: number;
  count: number;
}

export interface GuessDistributionPayload {
  ok?: boolean;
  slug: string;
  source?: 'postgres' | 'memory' | 'synthetic';
  min: number;
  max: number;
  correctValue: number;
  buckets: GuessBellBucket[];
  totalGuesses: number;
  realGuesses?: number;
  median: number;
  percentileBetterThan?: number | null;
}

interface GuessBellCurveProps {
  slug: string;
  min: number;
  max: number;
  unit?: string;
  userGuess?: number | null;
  correctValue: number;
  lang?: string;
  preloadedDistribution?: GuessDistributionPayload | null;
  skipFetch?: boolean;
  className?: string;
}

interface BellCopy {
  percentile: (pct: number) => string;
  communityTitle: string;
  yourGuess: string;
  medianLabel: string;
  actualLabel: string;
  guessesUnit: string;
}

const BELL_COPY: Record<EnabledLanguageCode, BellCopy> = {
  tr: {
    percentile: (pct) => `Kullanıcıların %${pct}'inden daha isabetlisin`,
    communityTitle: 'Topluluk Tahmin Dağılımı',
    yourGuess: 'Senin tahminin',
    medianLabel: 'Topluluk ortalaması',
    actualLabel: 'Gerçek değer',
    guessesUnit: 'tahmin',
  },
  en: {
    percentile: (pct) => `More accurate than ${pct}% of players`,
    communityTitle: 'Community Guess Distribution',
    yourGuess: 'Your guess',
    medianLabel: 'Median',
    actualLabel: 'Actual',
    guessesUnit: 'guesses',
  },
  es: {
    percentile: (pct) => `Más preciso que el ${pct}% de los jugadores`,
    communityTitle: 'Distribución de la comunidad',
    yourGuess: 'Tu estimación',
    medianLabel: 'Mediana',
    actualLabel: 'Valor real',
    guessesUnit: 'intentos',
  },
  de: {
    percentile: (pct) => `Treffsicherer als ${pct}% der Spieler`,
    communityTitle: 'Community-Verteilung',
    yourGuess: 'Dein Tipp',
    medianLabel: 'Median',
    actualLabel: 'Richtig',
    guessesUnit: 'Tipps',
  },
  fr: {
    percentile: (pct) => `Plus précis que ${pct}% des joueurs`,
    communityTitle: 'Distribution de la communauté',
    yourGuess: 'Votre estimation',
    medianLabel: 'Médiane',
    actualLabel: 'Valeur réelle',
    guessesUnit: 'essais',
  },
  it: {
    percentile: (pct) => `Più preciso del ${pct}% dei giocatori`,
    communityTitle: 'Distribuzione della community',
    yourGuess: 'La tua stima',
    medianLabel: 'Mediana',
    actualLabel: 'Valore reale',
    guessesUnit: 'stime',
  },
  pt: {
    percentile: (pct) => `Mais preciso que ${pct}% dos jogadores`,
    communityTitle: 'Distribuição da comunidade',
    yourGuess: 'Seu palpite',
    medianLabel: 'Mediana',
    actualLabel: 'Valor real',
    guessesUnit: 'palpites',
  },
  ja: {
    percentile: (pct) => `参加者の${pct}%より正確な予測です`,
    communityTitle: 'みんなの予測分布',
    yourGuess: 'あなたの予測',
    medianLabel: '中央値',
    actualLabel: '正解',
    guessesUnit: '件',
  },
  ko: {
    percentile: (pct) => `전체 참여자의 ${pct}%보다 정확해요`,
    communityTitle: '커뮤니티 예측 분포',
    yourGuess: '내 예측',
    medianLabel: '중앙값',
    actualLabel: '실제 값',
    guessesUnit: '명',
  },
  ar: {
    percentile: (pct) => `أدق من ${pct}% من اللاعبين`,
    communityTitle: 'توزيع تخمينات المجتمع',
    yourGuess: 'تخمينك',
    medianLabel: 'الوسيط',
    actualLabel: 'القيمة الحقيقية',
    guessesUnit: 'تخمين',
  },
  ru: {
    percentile: (pct) => `Точнее, чем у ${pct}% игроков`,
    communityTitle: 'Распределение ответов',
    yourGuess: 'Ваш ответ',
    medianLabel: 'Медиана',
    actualLabel: 'Точное значение',
    guessesUnit: 'ответов',
  },
  zh: {
    percentile: (pct) => `比 ${pct}% 的玩家更准确`,
    communityTitle: '社区猜测分布',
    yourGuess: '你的猜测',
    medianLabel: '中位数',
    actualLabel: '真实值',
    guessesUnit: '次猜测',
  },
};

function buildLocalFallbackDistribution(
  slug: string,
  min: number,
  max: number,
  correctValue: number
): GuessDistributionPayload {
  const bucketCount = 12;
  const safeMax = max > min ? max : min + 100;
  const span = safeMax - min;
  const rng = mulberry32(hashSeedString(`dist:${slug}`));
  const mid = (min + safeMax) / 2;
  const mu = mid + (correctValue - mid) * (0.35 + rng() * 0.4);
  const sigma = Math.max(span * 0.16, span * (0.17 + rng() * 0.08));
  const targetTotal = 54 + Math.floor(rng() * 68);
  const step = span / bucketCount;
  const rawWeights: number[] = [];
  let sumWeights = 0;

  for (let i = 0; i < bucketCount; i += 1) {
    const center = min + ((i + 0.5) / bucketCount) * span;
    const z = (center - mu) / sigma;
    const gaussian = Math.exp(-0.5 * z * z);
    const jitter = 0.88 + rng() * 0.24;
    const w = Math.max(0.03, gaussian * jitter);
    rawWeights.push(w);
    sumWeights += w;
  }

  const buckets: GuessBellBucket[] = [];
  let total = 0;

  for (let i = 0; i < bucketCount; i += 1) {
    const bMin = min + i * step;
    const bMax = i === bucketCount - 1 ? safeMax : min + (i + 1) * step;
    const count = Math.max(1, Math.round((rawWeights[i] / sumWeights) * targetTotal));
    total += count;
    buckets.push({
      bucketIndex: i,
      bucketMin: Number(bMin.toFixed(4)),
      bucketMax: Number(bMax.toFixed(4)),
      count,
    });
  }

  let running = 0;
  let median = mid;
  for (const b of buckets) {
    if (running + b.count >= total / 2) {
      const ratio = b.count > 0 ? (total / 2 - running) / b.count : 0.5;
      median = Number((b.bucketMin + (b.bucketMax - b.bucketMin) * ratio).toFixed(2));
      break;
    }
    running += b.count;
  }

  return {
    slug,
    source: 'synthetic',
    min,
    max: safeMax,
    correctValue,
    buckets,
    totalGuesses: total,
    median,
  };
}

function computeClientPercentile(
  buckets: GuessBellBucket[],
  userGuess: number,
  correctValue: number
): number {
  const total = buckets.reduce((acc, b) => acc + Math.max(0, b.count), 0);
  if (total <= 0) return 50;
  const userErr = Math.abs(userGuess - correctValue);
  let betterCount = 0;
  for (const b of buckets) {
    const count = Math.max(0, b.count);
    if (count === 0) continue;
    const mid = (b.bucketMin + b.bucketMax) / 2;
    const err = Math.abs(mid - correctValue);
    if (err > userErr) betterCount += count;
    else if (Math.abs(err - userErr) < 1e-6) betterCount += count * 0.5;
  }
  return Math.max(1, Math.min(99, Math.round((betterCount / total) * 100)));
}

function catmullRomSpline(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return path;
}

const SVG_W = 320;
const SVG_H = 60;
const PAD_X = 14;
const PAD_TOP = 8;
const BASELINE_Y = 44;

export default function GuessBellCurve({
  slug,
  min,
  max,
  unit,
  userGuess = null,
  correctValue,
  lang = 'tr',
  preloadedDistribution = null,
  skipFetch = false,
  className = '',
}: GuessBellCurveProps) {
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const reduced = useReducedMotion() === true;
  const code = normalizeEnabledLanguage(lang) ?? 'tr';
  const copy = BELL_COPY[code] ?? BELL_COPY.en;
  const unitLang = code === 'en' ? 'en' : 'tr';

  const fallbackDist = useMemo(
    () => buildLocalFallbackDistribution(slug, min, max, correctValue),
    [slug, min, max, correctValue]
  );

  const [fetchedDist, setFetchedDist] = useState<GuessDistributionPayload | null>(null);

  useEffect(() => {
    if (preloadedDistribution) {
      setFetchedDist(preloadedDistribution);
      return;
    }
    if (skipFetch) {
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      slug,
      min: String(min),
      max: String(max > min ? max : min + 100),
      correctValue: String(correctValue),
    });
    if (typeof userGuess === 'number' && Number.isFinite(userGuess)) {
      params.set('userGuess', String(userGuess));
    }

    clientFetch(`/api/facts/guess-distribution?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
      timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as GuessDistributionPayload;
        if (json?.buckets && Array.isArray(json.buckets) && json.buckets.length > 0) {
          setFetchedDist(json);
        }
      })
      .catch(() => {
        // Keep deterministic local bell curve offline
      });

    return () => controller.abort();
  }, [slug, min, max, correctValue, userGuess, preloadedDistribution, skipFetch]);

  const distribution = preloadedDistribution ?? fetchedDist ?? fallbackDist;
  const safeMin = distribution.min;
  const safeMax = distribution.max > safeMin ? distribution.max : safeMin + 100;
  const span = safeMax - safeMin;

  const valueToX = (val: number): number => {
    const clamped = Math.min(safeMax, Math.max(safeMin, val));
    return PAD_X + ((clamped - safeMin) / span) * (SVG_W - PAD_X * 2);
  };

  const { curvePath, areaPath, points } = useMemo(() => {
    const buckets = distribution.buckets;
    const maxCount = Math.max(1, ...buckets.map((b) => Math.max(0, b.count)));
    const plotHeight = BASELINE_Y - PAD_TOP;
    const pts: Array<{ x: number; y: number }> = [{ x: PAD_X, y: BASELINE_Y }];

    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i];
      const mid = (b.bucketMin + b.bucketMax) / 2;
      const x = PAD_X + ((mid - safeMin) / span) * (SVG_W - PAD_X * 2);
      const y = BASELINE_Y - (Math.max(0, b.count) / maxCount) * plotHeight;
      pts.push({ x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) });
    }
    pts.push({ x: SVG_W - PAD_X, y: BASELINE_Y });

    const line = catmullRomSpline(pts);
    const area = `${line} L ${(SVG_W - PAD_X).toFixed(2)} ${BASELINE_Y} L ${PAD_X.toFixed(2)} ${BASELINE_Y} Z`;
    return { curvePath: line, areaPath: area, points: pts };
  }, [distribution.buckets, safeMin, span]);

  const sampleYAtX = (targetX: number): number => {
    if (points.length === 0) return BASELINE_Y;
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if (targetX >= a.x && targetX <= b.x) {
        const t = b.x > a.x ? (targetX - a.x) / (b.x - a.x) : 0;
        return a.y + (b.y - a.y) * t;
      }
    }
    return BASELINE_Y - 12;
  };

  const medianX = valueToX(distribution.median);
  const medianY = sampleYAtX(medianX);
  const actualX = valueToX(correctValue);
  const actualY = sampleYAtX(actualX);
  const hasUserGuess = typeof userGuess === 'number' && Number.isFinite(userGuess);
  const userX = hasUserGuess ? valueToX(userGuess as number) : null;
  const userY = userX !== null ? sampleYAtX(userX) : null;

  const percentile = hasUserGuess
    ? typeof distribution.percentileBetterThan === 'number'
      ? distribution.percentileBetterThan
      : computeClientPercentile(distribution.buckets, userGuess as number, correctValue)
    : null;

  const formattedMedian = formatValueWithUnit(distribution.median, unit, unitLang);
  const formattedActual = formatValueWithUnit(correctValue, unit, unitLang);
  const formattedUser = hasUserGuess
    ? formatValueWithUnit(userGuess as number, unit, unitLang)
    : null;

  return (
    <motion.div
      data-testid="guess-bell-curve"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.15 : 0.28 }}
      className={`mt-1 rounded-xl border border-cik-line bg-cik-bg-elevated p-1.5 text-cik-text shadow-sm ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="cik-caption-1 text-cik-text-2">{copy.communityTitle}</span>
        <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 rounded-pill bg-cik-surface-2 px-2 py-0.5 text-cik-text-2">
          <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            {distribution.totalGuesses} {copy.guessesUnit}
          </span>
        </span>
      </div>

      {percentile !== null && (
        <p
          data-testid="guess-bell-percentile"
          className="cik-footnote mt-0.5 inline-flex items-center rounded-pill bg-cik-butter px-2 py-0.5 text-cik-butter-text"
        >
          {copy.percentile(percentile)}
        </p>
      )}

      <div className="mt-0.5 w-full">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="block h-auto w-full overflow-visible"
          role="img"
          aria-label={copy.communityTitle}
        >
          <defs>
            <linearGradient id={`bell-fill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--cik-cta)" stopOpacity="0.34" />
              <stop offset="100%" stopColor="var(--cik-mint-text)" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* Baseline axis */}
          <line
            x1={PAD_X}
            y1={BASELINE_Y}
            x2={SVG_W - PAD_X}
            y2={BASELINE_Y}
            stroke="var(--cik-line)"
            strokeWidth={1.25}
          />

          {/* Shaded bell distribution area + smooth curve */}
          <path d={areaPath} fill={`url(#bell-fill-${gradId})`} />
          <path
            d={curvePath}
            fill="none"
            stroke="var(--cik-cta)"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Community median vertical pin */}
          <line
            x1={medianX}
            y1={medianY}
            x2={medianX}
            y2={BASELINE_Y}
            stroke="var(--cik-text-2)"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
          <circle
            cx={medianX}
            cy={medianY}
            r={3.5}
            fill="var(--cik-bg-elevated)"
            stroke="var(--cik-text-2)"
            strokeWidth={1.75}
          />

          {/* True value vertical pin */}
          <line
            x1={actualX}
            y1={Math.min(actualY, BASELINE_Y - 14)}
            x2={actualX}
            y2={BASELINE_Y}
            stroke="var(--cik-mint-text)"
            strokeWidth={2}
          />
          <circle
            cx={actualX}
            cy={actualY}
            r={4.25}
            fill="var(--cik-mint)"
            stroke="var(--cik-mint-text)"
            strokeWidth={1.75}
          />

          {/* User's guess pin */}
          {userX !== null && userY !== null && (
            <g data-testid="guess-bell-user-pin">
              <line
                x1={userX}
                y1={Math.max(8, userY - 6)}
                x2={userX}
                y2={BASELINE_Y}
                stroke="var(--cik-cta)"
                strokeWidth={2.25}
              />
              <circle
                cx={userX}
                cy={userY}
                r={5.5}
                fill="var(--cik-cta)"
                stroke="var(--cik-bg-elevated)"
                strokeWidth={2}
              />
            </g>
          )}

          {/* Min & Max axis labels */}
          <text
            x={PAD_X}
            y={SVG_H - 4}
            fontSize={10}
            fontWeight={700}
            fill="var(--cik-text-3)"
          >
            {formatValueWithUnit(safeMin, unit, unitLang)}
          </text>
          <text
            x={SVG_W - PAD_X}
            y={SVG_H - 4}
            textAnchor="end"
            fontSize={10}
            fontWeight={700}
            fill="var(--cik-text-3)"
          >
            {formatValueWithUnit(safeMax, unit, unitLang)}
          </text>
        </svg>
      </div>

      {/* Compact legend */}
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-t border-cik-line pt-1">
        {formattedUser && (
          <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 text-cik-text">
            <span className="h-2 w-2 shrink-0 rounded-full bg-cik-cta" aria-hidden="true" />
            <span>
              {copy.yourGuess}: <strong className="whitespace-nowrap">{formattedUser}</strong>
            </span>
          </span>
        )}
        <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 text-cik-text-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full border border-cik-text-2 bg-cik-bg-elevated"
            aria-hidden="true"
          />
          <span>
            {copy.medianLabel}: <strong className="whitespace-nowrap">{formattedMedian}</strong>
          </span>
        </span>
        <span className="cik-caption-2 cik-tabular inline-flex items-center gap-1 text-cik-mint-text">
          <span
            className="h-2 w-2 shrink-0 rounded-full border border-cik-mint-text bg-cik-mint"
            aria-hidden="true"
          />
          <span>
            {copy.actualLabel}: <strong className="whitespace-nowrap">{formattedActual}</strong>
          </span>
        </span>
      </div>
    </motion.div>
  );
}
