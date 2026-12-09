import type { LocalizedContent } from '@/types/fact';

export type TranslatedFactPayload = Partial<LocalizedContent> & {
  detail?: string;
  question?: string;
  unit?: string;
};

export interface TranslateGeminiResult {
  payload: TranslatedFactPayload;
  model: string;
}

declare global {
  var __scrollyFactTranslationMemoryCache: Map<string, TranslatedFactPayload> | undefined;
  var __scrollyFactTranslateInFlight:
    | Map<string, Promise<TranslateGeminiResult | null>>
    | undefined;
}

export function getFactTranslationMemoryCache(): Map<string, TranslatedFactPayload> {
  if (!globalThis.__scrollyFactTranslationMemoryCache) {
    globalThis.__scrollyFactTranslationMemoryCache = new Map<string, TranslatedFactPayload>();
  }
  return globalThis.__scrollyFactTranslationMemoryCache;
}

export function getFactTranslateInFlightMap(): Map<string, Promise<TranslateGeminiResult | null>> {
  if (!globalThis.__scrollyFactTranslateInFlight) {
    globalThis.__scrollyFactTranslateInFlight = new Map<
      string,
      Promise<TranslateGeminiResult | null>
    >();
  }
  return globalThis.__scrollyFactTranslateInFlight;
}
