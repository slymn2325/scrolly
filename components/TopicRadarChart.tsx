'use client';

import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Compass, Sparkles, Target } from 'lucide-react';
import { type CategoryId, getCategoryMeta, type Language, translations } from '@/i18n/translations';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import type { FactCard } from '@/types/fact';
import { UI_ICON_PATHS } from '@/utils/icons8Assets';
import {
  getTopCategory,
  normalizeCategoryAccuracy,
  type UserMemoryState,
} from '@/utils/userMemory';

interface TopicRadarChartProps {
  lang: Language;
  memory: UserMemoryState;
  allFacts: FactCard[];
  onExploreCategory: (category: CategoryId) => void;
  onButtonPop: () => void;
}

const DEFAULT_CORE_AXES: CategoryId[] = [
  'space',
  'nature',
  'science',
  'statistics',
  'history',
  'records',
  'human_body',
];

const ALL_CATEGORY_ORDER: CategoryId[] = [
  'space',
  'nature',
  'science',
  'statistics',
  'history',
  'records',
  'human_body',
  'psychology',
  'tech_ai',
  'economics',
  'art_design',
  'philosophy',
  'food_science',
  'geography',
  'mythology',
  'etymology',
  'everyday_physics',
];

const SHORT_TABLE_LABELS: Record<CategoryId, { tr: string; en: string }> = {
  space: { tr: 'Uzay', en: 'Space' },
  nature: { tr: 'Doğa', en: 'Nature' },
  science: { tr: 'Bilim', en: 'Sci' },
  statistics: { tr: 'İstat.', en: 'Stats' },
  history: { tr: 'Tarih', en: 'Hist' },
  records: { tr: 'Rekor', en: 'Recs' },
  human_body: { tr: 'Vücut', en: 'Body' },
  psychology: { tr: 'Psiko.', en: 'Psych' },
  tech_ai: { tr: 'YZ', en: 'AI' },
  economics: { tr: 'Ekono.', en: 'Econ' },
  art_design: { tr: 'Sanat', en: 'Art' },
  philosophy: { tr: 'Felsefe', en: 'Phil' },
  food_science: { tr: 'Gıda', en: 'Food' },
  geography: { tr: 'Coğr.', en: 'Geo' },
  mythology: { tr: 'Mit.', en: 'Myth' },
  etymology: { tr: 'Etim.', en: 'Etym' },
  everyday_physics: { tr: 'Fizik', en: 'Phys' },
};

const COMMUNITY_TARGET_ACCURACY: Record<CategoryId, number> = {
  space: 68,
  nature: 74,
  science: 64,
  statistics: 62,
  history: 70,
  records: 66,
  human_body: 72,
  psychology: 69,
  tech_ai: 67,
  economics: 63,
  art_design: 71,
  philosophy: 65,
  food_science: 73,
  geography: 70,
  mythology: 68,
  etymology: 64,
  everyday_physics: 67,
};

const SVG_WIDTH = 480;
const SVG_HEIGHT = 400;
const CENTER_X = 240;
const CENTER_Y = 200;
const RADAR_RADIUS = 128;
const GRID_LEVELS = [20, 40, 60, 80, 100] as const;

function polarCoords(
  index: number,
  totalAxes: number,
  radius: number
): { x: number; y: number; angleRad: number } {
  const safeTotal = Math.max(3, totalAxes);
  const angleStep = 360 / safeTotal;
  const angleDeg = -90 + index * angleStep;
  const angleRad = (angleDeg * Math.PI) / 180;
  return {
    x: Number((Math.cos(angleRad) * radius).toFixed(2)),
    y: Number((Math.sin(angleRad) * radius).toFixed(2)),
    angleRad,
  };
}

function getAxisPoint(index: number, totalAxes: number, pct: number): { x: number; y: number } {
  const normalizedRadius = Math.max(0.06, Math.min(1, pct / 100)) * RADAR_RADIUS;
  const { x, y } = polarCoords(index, totalAxes, normalizedRadius);
  return { x, y };
}

