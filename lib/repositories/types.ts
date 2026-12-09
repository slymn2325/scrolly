import type { CategoryFilter } from '@/i18n/translations';
import type { GuestExtraSignals } from '@/lib/auth/mergeProgress';
import type { ServerFactsFetchResult, ServerVocabularyFetchResult } from '@/lib/db/seedFacts';
import type {
  DuelAnswerKeyMap,
  DuelMatchHistoryRecord,
  ScrollaRoom,
} from '@/lib/duelStore';
import type { ChallengeAttemptRecord } from '@/types/challenge';
import type { DbLeaderboardRow, PersistedProfileDto, ProfileUpsertInput } from '@/lib/progress/types';
import type { SrsCardState } from '@/lib/srs';
import type {
  AccountPlan,
  AccountProgressSummary,
  AuthUserDto,
  GuestMergeMode,
  LocalMemorySnapshot,
} from '@/types/auth';
import type { VocabularyCard } from '@/types/vocabulary';

export type PersistenceMode = 'postgres' | 'memory';

export interface PgQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

// ---------------------------------------------------------------------------
// 1. Auth & Sessions Domain Repository
// ---------------------------------------------------------------------------

export interface OtpChallengeInput {
  id: string;
  email: string;
  canonicalEmail: string;
  codeHash: string;
  expiresAt: Date;
  ipHash: string;
}

export interface OtpRecord {
  id: string;
  email: string;
  canonicalEmail: string;
  codeHash: string;
  expiresAtMs: number;
  attempts: number;
  consumedAtMs: number | null;
  ipHash: string;
  createdAtMs: number;
}

export interface OtpRateLimitStatus {
  lastCreatedAtMs: number | null;
  emailCountLastHour: number;
  ipCountLastHour: number;
}

export interface PendingMergeMeta {
  existingAccountSummary: AccountProgressSummary;
  guestSummary: AccountProgressSummary;
}

export interface PendingMergeSessionRecord {
  sessionId: string;
  user: AuthUserDto;
  guestId: string;
  meta: PendingMergeMeta;
}

export interface AtomicGuestMergeInput {
  userId: string;
  guestId?: string;
  boundDeviceId?: string | null;
  localSnapshot?: LocalMemorySnapshot;
  mode: GuestMergeMode;
  __beforeSaveHook?: () => void | Promise<void>;
}

