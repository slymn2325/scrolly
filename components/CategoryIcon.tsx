'use client';

import React from 'react';
import {
  Atom,
  BarChart3,
  BookOpen,
  Brain,
  Compass,
  Cpu,
  Dna,
  Landmark,
  Languages,
  Leaf,
  Orbit,
  Palette,
  Scale,
  Scroll,
  Sparkles,
  TrendingUp,
  Trophy,
  Utensils,
  Zap,
} from 'lucide-react';
import type { CategoryFilter } from '@/i18n/translations';

export const CATEGORY_ICON_CONFIG: Record<
  CategoryFilter,
  {
    Icon: React.ComponentType<{
      size?: number;
      strokeWidth?: number;
      className?: string;
      'aria-hidden'?: boolean;
    }>;
    colorClass: string;
  }
> = {
  all: { Icon: Sparkles, colorClass: 'text-amber-500' },
  vocabulary: { Icon: BookOpen, colorClass: 'text-indigo-500' },
  space: { Icon: Orbit, colorClass: 'text-violet-500' },
  nature: { Icon: Leaf, colorClass: 'text-emerald-500' },
  human_body: { Icon: Dna, colorClass: 'text-rose-500' },
  history: { Icon: Landmark, colorClass: 'text-amber-500' },
  science: { Icon: Atom, colorClass: 'text-sky-500' },
  records: { Icon: Trophy, colorClass: 'text-amber-500' },
  statistics: { Icon: BarChart3, colorClass: 'text-indigo-500' },
  psychology: { Icon: Brain, colorClass: 'text-violet-500' },
  tech_ai: { Icon: Cpu, colorClass: 'text-sky-500' },
  economics: { Icon: TrendingUp, colorClass: 'text-emerald-500' },
  art_design: { Icon: Palette, colorClass: 'text-indigo-500' },
  philosophy: { Icon: Scale, colorClass: 'text-purple-500' },
  food_science: { Icon: Utensils, colorClass: 'text-orange-500' },
  geography: { Icon: Compass, colorClass: 'text-teal-500' },
  mythology: { Icon: Scroll, colorClass: 'text-amber-600' },
  etymology: { Icon: Languages, colorClass: 'text-indigo-500' },
  everyday_physics: { Icon: Zap, colorClass: 'text-blue-500' },
};

export default function CategoryIcon({
  id,
  size = 18,
  className = '',
}: {
  id: CategoryFilter;
  size?: number;
  className?: string;
}) {
  const { Icon, colorClass } = CATEGORY_ICON_CONFIG[id] ?? CATEGORY_ICON_CONFIG.all;
  return (
    <Icon
      size={size}
      strokeWidth={2.2}
      aria-hidden={true}
      className={`shrink-0 ${colorClass} ${className}`.trim()}
    />
  );
}