function getRingPoint(
  index: number,
  totalAxes: number,
  levelPct: number
): { x: number; y: number } {
  const r = (levelPct / 100) * RADAR_RADIUS;
  const { x, y } = polarCoords(index, totalAxes, r);
  return { x, y };
}

interface AxisStat {
  id: CategoryId;
  total: number;
  seen: number;
  liked: number;
  discoveryPct: number;
  accuracyDisplayPct: number;
  hasPersonalAccuracy: boolean;
  accuracyAttempts: number;
  hasBadge: boolean;
}

interface RadarCopy {
  intuitionTitle: string;
  intuitionSubtitle: string;
  calibratedGuesses: (count: number) => string;
  noGuessesYet: string;
  tierSharp: string;
  tierCalibrated: string;
  tierWarming: string;
  tierReady: string;
  modeActive: string;
  modeAll: string;
  attemptsShort: (count: number) => string;
  tooltipHint: string;
}

function getRadarCopy(code: EnabledLanguageCode): RadarCopy {
  if (code === 'tr') {
    return {
      intuitionTitle: 'Sayısal Sezgi Skoru',
      intuitionSubtitle: 'Tüm tahmin kategorilerindeki ağırlıklı kalibrasyon ortalaman',
      calibratedGuesses: (count) => `${count} tahmin kalibre edildi`,
      noGuessesYet: 'Henüz tahmin kilitlenmedi · Topluluk hedefi gösteriliyor',
      tierSharp: 'Keskin Sezgi',
      tierCalibrated: 'İyi Kalibre',
      tierWarming: 'Kalibre Oluyor',
      tierReady: 'Keşfe Hazır',
      modeActive: 'Aktif',
      modeAll: 'Tümü (17)',
      attemptsShort: (count) => `${count} tahmin`,
      tooltipHint: 'Detay için bir kategoriye dokun veya üzerine gel',
    };
  }
  return {
    intuitionTitle: 'Numerical Intuition Score',
    intuitionSubtitle: 'Weighted calibration accuracy across all guess categories',
    calibratedGuesses: (count) => `${count} calibrated guesses`,
    noGuessesYet: 'No guesses locked yet · Showing community targets',
    tierSharp: 'Sharp Intuition',
    tierCalibrated: 'Well Calibrated',
    tierWarming: 'Calibrating',
    tierReady: 'Ready to Calibrate',
    modeActive: 'Active',
    modeAll: 'All (17)',
    attemptsShort: (count) => `${count} guesses`,
    tooltipHint: 'Hover or tap any category node for details',
  };
}

