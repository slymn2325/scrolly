'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import AdSlot from '@/components/AdSlot';
import { Toast } from '@/components/cikartma';
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Crown,
  Film,
  Flame,
  LogIn,
  MessageCircle,
  Play,
  Rocket,
  Share2,
  ShieldAlert,
  Sparkles,
  Swords,
  Trophy,
  UserMinus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import GiphyReactionPicker, {
  type GiphyReactionItemDisplay,
  type ReactionGifSelection,
} from '@/components/GiphyReactionPicker';
import type { AppLocale } from '@/lib/locale';
import {
  formatUiString,
  getSyncUiStrings,
  loadUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import {
  CATEGORIES,
  CATEGORY_SELECTOR_OPTIONS,
  type CategoryFilter,
  type Language,
} from '@/i18n/translations';
import {
  getArenaRoundRemainingSec,
  getArenaStandings,
  isShortRoomCode,
  normalizeRoomCode,
  normalizeRoomMode,
  type ScrollaPlayer,
  type ScrollaRoom,
  type ScrollaRoomMode,
} from '@/lib/duelStore';
import { isGenericDefaultNickname } from '@/utils/userMemory';
import {
  buildOgImagePath,
  duelInviteUrl,
  shareOrDownloadOgStoryImage,
} from '@/utils/viralShare';
import type { FactCard, FactQuizContent } from '@/types/fact';
import {
  isFactHydratedForLang,
  mergeFactCardPreferRicher,
  type FeedFactCard,
} from '@/lib/factProjection';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { hydrateFactsByIdsFromApi } from '@/lib/telemetry';
import type { DuelKind, DuelPayload } from '@/utils/duelCodec';
import {
  completeScrollaRoom,
  DUEL_QUESTION_COUNTS,
  fetchDuelMatchHistory,
  fetchPublicScrollaRooms,
  fetchScrollaRoom,
  getOrCreateScrollaPlayerId,
  kickScrollaPlayer,
  leaveScrollaRoom,
  pickDuelQuestionIds,
  resolveDuelPackItems,
  resolveFactsByIds,
  sendScrollaReaction,
  setSelfScrollaReady,
  startScrollaRoom,
  subscribeToScrollaRoom,
  joinScrollaRoom,
  type DuelMatchHistoryRecord,
} from '@/utils/duelLobby';
import { STATE_ILLUSTRATION_PATHS } from '@/utils/icons8Assets';
import { extractInviteCode } from '@/utils/inviteCode';
import { useEscapeClose } from '@/utils/useEscapeClose';

export interface DuelChallengeConfig {
  factIds: string[];
  challengerName: string;
  targetScore: number;
  targetTimeSec?: number;
  kind?: DuelKind;
  duelId?: string;
  category?: CategoryFilter;
  questionCount?: number;
  isBotPractice?: boolean;
  myPlayerId?: string;
}

interface DuelModalProps {
  open: boolean;
  lang: Language;
  uiLang?: AppLocale | string;
  uiStrings?: UiStrings;
  defaultNickname?: string;
  playerId?: string;
  userXp?: number;
  weeklyXp?: number;
  streakDays?: number;
  seedFact: FeedFactCard | FactCard;
  allFacts: (FeedFactCard | FactCard)[];
  incomingDuel?: DuelPayload | null;
  initialRoomCode?: string | null;
  onClearRoomCode?: () => void;
  presentation?: 'modal' | 'page';
  onStartDuel: (config: DuelChallengeConfig) => void;
  onClose: () => void;
  onButtonPop: () => void;
}

type DuelPhase = 'setup' | 'lobby';

export function resolvePlayableDuelQuiz(
  fact: FeedFactCard | FactCard | undefined,
  lang: Language
): FactQuizContent | null {
  if (!fact) return null;
  const localized = resolveClientFactContent(fact, lang);
  const candidate = localized.quiz ?? fact.en?.quiz ?? fact.tr?.quiz;
  if (
    candidate &&
    typeof candidate.question === 'string' &&
    candidate.question.trim().length > 0 &&
    Array.isArray(candidate.options) &&
    candidate.options.length >= 2
  ) {
    return candidate;
  }
  return null;
}

function estimateTargetScore(questionCount: number): number {
  return Math.max(200, questionCount * 92);
}

function estimateTargetTime(questionCount: number): number {
  return Math.max(18, questionCount * 6);
}

const BOT_PLAYER_ID = 'scrolla-local-bot';
const DUEL_LOBBY_SESSION_KEY = 'scrolly_duel_lobby_state_v1';

interface PersistedDuelLobbyState {
  code: string;
  isBotPractice: boolean;
  botLocalRoom: ScrollaRoom | null;
  playerId: string;
}

function readPersistedDuelLobby(): PersistedDuelLobbyState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(DUEL_LOBBY_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDuelLobbyState>;
    if (!parsed || typeof parsed.code !== 'string' || !parsed.code) return null;
    return {
      code: parsed.code,
      isBotPractice: Boolean(parsed.isBotPractice),
      botLocalRoom: parsed.botLocalRoom ?? null,
      playerId: typeof parsed.playerId === 'string' ? parsed.playerId : '',
    };
  } catch {
    return null;
  }
}

function writePersistedDuelLobby(state: PersistedDuelLobbyState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DUEL_LOBBY_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Ignore sessionStorage errors
  }
}

