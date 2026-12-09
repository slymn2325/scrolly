import type { VocabularyCard } from '@/types/vocabulary';

declare global {
  var __scrollyVocabPairGenInFlight: Map<string, Promise<VocabularyCard[]>> | undefined;
  var __scrollyVocabPairGenCooldown: Map<string, number> | undefined;
}

export function getVocabPairInFlightMap(): Map<string, Promise<VocabularyCard[]>> {
  if (!globalThis.__scrollyVocabPairGenInFlight) {
    globalThis.__scrollyVocabPairGenInFlight = new Map<string, Promise<VocabularyCard[]>>();
  }
  return globalThis.__scrollyVocabPairGenInFlight;
}

export function getVocabPairCooldownMap(): Map<string, number> {
  if (!globalThis.__scrollyVocabPairGenCooldown) {
    globalThis.__scrollyVocabPairGenCooldown = new Map<string, number>();
  }
  return globalThis.__scrollyVocabPairGenCooldown;
}