export default function TopicRadarChart({
  lang,
  memory,
  allFacts,
  onExploreCategory,
  onButtonPop,
}: TopicRadarChartProps) {
  const safeLang: Language = lang === 'en' ? 'en' : 'tr';
  const langCode = normalizeEnabledLanguage(lang) ?? safeLang;
  const t = translations[safeLang];
  const radarCopy = getRadarCopy(langCode);
  const reduced = useReducedMotion() === true;

  const [showAllCategories, setShowAllCategories] = useState(false);

  const statsByCategory = useMemo(() => {
    const normalizedAccuracy = normalizeCategoryAccuracy(memory.categoryAccuracy);
    const map = {} as Record<CategoryId, AxisStat>;

    for (const catId of ALL_CATEGORY_ORDER) {
      const factsInCat = allFacts.filter((f) => f.category === catId);
      const total = Math.max(1, factsInCat.length);
      const seen = factsInCat.filter((f) => memory.seenIds.includes(f.id)).length;
      const liked = factsInCat.filter((f) => memory.favoriteIds.includes(f.id)).length;
      const discoveryPct = Math.min(100, Math.round((seen / total) * 100));

      const accStat = normalizedAccuracy[catId];
      const hasPersonalAccuracy = Boolean(accStat && accStat.attempts > 0);
      const accuracyDisplayPct = hasPersonalAccuracy
        ? Math.min(100, Math.max(0, Math.round(accStat.totalPct / accStat.attempts)))
        : COMMUNITY_TARGET_ACCURACY[catId];

      map[catId] = {
        id: catId,
        total,
        seen,
        liked,
        discoveryPct,
        accuracyDisplayPct,
        hasPersonalAccuracy,
        accuracyAttempts: accStat?.attempts ?? 0,
        hasBadge: memory.badges.includes(catId),
      };
    }

    return map;
  }, [allFacts, memory.badges, memory.categoryAccuracy, memory.favoriteIds, memory.seenIds]);

  const activeAxes = useMemo<CategoryId[]>(() => {
    if (showAllCategories) {
      return [...ALL_CATEGORY_ORDER];
    }

    const chosen: CategoryId[] = [];
    const seenSet = new Set<CategoryId>();

    // 1. Always include categories with active personal guesses in categoryAccuracy
    const accuracyActive = ALL_CATEGORY_ORDER.filter(
      (catId) => statsByCategory[catId].hasPersonalAccuracy
    ).sort(
      (a, b) =>
        statsByCategory[b].accuracyAttempts - statsByCategory[a].accuracyAttempts ||
        statsByCategory[b].accuracyDisplayPct - statsByCategory[a].accuracyDisplayPct
    );
    for (const catId of accuracyActive) {
      if (!seenSet.has(catId)) {
        chosen.push(catId);
        seenSet.add(catId);
      }
    }

    // 2. Include categories with seen cards or affinity weights
    const discoveryActive = ALL_CATEGORY_ORDER.filter(
      (catId) =>
        !seenSet.has(catId) &&
        (statsByCategory[catId].seen > 0 || (memory.categoryWeights[catId] ?? 0) > 0)
    ).sort(
      (a, b) =>
        (memory.categoryWeights[b] ?? 0) +
        statsByCategory[b].seen -
        ((memory.categoryWeights[a] ?? 0) + statsByCategory[a].seen)
    );
    for (const catId of discoveryActive) {
      if (chosen.length >= 12) break;
      chosen.push(catId);
      seenSet.add(catId);
    }

    // 3. Pad up to 7 core axes so polygon always looks balanced
    for (const catId of DEFAULT_CORE_AXES) {
      if (chosen.length >= 7) break;
      if (!seenSet.has(catId)) {
        chosen.push(catId);
        seenSet.add(catId);
      }
    }

    return chosen;
  }, [memory.categoryWeights, showAllCategories, statsByCategory]);

  const defaultCategory = useMemo<CategoryId>(() => {
    const top = getTopCategory(memory.categoryWeights);
    if (top && activeAxes.includes(top)) return top;
    return activeAxes[0] ?? 'space';
  }, [activeAxes, memory.categoryWeights]);

  const [selectedId, setSelectedId] = useState<CategoryId>(defaultCategory);
  const [hoveredId, setHoveredId] = useState<CategoryId | null>(null);

  const effectiveSelectedId = activeAxes.includes(selectedId)
    ? selectedId
    : (activeAxes[0] ?? 'space');
  const tooltipCatId = hoveredId && activeAxes.includes(hoveredId) ? hoveredId : null;

  const {
    avgDiscoveryPct,
    avgAccuracyPct,
    hasAnyPersonalAccuracy,
    intuitionScore,
    totalAccuracyAttempts,
  } = useMemo(() => {
    let discSum = 0;
    let accSum = 0;
    let weightedAccSum = 0;
    let totalAttempts = 0;
    const normalizedAcc = normalizeCategoryAccuracy(memory.categoryAccuracy);

    for (const catId of ALL_CATEGORY_ORDER) {
      const stat = normalizedAcc[catId];
      if (stat && stat.attempts > 0) {
        totalAttempts += stat.attempts;
        weightedAccSum += stat.totalPct;
      }
    }

    for (const catId of activeAxes) {
      const s = statsByCategory[catId];
      discSum += s.discoveryPct;
      accSum += s.accuracyDisplayPct;
    }

    const hasPersonal = totalAttempts > 0;
    const score = hasPersonal
      ? Math.min(100, Math.max(0, Math.round(weightedAccSum / totalAttempts)))
      : 0;

    return {
      avgDiscoveryPct: Math.round(discSum / Math.max(1, activeAxes.length)),
      avgAccuracyPct: Math.round(accSum / Math.max(1, activeAxes.length)),
      hasAnyPersonalAccuracy: hasPersonal,
      intuitionScore: score,
      totalAccuracyAttempts: totalAttempts,
    };
  }, [activeAxes, memory.categoryAccuracy, statsByCategory]);

  const blueVertices = useMemo(
    () =>
      activeAxes.map((catId, idx) =>
        getAxisPoint(idx, activeAxes.length, statsByCategory[catId].discoveryPct)
      ),
    [activeAxes, statsByCategory]
  );

  const pinkVertices = useMemo(
    () =>
      activeAxes.map((catId, idx) =>
        getAxisPoint(idx, activeAxes.length, statsByCategory[catId].accuracyDisplayPct)
      ),
    [activeAxes, statsByCategory]
  );

  const bluePolygonPoints = blueVertices.map((p) => `${p.x},${p.y}`).join(' ');
  const pinkPolygonPoints = pinkVertices.map((p) => `${p.x},${p.y}`).join(' ');

  const selectedMeta = getCategoryMeta(effectiveSelectedId);
  const selectedStats = statsByCategory[effectiveSelectedId];
  const tooltipMeta = tooltipCatId ? getCategoryMeta(tooltipCatId) : null;
  const tooltipStats = tooltipCatId ? statsByCategory[tooltipCatId] : null;

  const handleSelectAxis = (catId: CategoryId) => {
    onButtonPop();
    setSelectedId(catId);
    setHoveredId(catId);
  };

  const formattedDiscoverySummary =
    safeLang === 'tr'
      ? `${selectedStats.seen}/${selectedStats.total} ${t.constellationSeenLabel} • %${selectedStats.discoveryPct}`
      : `${selectedStats.seen}/${selectedStats.total} ${t.constellationSeenLabel} • ${selectedStats.discoveryPct}%`;

  const formattedAccuracySummary =
    safeLang === 'tr'
      ? `${selectedStats.hasPersonalAccuracy ? t.radarPersonalAccuracyBadge : t.radarTargetBadge}: %${selectedStats.accuracyDisplayPct}`
      : `${selectedStats.hasPersonalAccuracy ? t.radarPersonalAccuracyBadge : t.radarTargetBadge}: ${selectedStats.accuracyDisplayPct}%`;

  const gaugeRadius = 24;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeProgress = hasAnyPersonalAccuracy
    ? Math.max(0.05, Math.min(1, intuitionScore / 100))
    : 0.12;
  const gaugeOffset = gaugeCircumference * (1 - gaugeProgress);

  const tierBadge = !hasAnyPersonalAccuracy
    ? { label: radarCopy.tierReady, cls: 'bg-cik-surface-2 text-cik-text-2' }
    : intuitionScore >= 85
      ? { label: radarCopy.tierSharp, cls: 'bg-cik-mint text-cik-mint-text' }
      : intuitionScore >= 65
        ? { label: radarCopy.tierCalibrated, cls: 'bg-cik-butter text-cik-butter-text' }
        : {
            label: radarCopy.tierWarming,
            cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
          };

  const activeCategoryCount = useMemo(
    () => ALL_CATEGORY_ORDER.filter((id) => statsByCategory[id].hasPersonalAccuracy).length,
    [statsByCategory]
  );

  return (
    <div data-testid="topic-constellation" className="space-y-4 overflow-x-hidden">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="cik-headline flex items-center gap-2 text-cik-text">
            <Target className="h-5 w-5 text-cik-cta" aria-hidden="true" />
            <span>{t.constellationTitle}</span>
          </h3>
          <p className="cik-footnote mt-1 text-cik-text-2">{t.constellationSubtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            onButtonPop();
            setShowAllCategories((prev) => !prev);
          }}
          data-testid="radar-axis-mode-toggle"
          className="cik-caption-1 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 py-1 text-cik-text-2 transition hover:border-cik-cta hover:text-cik-text"
        >
          <span>
            {showAllCategories
              ? `${radarCopy.modeActive} (${Math.max(7, activeCategoryCount)})`
              : radarCopy.modeAll}
          </span>
        </button>
      </div>

      {/* Overall Numerical Intuition Score Gauge & Badge */}
      <div
        data-testid="intuition-score-gauge"
        className="flex items-center justify-between gap-3 rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
            <svg viewBox="0 0 60 60" className="h-16 w-16 -rotate-90" aria-hidden="true">
              <circle
                cx={30}
                cy={30}
                r={gaugeRadius}
                fill="none"
                stroke="var(--cik-line)"
                strokeWidth={5.5}
              />
              <motion.circle
                cx={30}
                cy={30}
                r={gaugeRadius}
                fill="none"
                stroke={hasAnyPersonalAccuracy ? 'var(--cik-cta)' : 'var(--cik-text-3)'}
                strokeWidth={5.5}
                strokeLinecap="round"
                strokeDasharray={gaugeCircumference}
                initial={false}
                animate={{ strokeDashoffset: gaugeOffset }}
                transition={{ duration: reduced ? 0.1 : 0.45, ease: 'easeOut' }}
              />
            </svg>
            <span
              data-testid="intuition-score-value"
              className={`cik-tabular absolute font-bold leading-none tracking-tight text-cik-text ${
                hasAnyPersonalAccuracy && intuitionScore >= 100 ? 'text-[13px]' : 'text-[15px]'
              }`}
            >
              {hasAnyPersonalAccuracy
                ? safeLang === 'tr'
                  ? `%${intuitionScore}`
                  : `${intuitionScore}%`
                : '--'}
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="cik-headline text-cik-text">{radarCopy.intuitionTitle}</span>
              <span
                data-testid="intuition-tier-badge"
                className={`cik-caption-2 inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 ${tierBadge.cls}`}
              >
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{tierBadge.label}</span>
              </span>
            </div>
            <p className="cik-caption-1 mt-1 text-cik-text-2">
              {hasAnyPersonalAccuracy
                ? radarCopy.calibratedGuesses(totalAccuracyAttempts)
                : radarCopy.noGuessesYet}
            </p>
          </div>
        </div>
      </div>

      {/* DataMB Style Card: Percentile Comparison Header + Dynamic N-Axis Curiosity Radar SVG */}
      <div className="overflow-x-hidden rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
        {/* 1. Compact DataMB Comparison Tile Grid */}
        <div
          data-testid="radar-percentile-table"
          className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-2.5 py-2.5"
        >
          {/* Legend + Always-Visible ORT. Summary Bar */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-cik-line pb-2">
            <div className="flex flex-wrap items-center gap-2.5 text-left">
              <span className="cik-caption-2 font-semibold text-cik-text-3">
                {hasAnyPersonalAccuracy ? 'LIVE' : 'DATA'}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cik-text">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-cik-cta" />
                <span>{t.radarDiscoveryRow}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cik-text-2">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                <span>{t.radarAccuracyRow}</span>
              </span>
            </div>
            <span
              data-testid="radar-avg-summary"
              className="inline-flex items-center gap-1 rounded-lg border border-cik-line bg-cik-surface px-2 py-0.5 text-[11px] font-semibold tabular-nums text-cik-cta"
            >
              <span>{t.radarAvgCol}</span>
              <span>
                {avgDiscoveryPct}% / {avgAccuracyPct}%
              </span>
            </span>
          </div>

          {/* Responsive Category Tiles */}
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {activeAxes.map((catId) => {
              const meta = getCategoryMeta(catId);
              const stat = statsByCategory[catId];
              const isSelected = effectiveSelectedId === catId;
              return (
                <button
                  key={`tile-${catId}`}
                  type="button"
                  onClick={() => handleSelectAxis(catId)}
                  onMouseEnter={() => setHoveredId(catId)}
                  onMouseLeave={() => setHoveredId(null)}
                  data-testid={`radar-table-col-${catId}`}
                  aria-label={meta.label[langCode] ?? meta.label[safeLang]}
                  className={`flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg border px-1.5 py-1.5 text-center transition-colors ${
                    isSelected
                      ? 'border-cik-cta bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                      : 'border-transparent bg-cik-surface text-cik-text-2 hover:border-cik-line hover:text-cik-text'
                  }`}
                >
                  <span className="flex w-full min-w-0 items-center justify-center gap-1">
                    <img
                      src={meta.iconPath}
                      alt=""
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 object-contain"
                    />
                    <span
                      className={`cik-caption-2 truncate font-medium leading-none ${
                        isSelected ? 'text-indigo-700 dark:text-indigo-200' : 'text-cik-text'
                      }`}
                    >
                      {SHORT_TABLE_LABELS[catId][safeLang]}
                    </span>
                  </span>
                  <span className="mt-1 flex items-center justify-center gap-1 text-[11px] font-semibold tabular-nums leading-none">
                    <span
                      className={
                        isSelected ? 'text-indigo-700 dark:text-indigo-200' : 'text-cik-cta'
                      }
                    >
                      {stat.discoveryPct}%
                    </span>
                    <span aria-hidden="true" className="text-cik-text-3">
                      ·
                    </span>
                    <span
                      className={
                        isSelected
                          ? 'text-emerald-700 dark:text-emerald-200'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {stat.accuracyDisplayPct}%
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Interactive Dynamic N-Axis Curiosity Radar SVG */}
        <div className="relative mt-2 mb-3 w-full">
          {/* Hover / Tap Tooltip Pill */}
          <div className="mb-1 flex min-h-8 items-center justify-center">
            {tooltipMeta && tooltipStats ? (
              <div
                role="status"
                data-testid="radar-hover-tooltip"
                className="cik-caption-1 inline-flex flex-wrap items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-bg-elevated px-3 py-1 text-cik-text shadow-e1"
              >
                <img
                  src={tooltipMeta.iconPath}
                  alt=""
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 object-contain"
                />
                <span className="font-bold">
                  {tooltipMeta.label[langCode] ?? tooltipMeta.label[safeLang]}
                </span>
                <span className="text-cik-cta cik-tabular">
                  {t.constellationSeenLabel} {tooltipStats.discoveryPct}%
                </span>
                <span className="text-cik-text-2 cik-tabular">
                  •{' '}
                  {safeLang === 'tr'
                    ? `%${tooltipStats.accuracyDisplayPct}`
                    : `${tooltipStats.accuracyDisplayPct}%`}
                  {tooltipStats.hasPersonalAccuracy
                    ? ` (${radarCopy.attemptsShort(tooltipStats.accuracyAttempts)})`
                    : ''}
                </span>
              </div>
            ) : (
              <span className="cik-caption-2 text-cik-text-3">{radarCopy.tooltipHint}</span>
            )}
          </div>

          <div className="w-full overflow-x-auto overscroll-x-contain">
            <div
              data-testid="topic-radar-svg-wrap"
              className="relative mx-auto aspect-[480/400] w-full min-w-[300px] max-w-[min(100%,520px)] overflow-visible pb-2"
            >
              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                className="block h-auto w-full max-w-full"
                role="img"
                aria-label={t.constellationTitle}
              >
                <g transform={`translate(${CENTER_X}, ${CENTER_Y})`}>
                  {/* Concentric Rings */}
                  {GRID_LEVELS.map((level) => {
                    const ringPts = activeAxes
                      .map((_, idx) => getRingPoint(idx, activeAxes.length, level))
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ');
                    return (
                      <polygon
                        key={`ring-${level}`}
                        points={ringPts}
                        fill="none"
                        stroke="var(--cik-line)"
                        strokeWidth={1}
                      />
                    );
                  })}

                  {/* Radial Axis Lines */}
                  {activeAxes.map((catId, idx) => {
                    const end = getRingPoint(idx, activeAxes.length, 100);
                    const isSelected = effectiveSelectedId === catId;
                    return (
                      <line
                        key={`axis-line-${catId}`}
                        x1={0}
                        y1={0}
                        x2={end.x}
                        y2={end.y}
                        stroke={isSelected ? 'var(--cik-cta)' : 'var(--cik-line)'}
                        strokeWidth={isSelected ? 1.75 : 1}
                      />
                    );
                  })}

                  {/* Ring Percentage Ticks along Top Axis */}
                  {GRID_LEVELS.map((level) => {
                    const pos = getRingPoint(0, activeAxes.length, level);
                    return (
                      <text
                        key={`tick-${level}`}
                        x={pos.x + 3.5}
                        y={pos.y + 3}
                        fontSize={10}
                        fontWeight={700}
                        fill="var(--cik-text-3)"
                        className="pointer-events-none select-none"
                      >
                        {level}
                      </text>
                    );
                  })}

                  {/* Animated Dual-Layer Polygons + Data Vertices */}
                  <motion.g
                    initial={reduced ? { opacity: 0 } : { scale: 0.14, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={
                      reduced ? { duration: 0.15 } : { type: 'spring', stiffness: 220, damping: 22 }
                    }
                  >
                    {/* Accuracy Layer (Emerald) */}
                    <motion.polygon
                      initial={false}
                      animate={{ points: pinkPolygonPoints }}
                      transition={
                        reduced
                          ? { duration: 0.1 }
                          : { type: 'spring', stiffness: 200, damping: 22 }
                      }
                      fill="color-mix(in srgb, var(--accent-success, #059669) 24%, transparent)"
                      stroke="var(--accent-success, #059669)"
                      strokeWidth={2}
                      strokeLinejoin="round"
                    />

                    {/* Discovery Layer (CTA) */}
                    <motion.polygon
                      initial={false}
                      animate={{ points: bluePolygonPoints }}
                      transition={
                        reduced
                          ? { duration: 0.1 }
                          : { type: 'spring', stiffness: 200, damping: 22 }
                      }
                      fill="color-mix(in srgb, var(--cik-cta) 24%, transparent)"
                      stroke="var(--cik-cta)"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                    />

                    {/* Accuracy Data Points */}
                    {activeAxes.map((catId, idx) => {
                      const pt = pinkVertices[idx];
                      const isSelected = effectiveSelectedId === catId;
                      return (
                        <motion.circle
                          key={`pink-pt-${catId}`}
                          initial={false}
                          animate={{ cx: pt.x, cy: pt.y }}
                          transition={
                            reduced
                              ? { duration: 0.1 }
                              : { type: 'spring', stiffness: 220, damping: 22 }
                          }
                          r={isSelected ? 4.8 : 4}
                          fill="var(--accent-success, #059669)"
                          stroke="var(--cik-sticker-rim)"
                          strokeWidth={1.2}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredId(catId)}
                          onMouseLeave={() => setHoveredId(null)}
                          onClick={() => handleSelectAxis(catId)}
                        />
                      );
                    })}

                    {/* Discovery Data Points + Active Ring + Touch Hit Target */}
                    {activeAxes.map((catId, idx) => {
                      const pt = blueVertices[idx];
                      const isSelected = effectiveSelectedId === catId;
                      return (
                        <g
                          key={`blue-pt-group-${catId}`}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredId(catId)}
                          onMouseLeave={() => setHoveredId(null)}
                          onClick={() => handleSelectAxis(catId)}
                        >
                          {isSelected && (
                            <motion.circle
                              initial={false}
                              animate={{ cx: pt.x, cy: pt.y }}
                              transition={
                                reduced
                                  ? { duration: 0.1 }
                                  : { type: 'spring', stiffness: 220, damping: 22 }
                              }
                              r={8.5}
                              fill="color-mix(in srgb, var(--cik-cta) 24%, transparent)"
                              stroke="var(--cik-cta)"
                              strokeWidth={1.5}
                            />
                          )}
                          <motion.circle
                            initial={false}
                            animate={{ cx: pt.x, cy: pt.y }}
                            transition={
                              reduced
                                ? { duration: 0.1 }
                                : { type: 'spring', stiffness: 220, damping: 22 }
                            }
                            r={isSelected ? 5.5 : 4.5}
                            fill="var(--cik-cta)"
                            stroke="var(--cik-sticker-rim)"
                            strokeWidth={1.4}
                          />
                          <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                        </g>
                      );
                    })}
                  </motion.g>
                </g>
              </svg>

              {/* Dynamic Interactive Category Vertex Pills */}
              {activeAxes.map((catId, idx) => {
                const meta = getCategoryMeta(catId);
                const isSelected = effectiveSelectedId === catId;
                const labelRadius = activeAxes.length > 10 ? RADAR_RADIUS + 46 : RADAR_RADIUS + 38;
                const { x, y } = polarCoords(idx, activeAxes.length, labelRadius);
                const leftPct = Math.max(8, Math.min(92, ((CENTER_X + x) / SVG_WIDTH) * 100));
                const topPct = Math.max(6, Math.min(94, ((CENTER_Y + y) / SVG_HEIGHT) * 100));
                const shortText =
                  activeAxes.length > 9
                    ? SHORT_TABLE_LABELS[catId][safeLang]
                    : (meta.label[langCode] ?? meta.label[safeLang]);

                return (
                  <motion.button
                    key={`axis-pill-${catId}`}
                    type="button"
                    whileTap={reduced ? undefined : { scale: 0.94 }}
                    onMouseEnter={() => setHoveredId(catId)}
                    onMouseLeave={() => setHoveredId(null)}
                    onFocus={() => setHoveredId(catId)}
                    onBlur={() => setHoveredId(null)}
                    onClick={() => handleSelectAxis(catId)}
                    data-testid={`constellation-node-${catId}`}
                    aria-label={meta.label[langCode] ?? meta.label[safeLang]}
                    style={{
                      left: `${leftPct.toFixed(2)}%`,
                      top: `${topPct.toFixed(2)}%`,
                    }}
                    className={`cik-caption-2 absolute -translate-x-1/2 -translate-y-1/2 flex max-w-[6.75rem] items-center gap-1 rounded-xl border px-2 py-0.5 text-[11px] leading-tight shadow-sm transition-colors ${
                      isSelected
                        ? 'z-10 border-cik-cta bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                        : 'border-cik-line bg-cik-surface text-cik-text-2 hover:border-cik-cta hover:text-cik-text'
                    }`}
                  >
                    <img
                      src={meta.iconPath}
                      alt=""
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 object-contain"
                    />
                    <span className="truncate">{shortText}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Selected Axis Info & Action Bar */}
      <div
        data-testid="radar-selected-info"
        className="flex flex-col justify-between gap-3 rounded-2xl border border-cik-line bg-cik-surface-2 p-4 sm:flex-row sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <div className="cik-footnote flex flex-wrap items-center gap-2 text-cik-text">
            <img
              src={selectedMeta.iconPath}
              alt=""
              aria-hidden="true"
              className="h-5 w-5 shrink-0 object-contain"
            />
            <span>{selectedMeta.label[langCode] ?? selectedMeta.label[safeLang]}</span>
            {selectedStats.hasBadge && (
              <span className="cik-caption-2 inline-flex items-center gap-1 rounded-xl bg-cik-butter px-2 py-0.5 text-cik-butter-text">
                <img
                  src={UI_ICON_PATHS.badgeStar}
                  alt=""
                  aria-hidden="true"
                  className="h-3 w-3 object-contain"
                />
                <span>{selectedMeta.badge[langCode] ?? selectedMeta.badge[safeLang]}</span>
              </span>
            )}
          </div>
          <div className="cik-caption-2 mt-1 flex flex-wrap items-center gap-3 text-cik-text-2">
            <span className="inline-flex items-center gap-1 text-cik-text">
              <Compass className="h-3 w-3 shrink-0 text-cik-cta" aria-hidden="true" />
              <span>{formattedDiscoverySummary}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-cik-text-2">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600" />
              <span>{formattedAccuracySummary}</span>
            </span>
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.94 }}
          onClick={() => {
            onButtonPop();
            onExploreCategory(effectiveSelectedId);
          }}
          data-testid="constellation-jump-btn"
          className="cik-footnote inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-cik-cta px-4 text-cik-on-cta sm:w-auto"
        >
          <span>{t.constellationExploreCategoryBtn}</span>
        </motion.button>
      </div>
    </div>
  );
}
