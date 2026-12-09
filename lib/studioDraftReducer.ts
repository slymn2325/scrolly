import type {
  StoryBrandTheme,
  StoryCardItem,
  StoryCtaConfig,
  StoryTheme,
} from '@/types/story';

export const MAX_HISTORY_DEPTH = 50;
export const TYPING_COALESCE_MS = 600;

export interface StudioDraftSnapshot {
  title: string;
  sourceUrl: string;
  theme: StoryTheme;
  ctaConfig: StoryCtaConfig;
  brandTheme: StoryBrandTheme;
  isPublic: boolean;
  allowEmbed: boolean;
  allowedDomainsInput: string;
  cards: StoryCardItem[];
  selectedCardId: string;
}

export interface StudioDraftHistoryState {
  past: StudioDraftSnapshot[];
  present: StudioDraftSnapshot;
  future: StudioDraftSnapshot[];
  lastEditKey: string | null;
  lastEditAt: number;
  baselineSignature: string;
}

export type StudioDraftAction =
  | {
      type: 'UPDATE_DRAFT';
      updater: (draft: StudioDraftSnapshot) => StudioDraftSnapshot;
      coalesceKey?: string;
      timestamp?: number;
    }
  | {
      type: 'SELECT_CARD';
      cardId: string;
    }
  | {
      type: 'UNDO';
    }
  | {
      type: 'REDO';
    }
  | {
      type: 'REPLACE_DRAFT';
      snapshot: StudioDraftSnapshot;
      markClean?: boolean;
      clearHistory?: boolean;
    }
  | {
      type: 'MARK_CLEAN';
    };

/**
 * Computes a deterministic signature of editable draft content, excluding
 * `selectedCardId` so switching between cards does not mark the draft dirty.
 */
export function computeDraftContentSignature(snapshot: StudioDraftSnapshot): string {
  return JSON.stringify({
    title: snapshot.title,
    sourceUrl: snapshot.sourceUrl,
    theme: snapshot.theme,
    ctaConfig: snapshot.ctaConfig,
    brandTheme: snapshot.brandTheme,
    isPublic: snapshot.isPublic,
    allowEmbed: snapshot.allowEmbed,
    allowedDomainsInput: snapshot.allowedDomainsInput,
    cards: snapshot.cards,
  });
}

export function createInitialStudioDraftHistory(
  initialSnapshot: StudioDraftSnapshot
): StudioDraftHistoryState {
  return {
    past: [],
    present: initialSnapshot,
    future: [],
    lastEditKey: null,
    lastEditAt: 0,
    baselineSignature: computeDraftContentSignature(initialSnapshot),
  };
}

export function isDraftDirty(state: StudioDraftHistoryState): boolean {
  return computeDraftContentSignature(state.present) !== state.baselineSignature;
}

export function studioDraftReducer(
  state: StudioDraftHistoryState,
  action: StudioDraftAction
): StudioDraftHistoryState {
  switch (action.type) {
    case 'SELECT_CARD': {
      if (state.present.selectedCardId === action.cardId) {
        return state;
      }
      return {
        ...state,
        present: {
          ...state.present,
          selectedCardId: action.cardId,
        },
      };
    }

    case 'UPDATE_DRAFT': {
      const next = action.updater(state.present);
      if (next === state.present) {
        return state;
      }
      const prevSig = computeDraftContentSignature(state.present);
      const nextSig = computeDraftContentSignature(next);
      if (prevSig === nextSig && next.selectedCardId === state.present.selectedCardId) {
        return state;
      }

      const now = action.timestamp ?? Date.now();
      const canCoalesce =
        Boolean(action.coalesceKey) &&
        state.lastEditKey === action.coalesceKey &&
        now - state.lastEditAt <= TYPING_COALESCE_MS &&
        state.past.length > 0;

      if (canCoalesce) {
        return {
          ...state,
          present: next,
          future: [],
          lastEditAt: now,
        };
      }

      const nextPast = [...state.past, state.present].slice(-MAX_HISTORY_DEPTH);
      return {
        ...state,
        past: nextPast,
        present: next,
        future: [],
        lastEditKey: action.coalesceKey ?? null,
        lastEditAt: now,
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) {
        return state;
      }
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [state.present, ...state.future].slice(0, MAX_HISTORY_DEPTH);
      return {
        ...state,
        past: nextPast,
        present: previous,
        future: nextFuture,
        lastEditKey: null,
        lastEditAt: 0,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) {
        return state;
      }
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextPast = [...state.past, state.present].slice(-MAX_HISTORY_DEPTH);
      return {
        ...state,
        past: nextPast,
        present: next,
        future: nextFuture,
        lastEditKey: null,
        lastEditAt: 0,
      };
    }

    case 'REPLACE_DRAFT': {
      const nextPast = action.clearHistory
        ? []
        : [...state.past, state.present].slice(-MAX_HISTORY_DEPTH);
      const nextBaseline = action.markClean
        ? computeDraftContentSignature(action.snapshot)
        : state.baselineSignature;
      return {
        past: nextPast,
        present: action.snapshot,
        future: [],
        lastEditKey: null,
        lastEditAt: 0,
        baselineSignature: nextBaseline,
      };
    }

    case 'MARK_CLEAN': {
      return {
        ...state,
        baselineSignature: computeDraftContentSignature(state.present),
      };
    }

    default:
      return state;
  }
}
