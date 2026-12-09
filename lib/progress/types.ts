import type { EnabledLanguageCode } from '@/lib/languages';
import type { SavedVocabularyEntry } from '@/types/vocabulary';

export interface PersistedProfileDto {
  deviceId: string;
  userId?: string | null;
  username: string;
  handle: string;
  xp: number;
  weeklyXp: number;
  dailyBestScore: number;
  lastDailyQuizDate: string;
  streak: number;
  lastVisitDate: string;
  seenIds: string[];
  favoriteIds: string[];
  likedIds: string[];
  vocabNotebook: SavedVocabularyEntry[];
  categoryWeights: Record<string, number>;
  categoryAccuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  linkedDeviceIds?: string[];
  uiLang?: EnabledLanguageCode | null;
  nativeLang?: EnabledLanguageCode | null;
  learningLangs?: EnabledLanguageCode[];
  activeTargetLang?: EnabledLanguageCode | null;
  weeklyDigestOptIn?: boolean;
  updatedAt: string;
}

export interface ProfileUpsertInput {
  deviceId: string;
  userId?: string | null;
  username?: string;
  handle?: string;
  xp?: number;
  weeklyXp?: number;
  dailyBestScore?: number;
  lastDailyQuizDate?: string;
  streak?: number;
  lastVisitDate?: string;
  seenIds?: string[];
  favoriteIds?: string[];
  likedIds?: string[];
  vocabNotebook?: SavedVocabularyEntry[];
  categoryWeights?: Record<string, number>;
  categoryAccuracy?: Record<string, { attempts: number; totalPct: number }>;
  badges?: string[];
  uiLang?: string | null;
  nativeLang?: string | null;
  learningLangs?: string[];
  activeTargetLang?: string | null;
  weeklyDigestOptIn?: boolean;
  reset?: boolean;
}

export interface DbLeaderboardRow {
  deviceId: string;
  userId?: string | null;
  username: string;
  handle?: string;
  score: number;
  xp: number;
  weeklyXp: number;
  streak: number;
  updatedAt: string;
}

export interface MemoryQuizSubmission {
  deviceId: string;
  username: string;
  mode: 'daily' | 'weekly' | 'memory' | 'duel';
  score: number;
  correctCount: number;
  totalQuestions: number;
  quizDate: string;
  createdAtMs: number;
}

export interface CanonicalProgressRecord {
  id: string;
  userId: string | null;
  deviceId: string | null;
  displayName: string;
  handle: string;
  xp: number;
  weeklyXp: number;
  dailyBestScore: number;
  lastDailyQuizDate: string;
  streak: number;
  lastVisitDate: string;
  lastActiveDate: string | null;
  seenIds: string[];
  favoriteIds: string[];
  likedIds: string[];
  vocabNotebook: SavedVocabularyEntry[];
  categoryWeights: Record<string, number>;
  categoryAccuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  linkedDeviceIds: string[];
  uiLang: EnabledLanguageCode | null;
  nativeLang: EnabledLanguageCode | null;
  learningLangs: EnabledLanguageCode[];
  activeTargetLang: EnabledLanguageCode | null;
  weeklyDigestOptIn: boolean;
  weeklyDigestLastSentAt: string | null;
  updatedAt: string;
}
