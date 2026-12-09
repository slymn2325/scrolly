import confetti, { type Options as ConfettiOptions } from 'canvas-confetti';
import { prefersReducedMotionNow } from './usePrefersReducedMotion';

export function fireAccessibleConfetti(options: ConfettiOptions = {}): void {
  if (typeof window === 'undefined') return;
  if (prefersReducedMotionNow()) return;

  try {
    void confetti({
      ...options,
      disableForReducedMotion: true,
    });
  } catch {
    // Ignore confetti errors in headless or restricted canvas environments
  }
}