function clearPersistedDuelLobby(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(DUEL_LOBBY_SESSION_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}

function createSimulatedBotPlayer(): ScrollaPlayer {
  return {
    id: BOT_PLAYER_ID,
    name: 'Scrolla Bot (Test)',
    emoji: '🤖',
    ready: true,
    score: null,
    finishedAt: null,
    joinedAt: new Date().toISOString(),
  };
}

export { completeScrollaRoom };

const ARENA_MAX_PRESETS = [10, 20, 30, 40] as const;
const ARENA_ROUND_SEC_PRESETS = [10, 15, 20, 30] as const;

async function postArenaRoomAction(
  code: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; room?: ScrollaRoom; serverNowMs?: number; error?: string }> {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== 6) {
    return { ok: false, error: 'invalid_code' };
  }
  try {
    const res = await fetch(`/api/duels/${encodeURIComponent(cleanCode)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      room?: ScrollaRoom;
      serverNow?: string;
      error?: string;
    };
    const parsedNow = json.serverNow ? Date.parse(json.serverNow) : NaN;
    return {
      ok: Boolean(res.ok && json.ok && json.room),
      room: json.room,
      serverNowMs: Number.isFinite(parsedNow) ? parsedNow : Date.now(),
      error: json.error,
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

async function createArenaAwareRoom(params: {
  hostId: string;
  hostName: string;
  hostEmoji?: string;
  mode: ScrollaRoomMode;
  maxPlayers: number;
  roundSeconds: number;
  category: CategoryFilter;
  questionCount: number;
  cardIds?: string[];
  isPublic?: boolean;
}): Promise<{ ok: boolean; room?: ScrollaRoom; serverNowMs?: number; error?: string }> {
  try {
    const res = await fetch('/api/duels', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      room?: ScrollaRoom;
      serverNow?: string;
      error?: string;
    };
    const parsedNow = json.serverNow ? Date.parse(json.serverNow) : NaN;
    return {
      ok: Boolean(res.ok && json.ok && json.room),
      room: json.room,
      serverNowMs: Number.isFinite(parsedNow) ? parsedNow : Date.now(),
      error: json.error,
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export default function DuelModal({
  open,
  lang,
  uiLang,
  uiStrings: propUiStrings,
  defaultNickname,
  playerId: propPlayerId,
  userXp = 0,
  weeklyXp = 0,
  streakDays = 0,
  seedFact,
  allFacts,
  incomingDuel = null,
  initialRoomCode = null,
  onClearRoomCode,
  presentation = 'modal',
  onStartDuel,
  onClose,
  onButtonPop,
}: DuelModalProps) {
  const effectiveUiLang = uiLang ?? lang;
  const [loadedStrings, setLoadedStrings] = useState<UiStrings | null>(null);
  useEffect(() => {
    if (propUiStrings) {
      setLoadedStrings(null);
      return;
    }
    if (effectiveUiLang === 'tr' || effectiveUiLang === 'en') {
      setLoadedStrings(null);
      return;
    }
    let cancelled = false;
    void loadUiStrings(effectiveUiLang).then((strings) => {
      if (!cancelled) setLoadedStrings(strings);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveUiLang, propUiStrings]);

  const t = propUiStrings ?? loadedStrings ?? getSyncUiStrings(effectiveUiLang);
  const isPage = presentation === 'page';

  const [nickname, setNickname] = useState<string>(defaultNickname || t.duelDefaultName);
  const [category, setCategory] = useState<CategoryFilter>(
    (seedFact.category as CategoryFilter) || 'all'
  );
  const [roomMode, setRoomMode] = useState<'1v1' | 'arena'>('1v1');
  const [isPublicRoom, setIsPublicRoom] = useState<boolean>(false);
  const [publicRooms, setPublicRooms] = useState<ScrollaRoom[]>([]);
  const [loadingPublicRooms, setLoadingPublicRooms] = useState<boolean>(false);
  const [matchHistory, setMatchHistory] = useState<DuelMatchHistoryRecord[]>([]);
  const [arenaMaxPlayers, setArenaMaxPlayers] = useState<number>(40);
  const [arenaRoundSeconds, setArenaRoundSeconds] = useState<number>(20);
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [phase, setPhase] = useState<DuelPhase>('setup');
  const [room, setRoom] = useState<ScrollaRoom | null>(null);
  const [isBotPractice, setIsBotPractice] = useState(false);
  const [botLocalRoom, setBotLocalRoom] = useState<ScrollaRoom | null>(null);
  const [basePlayerId, setBasePlayerId] = useState<string>(() =>
    getOrCreateScrollaPlayerId(propPlayerId)
  );
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [roundRemainingSec, setRoundRemainingSec] = useState<number>(20);
  const [selectedArenaOption, setSelectedArenaOption] = useState<Record<number, number>>({});
  const [hydratedArenaFacts, setHydratedArenaFacts] = useState<Record<string, FactCard>>({});
  const attemptedHydrateIdsRef = useRef<Set<string>>(new Set());
  const [sharingPodium, setSharingPodium] = useState(false);
  const [podiumShareMsg, setPodiumShareMsg] = useState<string | null>(null);
  const [showReactionDrawer, setShowReactionDrawer] = useState(false);
  const [sendingReaction, setSendingReaction] = useState(false);
  const [topicMenuOpen, setTopicMenuOpen] = useState(false);

  const busyActionRef = useRef<string | null>(null);
  busyActionRef.current = busyAction;
  const mutationSeqRef = useRef(0);
  const lastServerUpdatedMsRef = useRef(0);
  const serverOffsetMsRef = useRef<number>(0);
  const matchLaunchedRef = useRef<string | null>(null);
  const autoJoinedCodeRef = useRef<string | null>(null);
  const restoredLobbyRef = useRef(false);
  const topicDropdownRef = useRef<HTMLDivElement>(null);
  const topicBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (room || botLocalRoom || !propPlayerId) return;
    const nextId = getOrCreateScrollaPlayerId(propPlayerId);
    if (nextId && nextId !== basePlayerId) {
      setBasePlayerId(nextId);
    }
  }, [propPlayerId, room, botLocalRoom, basePlayerId]);

  const myPlayerId = useMemo(() => {
    const active = botLocalRoom ?? room;
    if (active) {
      if (active.players.some((p) => p.id === basePlayerId)) return basePlayerId;
      if (propPlayerId && active.players.some((p) => p.id === propPlayerId)) return propPlayerId;
    }
    return basePlayerId;
  }, [basePlayerId, botLocalRoom, propPlayerId, room]);

  const selectedCategoryMeta =
    CATEGORY_SELECTOR_OPTIONS.find((cat) => cat.id === category) ?? CATEGORY_SELECTOR_OPTIONS[0];

  const cleanName = (nickname || defaultNickname || t.duelDefaultName).trim().slice(0, 24);
  const cleanNameRef = useRef(cleanName);
  cleanNameRef.current = cleanName;
  const wasOpenRef = useRef(false);

  useEscapeClose(open && !isPage && !topicMenuOpen, onClose);

  useEffect(() => {
    if (!open || phase !== 'setup') {
      setTopicMenuOpen(false);
      return;
    }
    if (!topicMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setTopicMenuOpen(false);
      topicBtnRef.current?.focus();
    };
    const handlePointerDown = (event: PointerEvent) => {
      const root = topicDropdownRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setTopicMenuOpen(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open, phase, topicMenuOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const preloadImg = new window.Image();
    preloadImg.decoding = 'sync';
    preloadImg.src = STATE_ILLUSTRATION_PATHS.duelArena;
  }, []);

  const activeRoom = useMemo<ScrollaRoom | null>(() => {
    if (botLocalRoom) return botLocalRoom;
    if (!room) return null;
    if (isBotPractice && room.players.length < 2) {
      return {
        ...room,
        players: [...room.players, createSimulatedBotPlayer()],
      };
    }
    return room;
  }, [botLocalRoom, isBotPractice, room]);

  const applyRoomSync = useCallback(
    (nextRoom: ScrollaRoom, serverNowMs?: number, options?: { fromMutation?: boolean }) => {
      if (typeof serverNowMs === 'number' && Number.isFinite(serverNowMs)) {
        serverOffsetMsRef.current = serverNowMs - Date.now();
      }
      const nextUpdatedMs = nextRoom.updatedAt ? Date.parse(nextRoom.updatedAt) : 0;
      if (
        !options?.fromMutation &&
        Number.isFinite(nextUpdatedMs) &&
        nextUpdatedMs > 0 &&
        nextUpdatedMs < lastServerUpdatedMsRef.current
      ) {
        return;
      }
      if (Number.isFinite(nextUpdatedMs) && nextUpdatedMs > 0) {
        lastServerUpdatedMsRef.current = Math.max(lastServerUpdatedMsRef.current, nextUpdatedMs);
      }
      if (nextRoom.players.length >= 2) {
        setIsBotPractice(false);
        setBotLocalRoom(null);
      }
      setRoom(nextRoom);
    },
    []
  );

  const joinRoomByCode = useCallback(
    async (rawCode: string) => {
      const extracted = extractInviteCode(rawCode, 'duel');
      const code = normalizeRoomCode(extracted || rawCode);
      if (!isShortRoomCode(code)) {
        setErrorMsg(t.duelErrInvalidCode);
        return;
      }

      setJoinCodeInput(code);
      mutationSeqRef.current += 1;
      lastServerUpdatedMsRef.current = 0;
      setBusyAction('join');
      setErrorMsg(null);
      const res = await joinScrollaRoom(code, {
        playerId: myPlayerId,
        name: cleanName,
      });
      setBusyAction(null);

      if (!res.ok || !res.room) {
        if (res.error === 'kicked_by_host') {
          setErrorMsg(t.duelErrKicked);
        } else if (res.error === 'room_full') {
          setErrorMsg(t.duelErrRoomFull);
        } else if (res.error === 'match_already_started') {
          setErrorMsg(t.duelErrMatchStarted);
        } else {
          setErrorMsg(t.duelErrRoomNotFound);
        }
        return;
      }

      matchLaunchedRef.current = null;
      setIsBotPractice(false);
      setBotLocalRoom(null);
      applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
      setPhase('lobby');
    },
    [
      applyRoomSync,
      cleanName,
      myPlayerId,
      t.duelErrInvalidCode,
      t.duelErrKicked,
      t.duelErrMatchStarted,
      t.duelErrRoomFull,
      t.duelErrRoomNotFound,
    ]
  );

  // Initialize modal fields strictly when opening (never reset nickname or active lobby while polling/re-rendering)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      autoJoinedCodeRef.current = null;
      restoredLobbyRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setNickname(defaultNickname || t.duelDefaultName);
      setCopied(false);
      setErrorMsg(null);
      setShowReactionDrawer(false);
      setSendingReaction(false);
    }
  }, [open, defaultNickname, t.duelDefaultName]);

  useEffect(() => {
    if (!open || !defaultNickname) return;
    setNickname((current) =>
      isGenericDefaultNickname(current) ? defaultNickname : current
    );
  }, [defaultNickname, open]);

  // Restore active lobby from sessionStorage across accidental remounts
  useEffect(() => {
    if (!open || phase !== 'setup' || room || botLocalRoom || initialRoomCode || incomingDuel) return;
    if (restoredLobbyRef.current) return;
    restoredLobbyRef.current = true;
    const saved = readPersistedDuelLobby();
    if (!saved) return;
    if (saved.botLocalRoom) {
      if (saved.playerId) setBasePlayerId(saved.playerId);
      setIsBotPractice(saved.isBotPractice);
      setBotLocalRoom(saved.botLocalRoom);
      setPhase('lobby');
      return;
    }
    const actor = saved.playerId || myPlayerId;
    if (saved.code && isShortRoomCode(saved.code)) {
      let active = true;
      void fetchScrollaRoom(saved.code, actor).then((res) => {
        if (!active || !res.ok || !res.room) {
          clearPersistedDuelLobby();
          return;
        }
        const inRoom = res.room.players.some((p) => p.id === actor);
        if (!inRoom || res.room.status === 'started') {
          clearPersistedDuelLobby();
          return;
        }
        if (saved.playerId) setBasePlayerId(saved.playerId);
        applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
        setPhase('lobby');
      });
      return () => {
        active = false;
      };
    }
  }, [open, phase, room, botLocalRoom, initialRoomCode, incomingDuel, myPlayerId, applyRoomSync]);

  // Persist active lobby while seated in lobby/countdown
  useEffect(() => {
    if (!open || phase !== 'lobby' || !activeRoom || activeRoom.status === 'started') return;
    writePersistedDuelLobby({
      code: activeRoom.code,
      isBotPractice,
      botLocalRoom,
      playerId: myPlayerId,
    });
  }, [open, phase, activeRoom, isBotPractice, botLocalRoom, myPlayerId]);

  // Sync incoming room code (?duel=K8M2P9) or legacy base64 payload once per open/code
  useEffect(() => {
    if (!open) return;

    const normalizedInitial = initialRoomCode ? normalizeRoomCode(initialRoomCode) : '';
    if (normalizedInitial && isShortRoomCode(normalizedInitial)) {
      if (autoJoinedCodeRef.current !== normalizedInitial) {
        autoJoinedCodeRef.current = normalizedInitial;
        setJoinCodeInput(normalizedInitial);
        void joinRoomByCode(normalizedInitial);
      }
      return;
    }

    if (incomingDuel && incomingDuel.cardIds.length > 0 && !room && autoJoinedCodeRef.current !== '__legacy__') {
      autoJoinedCodeRef.current = '__legacy__';
      // Legacy base64 share URL compatibility -> convert smoothly to a Scrolla server room
      void createArenaAwareRoom({
        hostId: myPlayerId,
        hostName: cleanNameRef.current,
        mode: '1v1',
        maxPlayers: 2,
        roundSeconds: 20,
        category: (incomingDuel.category as CategoryFilter) || 'all',
        questionCount: incomingDuel.questionCount || incomingDuel.cardIds.length || 5,
        cardIds: incomingDuel.cardIds,
      }).then((res) => {
        if (res.ok && res.room) {
          applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
          setPhase('lobby');
        }
      });
    }
  }, [
    open,
    initialRoomCode,
    incomingDuel,
    room,
    myPlayerId,
    joinRoomByCode,
    applyRoomSync,
  ]);

  // Load public quick-match lobbies and recent match history while in setup view
  useEffect(() => {
    if (!open || phase !== 'setup') return;
    let cancelled = false;
    setLoadingPublicRooms(true);
    void Promise.all([
      fetchPublicScrollaRooms({ limit: 8 }),
      fetchDuelMatchHistory(myPlayerId, 5),
    ]).then(([pubRes, histRes]) => {
      if (cancelled) return;
      setLoadingPublicRooms(false);
      if (pubRes.ok) setPublicRooms(pubRes.rooms);
      if (histRes.ok) setMatchHistory(histRes.history);
    });
    return () => {
      cancelled = true;
    };
  }, [open, phase, myPlayerId]);

  // Real-time room updates via SSE (`GET /api/duels/[code]/stream`), falling back to 2.5s ETag-aware polling on disconnect
  useEffect(() => {
    if (!open || phase !== 'lobby' || !room?.code || botLocalRoom) return;
    const roomCode = room.code;
    return subscribeToScrollaRoom(roomCode, myPlayerId, {
      shouldSkipPoll: () => busyActionRef.current === 'ready' || busyActionRef.current === 'start',
      onKicked: () => {
        clearPersistedDuelLobby();
        setRoom(null);
        setIsBotPractice(false);
        setBotLocalRoom(null);
        setPhase('setup');
        setCountdownSec(null);
        autoJoinedCodeRef.current = null;
        onClearRoomCode?.();
        setErrorMsg(t.duelErrRemovedByHost);
      },
      onRoom: (nextRoom, serverNowMs) => {
        if (busyActionRef.current === 'ready' || busyActionRef.current === 'start') return;
        applyRoomSync(nextRoom, serverNowMs);
      },
    });
  }, [open, phase, room?.code, botLocalRoom, myPlayerId, applyRoomSync, onClearRoomCode, t.duelErrRemovedByHost]);

  // Synchronized 5-second server-timestamp countdown & live Arena round timer
  useEffect(() => {
    if (!open || phase !== 'lobby' || !activeRoom) {
      setCountdownSec(null);
      return;
    }

    const activeIsArena = normalizeRoomMode(activeRoom.mode) === 'arena';

    const launchMatch = () => {
      if (activeIsArena) {
        // Arena runs live inside DuelModal (round-by-round + live podium)
        return;
      }
      if (matchLaunchedRef.current === activeRoom.code) return;
      matchLaunchedRef.current = activeRoom.code;
      clearPersistedDuelLobby();
      const opponent = activeRoom.players.find((p) => p.id !== myPlayerId);
      const isBotMatch = Boolean(
        botLocalRoom ||
          isBotPractice ||
          activeRoom.players.some((p) => p.id === BOT_PLAYER_ID)
      );
      const hasServerRoom = Boolean(
        room &&
          room.code === activeRoom.code &&
          isShortRoomCode(room.code) &&
          !isBotMatch
      );
      onStartDuel({
        factIds: activeRoom.cardIds,
        challengerName: opponent?.name || activeRoom.players[0]?.name || cleanName,
        targetScore: isBotMatch ? estimateTargetScore(activeRoom.questionCount) : 0,
        targetTimeSec: isBotMatch ? estimateTargetTime(activeRoom.questionCount) : undefined,
        kind: '1v1',
        duelId: hasServerRoom ? activeRoom.code : undefined,
        category: activeRoom.category,
        questionCount: activeRoom.questionCount,
        isBotPractice: isBotMatch,
        myPlayerId,
      });
    };

    if (activeRoom.status === 'started') {
      setCountdownSec(0);
      if (activeIsArena) {
        const tickArenaTimer = () => {
          const estimatedServerNow = botLocalRoom
            ? Date.now()
            : Date.now() + serverOffsetMsRef.current;
          setRoundRemainingSec(getArenaRoundRemainingSec(activeRoom, estimatedServerNow));
        };
        tickArenaTimer();
        const arenaTimer = window.setInterval(tickArenaTimer, 200);
        return () => window.clearInterval(arenaTimer);
      }
      launchMatch();
      return;
    }

    if (activeRoom.status !== 'countdown' || !activeRoom.startsAt) {
      setCountdownSec(null);
      return;
    }

    const targetMs = Date.parse(activeRoom.startsAt);
    if (!Number.isFinite(targetMs)) {
      setCountdownSec(null);
      return;
    }

    const tick = () => {
      const estimatedServerNow = botLocalRoom
        ? Date.now()
        : Date.now() + serverOffsetMsRef.current;
      const remainingMs = targetMs - estimatedServerNow;
      if (remainingMs <= 0) {
        setCountdownSec(0);
        if (activeIsArena) {
          setRoundRemainingSec(activeRoom.roundSeconds ?? 20);
          setRoom((prev) =>
            prev && prev.code === activeRoom.code && prev.status === 'countdown'
              ? { ...prev, status: 'started', currentRound: Math.max(1, prev.currentRound ?? 1) }
              : prev
          );
        } else {
          launchMatch();
        }
        return;
      }
      const nextSec = Math.min(5, Math.max(1, Math.ceil(remainingMs / 1000)));
      setCountdownSec(nextSec);
    };

    tick();
    const timer = window.setInterval(tick, 120);
    return () => window.clearInterval(timer);
  }, [open, phase, activeRoom, botLocalRoom, isBotPractice, room, myPlayerId, cleanName, onStartDuel]);

  const handleCreateRoom = async () => {
    onButtonPop();
    setErrorMsg(null);
    const chosenCardIds = pickDuelQuestionIds(
      allFacts,
      category,
      questionCount,
      `${myPlayerId}-${Date.now()}`
    );

    if (isBotPractice) {
      const nowIso = new Date().toISOString();
      const localRoom: ScrollaRoom = {
        code: 'LOCAL-BOT',
        mode: 'duel',
        category,
        questionCount: chosenCardIds.length || questionCount,
        cardIds: chosenCardIds,
        hostId: myPlayerId,
        players: [
          {
            id: myPlayerId,
            name: cleanName,
            emoji: '⚡',
            ready: false,
            score: null,
            finishedAt: null,
            joinedAt: nowIso,
          },
          createSimulatedBotPlayer(),
        ],
        kickedIds: [],
        status: 'lobby',
        startsAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      matchLaunchedRef.current = null;
      setRoom(null);
      setBotLocalRoom(localRoom);
      setPhase('lobby');
      return;
    }

    setBusyAction('create');
    const res = await createArenaAwareRoom({
      hostId: myPlayerId,
      hostName: cleanName,
      mode: roomMode,
      maxPlayers: roomMode === 'arena' ? arenaMaxPlayers : 2,
      roundSeconds: arenaRoundSeconds,
      category,
      questionCount,
      cardIds: chosenCardIds.length >= 2 ? chosenCardIds : undefined,
      isPublic: isPublicRoom,
    });
    setBusyAction(null);

    if (!res.ok || !res.room) {
      setErrorMsg(t.duelErrCreateFailed);
      return;
    }

    matchLaunchedRef.current = null;
    autoJoinedCodeRef.current = res.room.code;
    mutationSeqRef.current += 1;
    lastServerUpdatedMsRef.current = 0;
    setBotLocalRoom(null);
    applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
    setPhase('lobby');
  };

  const handleToggleSelfReady = async () => {
    if (!activeRoom) return;
    onButtonPop();
    const self = activeRoom.players.find((p) => p.id === myPlayerId);
    if (!self) return;
    const nextReady = !self.ready;

    if (botLocalRoom) {
      setBotLocalRoom((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((p) =>
                p.id === myPlayerId ? { ...p, ready: nextReady } : p
              ),
              updatedAt: new Date().toISOString(),
            }
          : prev
      );
      return;
    }

    if (!room) return;
    mutationSeqRef.current += 1;
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            players: prev.players.map((p) =>
              p.id === myPlayerId ? { ...p, ready: nextReady } : p
            ),
          }
        : prev
    );
    setBusyAction('ready');
    const res = await setSelfScrollaReady(room.code, myPlayerId, nextReady);
    setBusyAction(null);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
    } else {
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((p) =>
                p.id === myPlayerId ? { ...p, ready: !nextReady } : p
              ),
            }
          : prev
      );
      if (res.error) setErrorMsg(res.error);
    }
  };

  const handleKickOpponent = async (targetId: string) => {
    if (!activeRoom || activeRoom.hostId !== myPlayerId) return;
    onButtonPop();

    if (targetId === BOT_PLAYER_ID) {
      setIsBotPractice(false);
      if (botLocalRoom) {
        setBotLocalRoom((prev) =>
          prev
            ? {
                ...prev,
                players: prev.players.filter((p) => p.id !== BOT_PLAYER_ID),
                updatedAt: new Date().toISOString(),
              }
            : prev
        );
      }
      return;
    }

    if (!room) return;
    setBusyAction(`kick-${targetId}`);
    const res = await kickScrollaPlayer(room.code, myPlayerId, targetId);
    setBusyAction(null);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs);
    }
  };

  const handleHostStart = async () => {
    if (!activeRoom || activeRoom.hostId !== myPlayerId) return;
    onButtonPop();
    setErrorMsg(null);

    if (botLocalRoom || isBotPractice) {
      const everyoneReady =
        activeRoom.players.length === 2 && activeRoom.players.every((p) => p.ready);
      if (!everyoneReady) {
        setErrorMsg(t.duelErrReadyFirst);
        return;
      }
      const startsAt = new Date(Date.now() + 5000).toISOString();
      serverOffsetMsRef.current = 0;
      setBotLocalRoom({
        ...activeRoom,
        status: 'countdown',
        startsAt,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    if (!room) return;
    mutationSeqRef.current += 1;
    setBusyAction('start');
    const res = await startScrollaRoom(room.code, myPlayerId);
    setBusyAction(null);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
    } else if (res.error) {
      setErrorMsg(
        res.error === 'players_not_ready'
          ? t.duelErrBothMustReady
          : res.error === 'waiting_for_opponent'
            ? t.duelErrMinPlayers
            : res.error
      );
    }
  };

  const lobbyReactions = useMemo<GiphyReactionItemDisplay[]>(() => {
    if (!activeRoom) return [];
    return activeRoom.players
      .filter((player) => Boolean(player.reactionGif?.url))
      .map((player) => ({
        senderName: player.name,
        url: player.reactionGif!.url,
        title: player.reactionGif?.title,
        isSelf: player.id === myPlayerId,
      }));
  }, [activeRoom, myPlayerId]);

  const handleSendReaction = async (gif: ReactionGifSelection) => {
    if (!activeRoom || sendingReaction) return;
    onButtonPop();
    const sentAt = new Date().toISOString();

    if (botLocalRoom || !room || !isShortRoomCode(activeRoom.code)) {
      setBotLocalRoom((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((player) =>
                player.id === myPlayerId
                  ? {
                      ...player,
                      reactionGif: {
                        url: gif.url,
                        title: gif.title,
                        sentAt,
                      },
                    }
                  : player
              ),
              updatedAt: sentAt,
            }
          : prev
      );
      return;
    }

    setSendingReaction(true);
    const res = await sendScrollaReaction(activeRoom.code, myPlayerId, {
      url: gif.url,
      title: gif.title,
    });
    setSendingReaction(false);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs);
    }
  };

  const handleLeaveLobby = async () => {
    onButtonPop();
    clearPersistedDuelLobby();
    lastServerUpdatedMsRef.current = 0;
    const code = room?.code;
    setPhase('setup');
    setRoom(null);
    setBotLocalRoom(null);
    setIsBotPractice(false);
    setCountdownSec(null);
    setSelectedArenaOption({});
    setPodiumShareMsg(null);
    setShowReactionDrawer(false);
    setSendingReaction(false);
    autoJoinedCodeRef.current = null;
    onClearRoomCode?.();
    if (code) {
      void leaveScrollaRoom(code, myPlayerId);
    }
  };

  const duelUrl = useMemo(() => {
    if (!room || botLocalRoom) return '';
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://scrolly.live';
    return duelInviteUrl(room.code, lang === 'en' ? 'en' : 'tr', origin);
  }, [botLocalRoom, lang, room]);

  const handleCopyDuel = async () => {
    if (!duelUrl) return;
    onButtonPop();
    try {
      await navigator.clipboard.writeText(duelUrl);
    } catch {
      // Ignore clipboard failure
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyRoomCode = async () => {
    if (!activeRoom) return;
    const code = botLocalRoom && !room ? 'BOT-TEST' : activeRoom.code;
    onButtonPop();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Ignore clipboard failure
    }
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1600);
  };

  const isHost = Boolean(activeRoom && activeRoom.hostId === myPlayerId);
  const activeIsArena = Boolean(activeRoom && normalizeRoomMode(activeRoom.mode) === 'arena');
  const effectiveMaxPlayers = activeRoom
    ? activeRoom.maxPlayers ?? (activeIsArena ? 40 : 2)
    : 2;
  const effectiveRoundSeconds = activeRoom?.roundSeconds ?? 20;
  const bothSeated = Boolean(activeRoom && activeRoom.players.length >= 2);
  const allReady = Boolean(
    activeRoom &&
      bothSeated &&
      (activeIsArena ? true : activeRoom.players.every((p) => p.ready))
  );
  const readyCount = activeRoom ? activeRoom.players.filter((p) => p.ready).length : 0;
  const packPreviewItems = useMemo(
    () => (activeRoom ? resolveDuelPackItems(allFacts, activeRoom.cardIds, lang) : []),
    [activeRoom, allFacts, lang]
  );
  const arenaQuestions = useMemo(() => {
    if (!activeRoom) return [];
    const base = resolveFactsByIds(allFacts, activeRoom.cardIds);
    return base.map((item) => {
      const hydrated = hydratedArenaFacts[item.id];
      return hydrated ? mergeFactCardPreferRicher(item, hydrated) : item;
    });
  }, [activeRoom, allFacts, hydratedArenaFacts]);

  useEffect(() => {
    if (!open || !activeRoom || !activeIsArena || activeRoom.cardIds.length === 0) return;
    const missingIds = arenaQuestions
      .filter(
        (fact) =>
          (!isFactHydratedForLang(fact, lang) || !resolvePlayableDuelQuiz(fact, lang)) &&
          !attemptedHydrateIdsRef.current.has(fact.id)
      )
      .map((fact) => fact.id)
      .slice(0, 50);
    if (missingIds.length === 0) return;
    for (const id of missingIds) {
      attemptedHydrateIdsRef.current.add(id);
    }
    let cancelled = false;
    void hydrateFactsByIdsFromApi(missingIds).then((hydrated) => {
      if (cancelled || hydrated.length === 0) return;
      setHydratedArenaFacts((prev) => {
        const next = { ...prev };
        for (const item of hydrated) {
          next[item.id] = item;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [open, activeRoom, activeIsArena, arenaQuestions, lang]);
  const arenaStandings = useMemo(
    () => (activeRoom ? getArenaStandings(activeRoom) : []),
    [activeRoom]
  );

  const handleArenaAnswer = async (roundIndex: number, optionIndex: number) => {
    if (!activeRoom || busyAction === 'arena-answer') return;
    if (selectedArenaOption[roundIndex] !== undefined) return;
    onButtonPop();
    setSelectedArenaOption((prev) => ({ ...prev, [roundIndex]: optionIndex }));
    const elapsedInRound = Math.max(1, effectiveRoundSeconds - roundRemainingSec);

    if (!room || botLocalRoom) return;
    setBusyAction('arena-answer');
    const res = await postArenaRoomAction(activeRoom.code, {
      action: 'round_answer',
      playerId: myPlayerId,
      roundIndex,
      selectedOptionIndex: optionIndex,
      lang,
      elapsedSec: elapsedInRound,
    });
    setBusyAction(null);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
    }
  };

  const handleArenaNextRound = async () => {
    if (!activeRoom || !isHost || !room || busyAction === 'next-round') return;
    onButtonPop();
    mutationSeqRef.current += 1;
    setBusyAction('next-round');
    const res = await postArenaRoomAction(activeRoom.code, {
      action: 'next_round',
      playerId: myPlayerId,
    });
    setBusyAction(null);
    if (res.ok && res.room) {
      applyRoomSync(res.room, res.serverNowMs, { fromMutation: true });
    }
  };

  const handleShareArenaPodium = async () => {
    if (!activeRoom || sharingPodium) return;
    onButtonPop();
    setSharingPodium(true);
    setPodiumShareMsg(null);
    const ogUrl = buildOgImagePath(
      {
        kind: 'duel',
        code: activeRoom.code,
        mode: activeIsArena ? 'arena' : '1v1',
        lang,
      },
      'story'
    );
    try {
      const result = await shareOrDownloadOgStoryImage({
        ogUrl,
        filename: `scrolly-arena-${activeRoom.code}.png`,
        title: activeIsArena ? 'Scrolla Arena Podium' : 'Scrolla Duel',
        text: challengeText,
        url: duelUrl || 'https://scrolly.live',
      });
      if (result.method === 'shared') {
        setPodiumShareMsg(t.duelPodiumShared);
      } else if (result.method === 'downloaded') {
        setPodiumShareMsg(t.duelPodiumDownloaded);
      }
    } finally {
      setSharingPodium(false);
    }
  };

  const challengeText = activeRoom
    ? activeIsArena
      ? formatUiString(t.duelChallengeArena, {
          name: cleanName,
          max: effectiveMaxPlayers,
          code: activeRoom.code,
          count: activeRoom.questionCount,
          url: duelUrl,
        })
      : formatUiString(t.duelChallenge1v1, {
          name: cleanName,
          code: activeRoom.code,
          count: activeRoom.questionCount,
          url: duelUrl,
        })
    : '';

  const reduced = useReducedMotion() === true;
  const shellClass = isPage
    ? 'relative z-20 w-full flex-1 bg-cik-bg text-cik-text'
    : 'fixed inset-0 z-modal flex h-full w-full items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm';

  const panelClass = isPage
    ? 'relative mx-auto w-full max-w-5xl space-y-6 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-24 sm:px-6 lg:px-10 lg:py-8 lg:pb-12'
    : 'relative max-h-[86dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-cik-line bg-cik-bg-elevated p-6 pb-8 text-cik-text shadow-2xl';

  if (!open) return null;

  return (
        <div
          role={isPage ? 'region' : 'dialog'}
          aria-modal={isPage ? undefined : true}
          aria-label={t.duelTitle}
          data-testid="duel-modal"
          data-presentation={presentation}
          className={shellClass}
        >
          <motion.div
            initial={reduced || isPage ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? { duration: 0.15 } : { type: 'spring', stiffness: 380, damping: 38 }}
            className={panelClass}
          >
            {!isPage && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onClose}
                aria-label="Close"
                data-testid="duel-close-btn"
                className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-cik-surface-2 text-cik-text-2 hover:bg-cik-surface-2"
              >
                <X className="h-4 w-4" />
              </motion.button>
            )}

            {/* Editorial Scrolla Header */}
            <div className="flex items-center justify-between gap-3 border-b border-cik-line pb-5">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 p-1.5 shadow-sm ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:ring-indigo-500/30">
                  <img
                    src={STATE_ILLUSTRATION_PATHS.duelArena}
                    alt=""
                    aria-hidden="true"
                    width={36}
                    height={36}
                    loading="eager"
                    decoding="sync"
                    className="h-9 w-9 object-contain drop-shadow-sm"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-2xl font-bold tracking-tight text-cik-text">
                      {t.duelTitle}
                    </h2>
                    <span className="cik-caption-2 rounded-xl bg-cik-cta px-2.5 py-0.5 text-cik-on-cta">
                      {t.duelLiveBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-cik-text-2">
                    {t.duelSubtitle}
                  </p>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div
                data-testid="duel-error-banner"
                className="flex items-center gap-2 rounded-2xl border border-cik-line bg-cik-rose px-4 py-2.5 text-xs font-bold text-cik-rose-text"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {phase === 'setup' && (
              <div className={`grid grid-cols-1 items-start gap-6 ${isPage ? 'lg:grid-cols-12' : ''}`}>
                <section className={`space-y-4 rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm ${isPage ? 'lg:col-span-7' : ''}`}>
                <h3 className="font-display text-lg font-bold text-cik-text">{t.duelCreateTitle}</h3>

                {/* Room Mode Toggle: 1v1 Duel vs Scrolla Arena (3-40 Players) */}
                <div>
                  <p className="text-xs font-extrabold text-cik-text-2">
                    {t.duelRoomModeLabel}
                  </p>
                  <div data-testid="duel-mode-picker" className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="duel-mode-1v1"
                      onClick={() => {
                        onButtonPop();
                        setRoomMode('1v1');
                      }}
                      className={`flex min-h-11 flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left transition ${
                        roomMode === '1v1'
                          ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sticker'
                          : 'border-cik-line bg-cik-bg-elevated text-cik-text'
                      }`}
                    >
                      <span className="text-xs font-black">{t.duelMode1v1Title}</span>
                      <span className={`text-[11px] font-semibold ${roomMode === '1v1' ? 'text-cik-on-cta/90' : 'text-cik-text-2'}`}>
                        {t.duelMode1v1Desc}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="duel-mode-arena"
                      onClick={() => {
                        onButtonPop();
                        setRoomMode('arena');
                      }}
                      className={`flex min-h-11 flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left transition ${
                        roomMode === 'arena'
                          ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sticker'
                          : 'border-cik-line bg-cik-bg-elevated text-cik-text'
                      }`}
                    >
                      <span className="text-xs font-black">Scrolla Arena</span>
                      <span className={`text-[11px] font-semibold ${roomMode === 'arena' ? 'text-cik-on-cta/90' : 'text-cik-text-2'}`}>
                        {t.duelModeArenaDesc}
                      </span>
                    </button>
                  </div>
                </div>

                {roomMode === 'arena' && (
                  <div className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface-2 p-3.5">
                    <div>
                      <div className="flex items-center justify-between text-xs font-extrabold text-cik-text-2">
                        <span>{t.duelArenaMaxPlayers}</span>
                        <span className="font-mono text-cik-cta">{arenaMaxPlayers}</span>
                      </div>
                      <div data-testid="arena-max-players" className="mt-2 grid grid-cols-4 gap-2">
                        {ARENA_MAX_PRESETS.map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => {
                              onButtonPop();
                              setArenaMaxPlayers(cap);
                            }}
                            className={`h-9 rounded-xl border text-xs font-bold transition ${
                              arenaMaxPlayers === cap
                                ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                                : 'border-cik-line bg-cik-bg-elevated text-cik-text'
                            }`}
                          >
                            {cap}
                          </button>
                        ))}
                      </div>
                      <input
                        type="range"
                        min={3}
                        max={40}
                        value={arenaMaxPlayers}
                        aria-label={t.duelArenaMaxPlayersAria}
                        onChange={(e) => setArenaMaxPlayers(Number(e.target.value))}
                        className="mt-2 w-full accent-cik-cta"
                      />
                    </div>

                    <div>
                      <p className="text-xs font-extrabold text-cik-text-2">
                        {t.duelArenaRoundSeconds}
                      </p>
                      <div data-testid="arena-round-seconds" className="mt-2 grid grid-cols-4 gap-2">
                        {ARENA_ROUND_SEC_PRESETS.map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => {
                              onButtonPop();
                              setArenaRoundSeconds(sec);
                            }}
                            className={`h-9 rounded-xl border text-xs font-bold transition ${
                              arenaRoundSeconds === sec
                                ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                                : 'border-cik-line bg-cik-bg-elevated text-cik-text'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Nickname */}
                <div>
                  <label
                    htmlFor="duel-nickname-input"
                    className="block text-xs font-extrabold text-cik-text-2"
                  >
                    {t.duelNameLabel}
                  </label>
                  <input
                    id="duel-nickname-input"
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    maxLength={24}
                    className="mt-1.5 h-11 w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 text-sm font-bold text-cik-text focus:border-violet-500 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
                  />
                </div>

                {/* Category + Count + Create */}
                <div>
                  <label
                    htmlFor="duel-category-trigger"
                    className="block text-xs font-extrabold text-cik-text-2"
                  >
                    {t.duelArenaTopicLabel}
                  </label>
                  <div ref={topicDropdownRef} data-testid="duel-category-picker" className="relative mt-2">
                    <button
                      id="duel-category-trigger"
                      ref={topicBtnRef}
                      type="button"
                      data-testid="duel-category-trigger"
                      aria-haspopup="menu"
                      aria-expanded={topicMenuOpen}
                      onClick={() => {
                        onButtonPop();
                        setTopicMenuOpen((prev) => !prev);
                      }}
                      className="flex h-11 w-full items-center justify-between rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 text-sm font-semibold text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <img
                          src={selectedCategoryMeta.iconPath}
                          alt=""
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                        <span className="truncate">{selectedCategoryMeta.label[lang]}</span>
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 opacity-70 transition-transform duration-150 ${
                          topicMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {topicMenuOpen && (
                      <div
                        role="menu"
                        aria-label={t.duelArenaTopicLabel}
                        data-testid="duel-category-menu"
                        className="absolute left-0 top-full z-40 mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-cik-line bg-cik-bg-elevated/95 p-1.5 shadow-e3 backdrop-blur-md"
                      >
                        {CATEGORY_SELECTOR_OPTIONS.map((cat) => {
                          const active = category === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              data-testid={`duel-category-${cat.id}`}
                              onClick={() => {
                                onButtonPop();
                                setCategory(cat.id);
                                setTopicMenuOpen(false);
                                topicBtnRef.current?.focus();
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus ${
                                active
                                  ? 'bg-cik-cta text-cik-on-cta'
                                  : 'text-cik-text hover:bg-cik-surface-2'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <img
                                  src={cat.iconPath}
                                  alt=""
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 object-contain"
                                />
                                <span className="truncate">{cat.label[lang]}</span>
                              </span>
                              {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-extrabold text-cik-text-2">
                    {t.duelQuestionCountLabel}
                  </p>
                  <div data-testid="duel-count-picker" className="mt-2 grid grid-cols-4 gap-2">
                    {DUEL_QUESTION_COUNTS.map((count) => {
                      const active = questionCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          data-testid={`duel-count-${count}`}
                          onClick={() => {
                            onButtonPop();
                            setQuestionCount(count);
                          }}
                          className={`inline-flex h-10 w-full items-center justify-center rounded-xl border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cik-focus ${
                            active
                              ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                              : 'border-cik-line bg-cik-bg-elevated text-cik-text'
                          }`}
                        >
                          {count}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-cik-text">
                      {t.duelPublicLobbyToggleTitle}
                    </p>
                    <p className="text-[11px] text-cik-text-2">
                      {t.duelPublicLobbyToggleDesc}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="duel-public-toggle"
                    checked={isPublicRoom}
                    onChange={(e) => {
                      onButtonPop();
                      setIsPublicRoom(e.target.checked);
                    }}
                    className="h-4 w-4 shrink-0 accent-cik-cta"
                  />
                </label>

                <div className="pt-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    disabled={busyAction === 'create'}
                    onClick={() => void handleCreateRoom()}
                    data-testid="duel-create-lobby-btn"
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-cik-cta px-4 text-sm font-semibold text-cik-on-cta shadow-sticker disabled:opacity-60"
                  >
                    <Swords className="h-4 w-4 shrink-0" />
                    <span>
                      {busyAction === 'create' ? t.duelCreatingRoomBtn : t.duelCreateRoomBtn}
                    </span>
                  </motion.button>
                </div>
                </section>

                {/* Right Column: Join by 6-Digit Code + How It Works + Recent Stats */}
                <div className={`space-y-5 ${isPage ? 'lg:col-span-5' : ''}`}>
                  <section className="space-y-4 rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm">
                    <p className="font-display text-lg font-bold text-cik-text">{t.duelJoinTitle}</p>
                    <p className="text-xs leading-relaxed text-cik-text-2">
                      {t.duelJoinHelp}
                    </p>
                    <div className="flex flex-wrap items-stretch gap-2 sm:flex-nowrap">
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (/[/:?=.\s]/.test(val)) {
                            const extracted = extractInviteCode(val, 'duel');
                            if (isShortRoomCode(extracted)) {
                              setJoinCodeInput(extracted);
                              return;
                            }
                            setJoinCodeInput(val.slice(0, 300));
                            return;
                          }
                          setJoinCodeInput(val.slice(0, 300));
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData?.getData('text');
                          if (!pasted) return;
                          const extracted = extractInviteCode(pasted, 'duel');
                          e.preventDefault();
                          setJoinCodeInput(
                            isShortRoomCode(extracted) ? extracted : pasted.trim().slice(0, 300)
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (busyAction !== 'join' && joinCodeInput.trim().length > 0) {
                              void joinRoomByCode(joinCodeInput);
                            }
                          }
                        }}
                        placeholder={t.duelJoinInputPlaceholder}
                        maxLength={300}
                        data-testid="duel-join-code-input"
                        aria-label={t.duelJoinTitle}
                        className="h-11 min-w-0 flex-1 basis-[12rem] rounded-xl border border-cik-line bg-cik-bg-elevated px-4 font-mono text-sm font-semibold text-cik-text focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
                      />
                      <button
                        type="button"
                        disabled={busyAction === 'join' || !joinCodeInput.trim()}
                        data-testid="duel-join-code-btn"
                        onClick={() => {
                          if (busyAction === 'join') return;
                          void joinRoomByCode(joinCodeInput);
                        }}
                        className={`flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60 sm:w-auto ${
                          isShortRoomCode(extractInviteCode(joinCodeInput, 'duel') || joinCodeInput)
                            ? 'bg-cik-cta text-cik-on-cta shadow-sm'
                            : 'border border-cik-line bg-cik-bg-elevated text-cik-text shadow-sm'
                        }`}
                      >
                        <LogIn size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{t.duelJoinActionBtn}</span>
                      </button>
                    </div>
                  </section>

                  {/* Public Quick-Match Lobbies */}
                  <section
                    data-testid="duel-public-lobbies"
                    className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-cik-cta">
                        {t.duelOpenLobbiesTitle}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setLoadingPublicRooms(true);
                          void fetchPublicScrollaRooms({ limit: 8 }).then((res) => {
                            setLoadingPublicRooms(false);
                            if (res.ok) setPublicRooms(res.rooms);
                          });
                        }}
                        className="text-[11px] font-bold text-cik-text-2 underline-offset-2 hover:text-cik-text hover:underline"
                      >
                        {t.duelOpenLobbiesRefresh}
                      </button>
                    </div>
                    {loadingPublicRooms ? (
                      <p className="text-xs text-cik-text-2">
                        {t.duelOpenLobbiesLoading}
                      </p>
                    ) : publicRooms.length === 0 ? (
                      <p className="text-xs text-cik-text-2">
                        {t.duelOpenLobbiesEmpty}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {publicRooms.map((pub) => {
                          const host = pub.players.find((p) => p.id === pub.hostId) ?? pub.players[0];
                          const isArena = normalizeRoomMode(pub.mode) === 'arena';
                          const maxCap = pub.maxPlayers ?? (isArena ? 40 : 2);
                          return (
                            <div
                              key={pub.code}
                              data-testid={`public-lobby-${pub.code}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-cik-text">
                                  {host?.name || pub.code} · {isArena ? 'Arena' : '1v1'}
                                </p>
                                <p className="text-[11px] text-cik-text-2">
                                  {pub.players.length}/{maxCap} · {pub.questionCount}{' '}
                                  {t.duelOpenLobbiesQuestionsShort} · #{pub.code}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={busyAction === 'join'}
                                onClick={() => void joinRoomByCode(pub.code)}
                                className="shrink-0 rounded-xl bg-cik-cta px-3 py-1.5 text-xs font-bold text-cik-on-cta disabled:opacity-50"
                              >
                                {t.duelOpenLobbiesJoinBtn}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Recent Match History */}
                  {matchHistory.length > 0 && (
                    <section
                      data-testid="duel-match-history"
                      className="space-y-2.5 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm"
                    >
                      <p className="text-xs font-bold uppercase tracking-wide text-cik-text-2">
                        {t.duelMatchHistoryTitle}
                      </p>
                      <div className="space-y-2">
                        {matchHistory.map((item) => (
                          <div
                            key={item.roomCode}
                            className="flex items-center justify-between gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-extrabold text-cik-text">
                                🏆 {item.winnerName || '—'} · #{item.roomCode}
                              </p>
                              <p className="text-[11px] text-cik-text-2">
                                {item.mode === 'arena' ? 'Arena' : '1v1'} ·{' '}
                                {item.participants.length}{' '}
                                {t.duelMatchHistoryPlayersLabel}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono font-black text-cik-cta">
                              {item.participants[0]?.score ?? 0} XP
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wide text-cik-cta">
                      {t.duelHowItWorksTitle}
                    </p>
                    <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-cik-text-2">
                      <li className="flex items-start gap-2.5">
                        <span className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                          1
                        </span>
                        <span>{t.duelHowItWorksStep1}</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                          2
                        </span>
                        <span>{t.duelHowItWorksStep2}</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                          3
                        </span>
                        <span>{t.duelHowItWorksStep3}</span>
                      </li>
                    </ol>
                  </section>

                  <section className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wide text-cik-text-2">
                      {t.duelArenaStatsTitle}
                    </p>
                    <div className="mt-3 grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-cik-line bg-cik-surface-2 p-3 text-center">
                        <Trophy size={15} className="mx-auto text-cik-cta" aria-hidden="true" />
                        <p className="tabular-nums mt-1 text-sm font-extrabold text-cik-text">
                          {userXp.toLocaleString()}
                        </p>
                        <p className="text-[11px] text-cik-text-2">{t.duelStatTotalXp}</p>
                      </div>
                      <div className="rounded-xl border border-cik-line bg-cik-surface-2 p-3 text-center">
                        <Flame size={15} className="mx-auto text-amber-500" aria-hidden="true" />
                        <p className="tabular-nums mt-1 text-sm font-extrabold text-cik-text">
                          {streakDays}
                        </p>
                        <p className="text-[11px] text-cik-text-2">{t.duelStatStreak}</p>
                      </div>
                      <div className="rounded-xl border border-cik-line bg-cik-surface-2 p-3 text-center">
                        <Swords size={15} className="mx-auto text-emerald-600" aria-hidden="true" />
                        <p className="tabular-nums mt-1 text-sm font-extrabold text-cik-text">
                          {weeklyXp.toLocaleString()}
                        </p>
                        <p className="text-[11px] text-cik-text-2">
                          {t.duelStatWeeklyXp}
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {phase === 'lobby' && activeRoom && (
              <div className={`grid grid-cols-1 items-start gap-6 ${isPage ? 'lg:grid-cols-12' : ''}`}>
                <div className={`space-y-4 ${isPage ? 'lg:col-span-7' : ''}`}>
                {/* Room code badge */}
                <div
                  data-testid="duel-lobby-meta"
                  className="flex items-center justify-between gap-4 rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm"
                >
                  <div>
                    <p className="cik-footnote text-cik-text-2">
                      {botLocalRoom && !room ? t.duelLocalPracticeMode : t.duelRoomCodeLabel}
                    </p>
                    <button
                      type="button"
                      data-testid="duel-room-code"
                      onClick={() => void handleCopyRoomCode()}
                      className="mt-1 block bg-transparent text-left font-mono text-[28px] leading-[34px] tracking-[0.16em] text-cik-text focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
                    >
                      {botLocalRoom && !room ? 'BOT-TEST' : activeRoom.code}
                    </button>
                  </div>
                  <div className="text-right text-xs font-bold text-cik-text-2">
                    <p>
                      {activeIsArena ? `Arena · ${activeRoom.players.length}/${effectiveMaxPlayers}` : '1v1'} ·{' '}
                      {activeRoom.questionCount} {t.duelQuestionsShort}
                    </p>
                    <p className="cik-caption-2 uppercase">
                      {activeIsArena ? `${effectiveRoundSeconds}s · ` : ''}
                      {activeRoom.category === 'all'
                        ? t.duelCategoryMixed
                        : CATEGORY_SELECTOR_OPTIONS.find((c) => c.id === activeRoom.category)?.label[lang] ||
                          CATEGORIES.find((c) => c.id === activeRoom.category)?.label[lang] ||
                          activeRoom.category}
                    </p>
                  </div>
                </div>

                {/* Human-readable Shared Pack ("Ortak paket") preview — never raw IDs */}
                <div
                  data-testid="duel-shared-pack"
                  className="rounded-2xl border border-cik-line bg-cik-surface px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2 cik-caption-2 font-black uppercase tracking-wider text-cik-text-3">
                    <span>{t.duelSharedPackLabel}</span>
                    <span>
                      {activeRoom.questionCount} {t.duelCardsShort}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-bold leading-relaxed text-cik-text">
                    {packPreviewItems.join(' · ')}
                  </p>
                </div>

                {/* Synchronized 5-second countdown spotlight */}
                {countdownSec !== null && countdownSec > 0 && (
                  <motion.div
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    data-testid="duel-countdown-banner"
                    className="flex flex-col items-center justify-center rounded-2xl border-2 border-cik-line bg-cik-cta px-4 py-4 text-center text-cik-on-cta shadow-sticker"
                  >
                    <p className="inline-flex items-center gap-1.5 cik-caption-2 font-black uppercase tracking-widest text-cik-on-cta">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{t.duelArenaStarting}</span>
                    </p>
                    <p
                      data-testid="duel-countdown-number"
                      className="mt-1 font-display text-4xl font-black tabular-nums drop-shadow"
                    >
                      {countdownSec}
                    </p>
                  </motion.div>
                )}

                {/* Live Arena Match & Podium Stage (when mode === 'arena' && status === 'started') */}
                {activeIsArena && activeRoom.status === 'started' ? (
                  <div data-testid="arena-live-stage" className="space-y-3">
                    {(() => {
                      const activeRound = Math.max(1, Number(activeRoom.currentRound) || 1);
                      const isFinished = activeRound > activeRoom.questionCount;
                      const currentFact = arenaQuestions[activeRound - 1];
                      const currentQuiz = resolvePlayableDuelQuiz(currentFact, lang);
                      const chosenOpt = selectedArenaOption[activeRound];
                      const answeredThisRound = activeRoom.players.filter(
                        (p) => (p.lastAnsweredRound ?? 0) >= activeRound
                      ).length;

                      return (
                        <>
                          {!isFinished && currentFact && currentQuiz ? (
                            <div className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-e1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="rounded-xl bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                  {formatUiString(t.duelRoundProgress, {
                                    current: activeRound,
                                    total: activeRoom.questionCount,
                                  })}
                                </span>
                                <span
                                  data-testid="arena-round-timer"
                                  className={`inline-flex items-center gap-1 rounded-pill px-3 py-1 font-mono text-xs font-black tabular-nums ${
                                    roundRemainingSec <= 5
                                      ? 'bg-cik-rose text-cik-rose-text'
                                      : 'bg-cik-butter text-cik-butter-text'
                                  }`}
                                >
                                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{roundRemainingSec}s</span>
                                </span>
                              </div>

                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-cik-surface-2">
                                <div
                                  className="h-full rounded-full bg-cik-cta transition-all duration-200"
                                  style={{
                                    width: `${Math.max(
                                      0,
                                      Math.min(100, (roundRemainingSec / effectiveRoundSeconds) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>

                              <p className="text-sm font-extrabold leading-snug text-cik-text">
                                {currentQuiz.question}
                              </p>

                              <div className="space-y-2">
                                {currentQuiz.options.map((opt, optIdx) => {
                                  const isPicked = chosenOpt === optIdx;
                                  const isCorrectOpt = currentQuiz.correctIndex === optIdx;
                                  const revealed = chosenOpt !== undefined || roundRemainingSec <= 0;
                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      disabled={revealed || busyAction === 'arena-answer'}
                                      onClick={() =>
                                        void handleArenaAnswer(activeRound, optIdx)
                                      }
                                      className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs font-bold transition ${
                                        revealed
                                          ? isCorrectOpt
                                            ? 'border-cik-mint-text bg-cik-mint text-cik-mint-text'
                                            : isPicked
                                              ? 'border-cik-rose-text bg-cik-rose text-cik-rose-text'
                                              : 'border-cik-line bg-cik-surface-2 text-cik-text-2 opacity-70'
                                              : 'border-cik-line bg-cik-bg-elevated text-cik-text hover:bg-cik-surface-2'
                                      }`}
                                    >
                                      <span>{opt}</span>
                                      {revealed && isCorrectOpt ? (
                                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                      ) : null}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-bold text-cik-text-2">
                                <span>
                                  {formatUiString(t.duelAnsweredCount, {
                                    answered: answeredThisRound,
                                    total: activeRoom.players.length,
                                  })}
                                </span>
                                {isHost ? (
                                  <button
                                    type="button"
                                    disabled={busyAction === 'next-round'}
                                    data-testid="arena-next-round-btn"
                                    onClick={() => void handleArenaNextRound()}
                                    className="rounded-pill bg-cik-cta px-3.5 py-1.5 text-xs font-black text-cik-on-cta shadow-sticker disabled:opacity-50"
                                  >
                                    {activeRound >= activeRoom.questionCount
                                      ? t.duelFinalPodiumBtn
                                      : t.duelNextRoundBtn}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : !isFinished && currentFact ? (
                            <div
                              data-testid="arena-round-hydrating"
                              className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface p-4 text-center shadow-e1"
                            >
                              <p className="text-xs font-bold text-cik-text-2">
                                {({ tr: 'Soru hazırlanıyor…', en: 'Loading question…' } as Record<Language, string>)[lang]}
                              </p>
                            </div>
                          ) : null}

                          {/* Live Arena Podium UI */}
                          <div
                            data-testid="arena-podium"
                            className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-e1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Crown className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                                <h3 className="text-sm font-black text-cik-text">
                                  {isFinished
                                    ? t.duelFinalArenaPodiumTitle
                                    : t.duelLiveArenaPodiumTitle}
                                </h3>
                              </div>
                              <span className="rounded-pill bg-cik-surface-2 px-2.5 py-1 font-mono text-[11px] font-bold text-cik-text-2">
                                {arenaStandings.length}/{effectiveMaxPlayers}
                              </span>
                            </div>

                            {arenaStandings.length > 0 ? (
                              <div className="grid grid-cols-3 gap-2 pt-1">
                                {[1, 0, 2].map((rankIdx) => {
                                  const p = arenaStandings[rankIdx];
                                  if (!p) {
                                    return (
                                      <div
                                        key={rankIdx}
                                        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cik-line bg-cik-surface-2 p-2.5 text-center opacity-60"
                                      >
                                        <span className="text-xs font-black text-cik-text-3">
                                          #{rankIdx + 1}
                                        </span>
                                      </div>
                                    );
                                  }
                                  const medal = rankIdx === 0 ? '🥇' : rankIdx === 1 ? '🥈' : '🥉';
                                  return (
                                    <div
                                      key={p.id}
                                      className={`flex flex-col items-center justify-center rounded-2xl border p-2.5 text-center ${
                                        rankIdx === 0
                                          ? 'border-cik-cta bg-indigo-50 shadow-sm dark:bg-indigo-500/15'
                                          : 'border-cik-line bg-cik-bg-elevated'
                                      }`}
                                    >
                                      <span className="text-lg">{medal}</span>
                                      <span className="mt-1 max-w-full truncate text-xs font-black text-cik-text">
                                        {p.name}
                                      </span>
                                      <span className="mt-0.5 font-mono text-xs font-extrabold text-cik-cta">
                                        {p.score ?? 0} XP
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}

                            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                              {arenaStandings.map((p, idx) => (
                                <div
                                  key={p.id}
                                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold ${
                                    p.id === myPlayerId
                                      ? 'border-cik-cta bg-indigo-50/70 text-cik-text dark:bg-indigo-500/15'
                                      : 'border-cik-line bg-cik-surface-2 text-cik-text-2'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <span className="w-5 font-mono text-cik-text-3">#{idx + 1}</span>
                                    <span className="truncate text-cik-text">{p.name}</span>
                                  </span>
                                  <span className="font-mono font-black text-cik-cta">
                                    {p.score ?? 0} XP
                                  </span>
                                </div>
                              ))}
                            </div>

                            <button
                              type="button"
                              disabled={sharingPodium}
                              data-testid="arena-share-podium-btn"
                              onClick={() => void handleShareArenaPodium()}
                              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-xs font-black text-cik-on-cta shadow-sticker disabled:opacity-60"
                            >
                              <Share2 className="h-4 w-4" aria-hidden="true" />
                              <span>
                                {sharingPodium
                                  ? t.duelPreparingPodiumBtn
                                  : t.duelSharePodiumBtn}
                              </span>
                            </button>
                            {podiumShareMsg ? (
                              <p className="text-center text-xs font-bold text-cik-mint-text">
                                {podiumShareMsg}
                              </p>
                            ) : null}
                            {isFinished ? (
                              <AdSlot variant="result-banner" lang={lang} className="mt-2" />
                            ) : null}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                ) : null}

                {/* Players list (2 slots in 1v1, up to 40 in Arena) */}
                {(!activeIsArena || activeRoom.status !== 'started') && (
                  <>
                <div data-testid="duel-lobby-players" className={isPage ? 'space-y-2' : 'max-h-72 space-y-2 overflow-y-auto pr-0.5'}>
                  {activeRoom.players.map((player) => {
                    const isMe = player.id === myPlayerId;
                    const playerIsHost = player.id === activeRoom.hostId;
                    return (
                      <div
                        key={player.id}
                        data-testid={`duel-player-${player.id}`}
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 ${
                          isMe
                            ? 'border-cik-cta bg-indigo-50/70 dark:bg-indigo-500/15'
                            : 'border-cik-line bg-cik-surface'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cik-surface-2 text-lg">
                            {player.id === BOT_PLAYER_ID || player.emoji === '🤖' ? (
                              <Bot className="h-5 w-5 text-cik-cta" aria-hidden="true" />
                            ) : player.emoji && player.emoji !== '⚡' ? (
                              player.emoji
                            ) : (
                              <Zap className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="cik-headline text-cik-text">
                                {player.name}
                              </p>
                              {isMe && (
                                <span className="rounded-full bg-cik-cta px-1.5 py-0.5 cik-caption-2 font-black text-cik-on-cta">
                                  {t.youTag}
                                </span>
                              )}
                              {playerIsHost && (
                                <span
                                  data-testid="duel-host-badge"
                                  className="inline-flex items-center gap-1 rounded-full bg-cik-butter px-2 py-0.5 cik-caption-2 font-black text-cik-butter-text"
                                >
                                  <Crown className="h-3 w-3" />
                                  <span>{t.duelRoomLeaderBadge}</span>
                                </span>
                              )}
                            </div>
                            <p className="inline-flex items-center gap-1 cik-caption-2 font-bold text-cik-text-2">
                              {player.ready ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cik-mint-text" aria-hidden="true" />
                                  <span>{t.duelPlayerReady}</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="h-3.5 w-3.5 shrink-0 text-cik-butter-text" aria-hidden="true" />
                                  <span>{t.duelPlayerGettingReady}</span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {player.reactionGif?.url && (
                            <div
                              data-testid={`duel-player-reaction-${player.id}`}
                              title={player.reactionGif.title || player.name}
                              className="flex shrink-0 items-center overflow-hidden rounded-xl border border-cik-line bg-cik-bg-elevated p-0.5 shadow-sm"
                            >
                              <img
                                src={player.reactionGif.url}
                                alt={player.reactionGif.title || player.name}
                                className="h-8 w-11 rounded-lg object-cover bg-cik-surface-2"
                              />
                            </div>
                          )}
                          {isMe ? (
                            <button
                              type="button"
                              disabled={busyAction === 'ready' || activeRoom.status === 'countdown'}
                              data-testid="duel-ready-toggle"
                              onClick={() => void handleToggleSelfReady()}
                              className={`min-h-11 rounded-full px-3.5 text-xs font-black transition ${
                                player.ready
                                  ? 'border border-cik-mint-text/30 bg-cik-mint text-cik-mint-text shadow-sm'
                                  : 'bg-cik-cta text-cik-on-cta shadow-sticker hover:brightness-105'
                              }`}
                            >
                              {player.ready ? t.duelSelfReadyBtn : t.duelSelfReadyUpBtn}
                            </button>
                          ) : (
                            <>
                              <span
                                data-testid={`duel-opponent-status-${player.id}`}
                                className={`rounded-full px-2.5 py-1 cik-caption-2 font-extrabold ${
                                  player.ready
                                    ? 'bg-cik-mint text-cik-mint-text'
                                    : 'bg-cik-surface-2 text-cik-text-2'
                                }`}
                              >
                                {player.ready ? t.duelOpponentReady : t.duelOpponentWaiting}
                              </span>
                              {isHost && activeRoom.status === 'lobby' && (
                                <button
                                  type="button"
                                  disabled={busyAction === `kick-${player.id}`}
                                  data-testid="duel-kick-btn"
                                  onClick={() => void handleKickOpponent(player.id)}
                                  title={t.duelKickTitle}
                                  className="inline-flex min-h-11 items-center gap-1 rounded-full border border-cik-line bg-cik-rose px-2.5 cik-caption-2 font-extrabold text-cik-rose-text hover:bg-cik-rose"
                                >
                                  <UserMinus className="h-3.5 w-3.5" />
                                  <span>{t.duelKickBtn}</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {activeRoom.players.length < effectiveMaxPlayers && (
                    <div
                      data-testid="duel-waiting-slot"
                      className="space-y-2 rounded-2xl border border-dashed border-cik-line bg-cik-surface px-3.5 py-3 text-xs font-bold text-cik-text-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <Users className="h-4 w-4 text-violet-500 shrink-0" />
                          <span>
                            {activeIsArena
                              ? formatUiString(t.duelWaitingArenaPlayers, {
                                  max: effectiveMaxPlayers,
                                })
                              : t.duelWaitingOpponent}
                          </span>
                        </span>
                        <span className="font-mono cik-caption-2 font-black text-cik-text-2">
                          {activeRoom.players.length}/{effectiveMaxPlayers}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <p
                  data-testid="duel-ready-status"
                  className="text-center text-xs font-extrabold text-cik-text-2"
                >
                  {activeIsArena
                    ? formatUiString(t.duelArenaReadySummary, {
                        current: activeRoom.players.length,
                        max: effectiveMaxPlayers,
                        ready: readyCount,
                      })
                    : formatUiString(t.duel1v1ReadySummary, {
                        ready: readyCount,
                      })}
                </p>

                {/* Host-only Start Button (requires 2 seated & both ready) */}
                {isHost ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    disabled={!allReady || activeRoom.status === 'countdown' || busyAction === 'start'}
                    onClick={() => void handleHostStart()}
                    data-testid="start-duel-btn"
                    className="cik-headline flex w-full min-h-12 items-center justify-center gap-2 rounded-xl bg-cik-cta px-4 text-cik-on-cta shadow-sm hover:bg-cik-cta-pressed disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play className="h-4 w-4 shrink-0 fill-current" />
                    <span>
                      {activeRoom.status === 'countdown'
                        ? formatUiString(t.duelStartingCountdownBtn, {
                            sec: countdownSec ?? 5,
                          })
                        : allReady
                          ? t.duelStartGameBtn
                          : !bothSeated
                            ? t.duelWaitingForPlayersBtn
                            : t.duelBothPlayersMustReadyBtn}
                    </span>
                  </motion.button>
                ) : (
                  <div
                    data-testid="duel-guest-wait-banner"
                    className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-center text-xs font-bold text-cik-text dark:border-indigo-500/30 dark:bg-indigo-500/15"
                  >
                    {activeRoom.status === 'countdown' ? (
                      <span className="inline-flex items-center justify-center gap-1.5 tabular-nums">
                        <Rocket className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {formatUiString(t.duelGuestLeaderStarted, {
                            sec: countdownSec ?? 5,
                          })}
                        </span>
                      </span>
                    ) : allReady ? (
                      <span className="inline-flex items-center justify-center gap-1.5">
                        <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.duelGuestWaitingLeader}</span>
                      </span>
                    ) : (
                      t.duelGuestTapReady
                    )}
                  </div>
                )}
                  </>
                )}
                </div>

                {/* Right Lobby Column: Invite Link, GIF Reactions & Leave */}
                <div className={`space-y-4 ${isPage ? 'lg:col-span-5' : ''}`}>
                  <div className="space-y-3 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wide text-cik-text-2">
                      {t.duelInviteLinkTitle}
                    </p>
                    <div className="rounded-xl border border-cik-line bg-cik-surface-2 p-3">
                      <p
                        data-testid="duel-link-preview"
                        className="truncate font-mono text-xs font-bold text-cik-text"
                      >
                        {duelUrl}
                      </p>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => void handleCopyDuel()}
                      data-testid="copy-duel-link-btn"
                      className={`flex w-full min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${
                        copied
                          ? 'bg-cik-mint text-cik-mint-text'
                          : 'border border-cik-line bg-cik-bg-elevated text-cik-text hover:bg-cik-surface-2'
                      }`}
                    >
                      {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                      <span>{copied ? t.duelLinkCopied : t.duelCopyLinkBtn}</span>
                    </motion.button>

                    <div className="grid grid-cols-2 gap-2.5">
                      <motion.a
                        href={`https://wa.me/?text=${encodeURIComponent(challengeText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        whileTap={{ scale: 0.94 }}
                        onClick={onButtonPop}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-cta px-3 py-2.5 text-center text-xs font-bold text-cik-on-cta"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" />
                        <span>{t.duelShareWhatsapp}</span>
                      </motion.a>
                      <motion.a
                        href={`https://x.com/intent/post?text=${encodeURIComponent(challengeText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        whileTap={{ scale: 0.94 }}
                        onClick={onButtonPop}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-cik-text px-3 py-2.5 text-center text-xs font-bold text-cik-bg"
                      >
                        <Share2 className="h-4 w-4 shrink-0" />
                        <span>{t.duelShareX}</span>
                      </motion.a>
                    </div>
                  </div>

                  {/* Reactions drawer card */}
                  <div className="space-y-2 rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm">
                    <button
                      type="button"
                      data-testid="duel-reaction-drawer-toggle"
                      onClick={() => {
                        onButtonPop();
                        setShowReactionDrawer((prev) => !prev);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-xs font-bold text-cik-text transition hover:border-indigo-300 dark:hover:border-indigo-500/40"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Film className="h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
                        <span>{t.duelSendReactionGif}</span>
                      </span>
                      <span className="cik-caption-2 font-black text-cik-cta">
                        {showReactionDrawer ? t.duelHideLabel : t.duelOpenLabel}
                      </span>
                    </button>

                    {showReactionDrawer && (
                      <GiphyReactionPicker
                        compact
                        lang={lang}
                        onSelectGif={handleSendReaction}
                        recentReactions={lobbyReactions}
                        sending={sendingReaction}
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="duel-back-setup-btn"
                    onClick={() => void handleLeaveLobby()}
                    className="w-full rounded-xl border border-cik-line bg-cik-surface px-4 py-2.5 text-center text-xs font-bold text-cik-text-2 transition hover:bg-cik-surface-2 hover:text-cik-text"
                  >
                    {t.duelLeaveRoomBtn}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
          <Toast message={codeCopied ? t.duelCodeCopied : copied ? t.duelLinkCopied : null} />
        </div>
  );
}