export interface AuthRepository {
  readonly mode: PersistenceMode;
  findUserById(userId: string): Promise<AuthUserDto | null>;
  findUserByCanonicalEmail(canonicalEmail: string): Promise<AuthUserDto | null>;
  createOrGetUserByEmail(
    email: string,
    canonicalEmail: string
  ): Promise<{ user: AuthUserDto; isNewAccount: boolean }>;
  getUserPlanById(userId: string): Promise<AccountPlan>;
  setUserPlan?(userId: string, plan: AccountPlan): void;
  markGuestMerged(userId: string, mergedAtIso: string): Promise<void>;
  isDeviceLinkedToAnotherUser(deviceId: string, excludeUserId: string): Promise<boolean>;
  linkDeviceToUser(deviceId: string, userId: string): Promise<boolean>;
  getLinkedUserIdForDevice(deviceId: string): Promise<string | null>;
  getOtpRateLimitStatus(canonicalEmail: string, ipHash: string): Promise<OtpRateLimitStatus>;
  createOtpChallenge(input: OtpChallengeInput): Promise<void>;
  getLatestActiveOtp(email: string, canonicalEmail: string): Promise<OtpRecord | null>;
  incrementOtpAttempts(otpId: string): Promise<number>;
  consumeOtp(otpId: string): Promise<void>;
  createSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  createPendingMergeSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    guestId: string;
    meta: PendingMergeMeta;
  }): Promise<void>;
  findUserBySessionTokenHash(tokenHash: string): Promise<AuthUserDto | null>;
  findPendingMergeSessionByTokenHash(tokenHash: string): Promise<PendingMergeSessionRecord | null>;
  promotePendingMergeSession(input: {
    pendingTokenHash: string;
    newSessionId: string;
    userId: string;
    newTokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  touchSession(tokenHash: string): Promise<void>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteSessionsByTokenHashes(tokenHashes: string[]): Promise<void>;
  getGuestExtraSignals(deviceId: string): Promise<GuestExtraSignals>;
  executeAtomicGuestMerge(input: AtomicGuestMergeInput): Promise<AuthUserDto | null>;
}

// ---------------------------------------------------------------------------
// 2. User Progress & Profiles Domain Repository
// ---------------------------------------------------------------------------

export interface ProgressEventItem {
  fact_slug: string;
  category?: string;
  event_type: string;
  username?: string;
  rawMeta?: Record<string, unknown>;
  metaJson: string;
}

export interface ApplyEventsBatchInput {
  deviceId: string;
  userId?: string | null;
  existingProfile?: PersistedProfileDto | null;
  skipDeviceLinkLookup?: boolean;
  events: ProgressEventItem[];
  knownSlugs: Set<string>;
  xpWeights: Record<string, number>;
  xpOnceTypes: Set<string>;
  maxXpPerBatch: number;
  consumeXpBudgetFn: (actorKey: string, requestedXp: number) => number;
}

export interface ApplyEventsBatchResult {
  inserted: number;
  xpAwarded: number;
  likesMap?: Record<string, number>;
  source: PersistenceMode;
}

export interface RecordQuizSubmissionInput {
  deviceId: string;
  userId?: string | null;
  username?: string;
  mode: 'daily' | 'weekly' | 'memory' | 'duel';
  score: number;
  correctCount?: number;
  totalQuestions?: number;
  quizDate?: string;
}

export interface WeeklyDigestRecipient {
  userId: string;
  email: string;
  displayName: string;
  uiLang: string | null;
  streak: number;
  xp: number;
  weeklyXp: number;
}

export interface ProgressRepository {
  readonly mode: PersistenceMode;
  getProgressByDeviceId(
    deviceId: string
  ): Promise<{ profile: PersistedProfileDto | null; source: PersistenceMode }>;
  getProgressByUserId(
    userId: string
  ): Promise<{ profile: PersistedProfileDto | null; source: PersistenceMode }>;
  upsertProgress(
    input: ProfileUpsertInput
  ): Promise<{
    profile: PersistedProfileDto | null;
    persisted: boolean;
    source: PersistenceMode;
    xpAwarded?: number;
  }>;
  saveUserCanonicalProgress(
    user: AuthUserDto,
    linkedGuestId?: string | null,
    options?: { deleteGuestRow?: boolean }
  ): Promise<AuthUserDto>;
  applyEventsBatch(input: ApplyEventsBatchInput): Promise<ApplyEventsBatchResult>;
  getLeaderboardRows(
    mode: 'daily' | 'weekly' | 'all',
    limit?: number,
    clientDate?: string
  ): Promise<{ rows: DbLeaderboardRow[]; source: PersistenceMode }>;
  recordQuizSubmission(
    input: RecordQuizSubmissionInput
  ): Promise<{
    persisted: boolean;
    xpAwarded: number;
    safeScore: number;
    source: PersistenceMode;
  }>;
  saveContactMessage(input: {
    name: string;
    email: string;
    subject: string;
    message: string;
    lang: string;
  }): Promise<boolean>;
  listWeeklyDigestRecipients(limit: number): Promise<WeeklyDigestRecipient[]>;
  markWeeklyDigestSent(userId: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// 3. Facts, Vocabulary & Content Domain Repository
// ---------------------------------------------------------------------------

export interface VocabularyFilterOptions {
  targetLang?: string;
  nativeLang?: string;
  cefrLevel?: string;
  examTag?: string;
  limit?: number;
}

export interface FactGuessBucket {
  factSlug: string;
  bucketIndex: number;
  bucketMin: number;
  bucketMax: number;
  count: number;
}

export interface IncrementGuessBucketInput {
  factSlug: string;
  bucketIndex: number;
  bucketMin: number;
  bucketMax: number;
}

export interface GifQuotaReport {
  usedLastHour: number;
  hourlyLimit: number;
  apiHardLimit: number;
  remaining: number;
  resetAt: string | null;
  source: 'postgres' | 'memory';
}

export interface SchedulerReport {
  lastCardGenerationAt: string | null;
  nextCardGenerationDueAt: string | null;
  intervalHours: number;
}

export interface DatabaseStatusReport {
  ok: boolean;
  databaseConfigured: boolean;
  connected: boolean;
  source?: 'postgres' | 'memory';
  tables: {
    facts: number;
    vocabularyCards: number;
    profiles: number;
    factEvents: number;
    quizSubmissions: number;
    gifCache: number;
    stories: number;
    challenges: number;
    friendLeagues: number;
    duelRooms: number;
  };
  pendingGifCount: number;
  gifQuota: GifQuotaReport;
  scheduler: SchedulerReport;
  error?: string;
}

export interface ContentRepository {
  readonly mode: PersistenceMode;
  isPersistent(): boolean;
  fetchFacts(): Promise<ServerFactsFetchResult>;
  fetchVocabulary(): Promise<ServerVocabularyFetchResult>;
  getVocabularyFiltered(
    options?: VocabularyFilterOptions
  ): Promise<{ source: 'postgres' | 'static'; cards: VocabularyCard[] }>;
  getUiTranslations(lang: string): Promise<Record<string, string> | null>;
  upsertUiTranslations(lang: string, strings: Record<string, string>): Promise<boolean>;
  getFactTranslations(slug: string): Promise<Record<string, Record<string, unknown>> | null>;
  upsertFactTranslations(
    slug: string,
    lang: string,
    payload: Record<string, unknown>
  ): Promise<boolean>;
  getFactGuessHistogram(
    slug: string
  ): Promise<{ buckets: FactGuessBucket[]; source: PersistenceMode }>;
  incrementFactGuessBucket(
    input: IncrementGuessBucketInput
  ): Promise<{ buckets: FactGuessBucket[]; source: PersistenceMode }>;
  readFactsHistogramColumn(slug: string): Promise<Map<number, number>>;
  syncFactsHistogramColumn(slug: string, buckets: FactGuessBucket[]): Promise<void>;
  getFactGifUrl(slugOrId: string): Promise<string | null>;
  updateFactGifUrl(slugOrId: string, gifUrl: string, gifQuery?: string): Promise<void>;
  updateFactGifQueryOnly(slugOrId: string, gifQuery: string): Promise<void>;
  getVocabularyGifUrl(idOrWord: string, fallbackWord?: string): Promise<string | null>;
  updateVocabularyGifUrl(
    idOrWord: string,
    gifUrl: string,
    gifQuery?: string,
    fallbackWord?: string
  ): Promise<void>;
  updateVocabularyGifQueryOnly(
    idOrWord: string,
    gifQuery: string,
    fallbackWord?: string
  ): Promise<void>;
  getRecentWordsForPair(targetLang: string, nativeLang: string, limit: number): Promise<string[]>;
  getGenerationDedupContext(
    cardType: 'fact' | 'language',
    nativeLang: string,
    targetLang: string
  ): Promise<{
    existingSlugs: string[];
    existingTitles: string[];
    existingSummaries: string[];
    existingWords: string[];
  }>;
  selectTopMissedFacts(limit: number): Promise<Array<{ slug: string; avgAccuracy: number | null }>>;
  getDatabaseStatusReport(): Promise<DatabaseStatusReport>;
  queryRaw<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

// ---------------------------------------------------------------------------
// 4. Daily Games, Duels, Challenges & SRS Domain Repository
// ---------------------------------------------------------------------------

export interface SrsQueueItem {
  id: number;
  deviceId: string;
  itemType: string;
  itemId: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
}

export interface UpsertSrsReviewInput {
  deviceId: string;
  itemType: string;
  itemId: string;
  quality: number;
  sm2State?: SrsCardState;
}

export interface DailyGuessAttemptRow {
  guessDate: string;
  factId: string;
  deviceId: string;
  accuracyPct: number;
}

export interface DailyTripleStepRecord {
  factId: string;
  slug: string;
  guess: number;
  correctValue: number;
  accuracyPct: number;
  emoji: '🟩' | '🟨' | '🟥';
}

export interface DailyTripleAttemptDto {
  date: string;
  puzzleNumber: number;
  intuitionScore: number;
  emojis: Array<'🟩' | '🟨' | '🟥'>;
  steps: DailyTripleStepRecord[];
  streak: number;
  completedAt: string;
}

export interface CreateScrollaRoomInput {
  hostId: string;
  hostActorKey?: string;
  hostName: string;
  hostEmoji?: string;
  mode?: unknown;
  maxPlayers?: unknown;
  roundSeconds?: unknown;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
  answerKey?: DuelAnswerKeyMap;
  isPublic?: boolean;
}

export interface StoredChallengeRecord {
  code: string;
  creatorNickname: string;
  creatorScore: number;
  creatorCorrect: number;
  totalQuestions: number;
  questionIds: string[];
  questionsSnapshot: unknown[];
  category: string;
  lang: 'tr' | 'en';
  createdAt: string;
}

export interface GamesRepository {
  readonly mode: PersistenceMode;
  listDailyGuessAttemptsForDate(
    date: string
  ): Promise<{ attempts: DailyGuessAttemptRow[]; source: PersistenceMode }>;
  recordDailyGuessAttempt(input: DailyGuessAttemptRow): Promise<{ source: PersistenceMode }>;
  getDailyTriple(
    date: string,
    deviceId: string | null
  ): Promise<{
    rawEntry: {
      factId: string;
      accuracyPct: number;
      createdAt: string;
      attempt?: DailyTripleAttemptDto;
    } | null;
    completedDates: string[];
    totalParticipants: number;
    avgIntuition: number | null;
    source: PersistenceMode;
  }>;
  submitDailyTriple(input: {
    date: string;
    deviceId: string;
    summaryFactId: string;
    intuitionScore: number;
    attempt: DailyTripleAttemptDto;
  }): Promise<{ saved: boolean; source: PersistenceMode }>;
  getDueSrsItems(
    deviceId: string,
    options?: { itemType?: string; includeFuture?: boolean; limit?: number }
  ): Promise<{ items: SrsQueueItem[]; source: PersistenceMode }>;
  upsertSrsReview(
    input: UpsertSrsReviewInput
  ): Promise<{ item: SrsQueueItem | null; source: PersistenceMode }>;
  createScrollaRoom(
    params: CreateScrollaRoomInput
  ): Promise<{ room: ScrollaRoom; serverNow: string; source: PersistenceMode }>;
  getScrollaRoom(
    rawCode: string
  ): Promise<{ room: ScrollaRoom; serverNow: string; source: PersistenceMode } | null>;
  mutateScrollaRoom(
    rawCode: string,
    mutator: (
      room: ScrollaRoom,
      nowIso: string
    ) => { next: ScrollaRoom; errorStatus?: number; errorCode?: string }
  ): Promise<{
    ok: boolean;
    room?: ScrollaRoom;
    serverNow: string;
    status: number;
    error?: string;
    source: PersistenceMode;
  }>;
  createChallenge(
    record: StoredChallengeRecord
  ): Promise<{ record: StoredChallengeRecord; source: PersistenceMode }>;
  getChallengeByCode(
    code: string
  ): Promise<{ record: StoredChallengeRecord | null; source: PersistenceMode }>;
  getChallengeAttempts(code: string, limit?: number): Promise<ChallengeAttemptRecord[]>;
  recordChallengeAttempt(input: {
    challengeCode: string;
    challengerNickname: string;
    actorKey: string | null;
    score: number;
    correctCount: number;
    totalQuestions: number;
    elapsedSec: number;
    selectedOptionIndices: Array<number | null>;
    answers: boolean[];
    createdAt: string;
  }): Promise<{ attempt: ChallengeAttemptRecord; attempts: ChallengeAttemptRecord[] }>;
  listPublicScrollaRooms(options?: {
    mode?: '1v1' | 'arena';
    category?: string;
    limit?: number;
  }): Promise<{ rooms: ScrollaRoom[]; serverNow: string; source: PersistenceMode }>;
  listDuelMatchHistory(options?: {
    playerId?: string | null;
    actorKeys?: string[];
    limit?: number;
  }): Promise<DuelMatchHistoryRecord[]>;
  hasDeviceState(deviceId: string): Promise<boolean>;
}

// ---------------------------------------------------------------------------
// 5. Stories & Friend Leagues Domain Repository
// ---------------------------------------------------------------------------

export interface SocialRepository {
  readonly mode: PersistenceMode;
  // Stories
  getStoryMemoryMaps(): {
    stories: Map<string, unknown>;
    usage: Map<string, number>;
    events: unknown[];
  };
  // Friend leagues
  getFriendLeagueMemoryMaps(): {
    leagues: Map<string, unknown>;
    members: Map<string, unknown[]>;
  };
  // Studio Pro waitlist
  getStudioWaitlistMemoryList(): unknown[];
  isPersistent(): boolean;
  hasDeviceState(deviceId: string): Promise<boolean>;
  queryRaw<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface DomainRepositories {
  readonly mode: PersistenceMode;
  readonly auth: AuthRepository;
  readonly progress: ProgressRepository;
  readonly content: ContentRepository;
  readonly games: GamesRepository;
  readonly social: SocialRepository;
}
