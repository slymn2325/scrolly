'use client';

import React from 'react';
import CelebrationHost from '@/components/celebrations/CelebrationHost';
import type { Language } from '@/i18n/translations';

export const MINI_ONBOARDING_DISMISSED_KEY = 'scrolly_mini_onboarding_dismissed_v1';
export const TOPIC_CUE_DISMISSED_KEY = 'scrolly_topic_cue_dismissed_v1';

export function readMiniOnboardingDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(MINI_ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistMiniOnboardingDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MINI_ONBOARDING_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage failures
  }
}

export function clearMiniOnboardingDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MINI_ONBOARDING_DISMISSED_KEY);
  } catch {
    // Ignore storage failures
  }
}

interface MiniOnboardingHintProps {
  lang: Language;
}

/**
 * Keeps CelebrationHost mounted on the Explore view without auto-opening a
 * blocking onboarding modal. First-visit guidance is now rendered inline via
 * non-blocking feed cues (FirstVisitCuePill and TopicPromptChip).
 */
export default function MiniOnboardingHint({ lang }: MiniOnboardingHintProps) {
  return <CelebrationHost lang={lang} />;
}
