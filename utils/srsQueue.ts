import {
  computeSm2NextState,
  isSrsItemDue,
  normalizeSrsItemType,
  type SrsCardState,
  type SrsItemType,
  type SrsReviewGrade,
} from '@/lib/srs';
import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import { getOrCreateDeviceId } from '@/lib/telemetry';

export const SRS_LOCAL_STORAGE_KEY = 'scrolly_srs_queue_v1';
export const SRS_UPDATED_EVENT = 'scrolly-srs-updated';
const MAX_LOCAL_SRS_ITEMS = 400;

export interface SrsReviewBadgeMeta {
  isSrsReview: true;
  srsBadgeLabel: string;
  srsTag: 'Tekrar Zamanı';
  itemType: SrsItemType;
  itemId: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: string;
}

export type WithSrsMeta<T> = T & {
  isSrsReview?: boolean;
  srsBadgeLabel?: string;
  srsMeta?: SrsReviewBadgeMeta;
};

function sanitizeLocalSrsItem(raw: unknown): SrsCardState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SrsCardState>;
  const itemId = typeof obj.itemId === 'string' ? obj.itemId.trim() : '';
  if (!itemId) return null;
  const itemType = normalizeSrsItemType(obj.itemType);
  const easeFactor =
    typeof obj.easeFactor === 'number' && Number.isFinite(obj.easeFactor)
      ? Math.max(1.3, obj.easeFactor)
      : 2.5;
  const intervalDays =
    typeof obj.intervalDays === 'number' && Number.isFinite(obj.intervalDays) && obj.intervalDays > 0
      ? Math.floor(obj.intervalDays)
      : 1;
  const repetitions =
    typeof obj.repetitions === 'number' && Number.isFinite(obj.repetitions) && obj.repetitions >= 0
      ? Math.floor(obj.repetitions)
      : 0;
  const nextReviewAt =
    typeof obj.nextReviewAt === 'string' && !Number.isNaN(Date.parse(obj.nextReviewAt))
      ? new Date(obj.nextReviewAt).toISOString()
      : new Date().toISOString();
  const lastReviewedAt =
    typeof obj.lastReviewedAt === 'string' && !Number.isNaN(Date.parse(obj.lastReviewedAt))
      ? new Date(obj.lastReviewedAt).toISOString()
      : null;

  return {
    itemType,
    itemId,
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewAt,
    lastReviewedAt,
    ...(typeof obj.createdAt === 'string' ? { createdAt: obj.createdAt } : {}),
  };
}

export function loadLocalSrsQueue(): SrsCardState[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SRS_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const dedup = new Map<string, SrsCardState>();
    for (const item of parsed) {
      const clean = sanitizeLocalSrsItem(item);
      if (!clean) continue;
      dedup.set(`${clean.itemType}:${clean.itemId}`, clean);
    }
    return Array.from(dedup.values());
  } catch {
    return [];
  }
}

export function saveLocalSrsQueue(items: SrsCardState[]): void {
  if (typeof window === 'undefined') return;
  try {
    const dedup = new Map<string, SrsCardState>();
    for (const item of items) {
      const clean = sanitizeLocalSrsItem(item);
      if (!clean) continue;
      dedup.set(`${clean.itemType}:${clean.itemId}`, clean);
    }
    const trimmed = Array.from(dedup.values()).slice(0, MAX_LOCAL_SRS_ITEMS);
    window.localStorage.setItem(SRS_LOCAL_STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(SRS_UPDATED_EVENT, { detail: { count: trimmed.length } }));
  } catch {
    // Ignore storage quota issues
  }
}

export function isSrsItemDueOrMissed(
  item: Pick<SrsCardState, 'nextReviewAt' | 'repetitions'>,
  now = new Date()
): boolean {
  return isSrsItemDue(item, now) || item.repetitions === 0;
}

function compareDuePriority(a: SrsCardState, b: SrsCardState, now: Date): number {
  const aDue = isSrsItemDue(a, now) ? 0 : 1;
  const bDue = isSrsItemDue(b, now) ? 0 : 1;
  if (aDue !== bDue) return aDue - bDue;
  return Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt);
}

export function getDueLocalSrsItems(
  itemType?: SrsItemType,
  now = new Date()
): SrsCardState[] {
  return loadLocalSrsQueue()
    .filter((item) => (!itemType || item.itemType === itemType) && isSrsItemDueOrMissed(item, now))
    .sort((a, b) => compareDuePriority(a, b, now));
}

export function recordLocalSrsReview(
  itemType: SrsItemType | string,
  itemId: string,
  qualityOrGrade: number | SrsReviewGrade,
  now = new Date()
): SrsCardState {
  const normalizedType = normalizeSrsItemType(itemType);
  const cleanId = itemId.trim();
  const current = loadLocalSrsQueue();
  const existing = current.find(
    (entry) => entry.itemType === normalizedType && entry.itemId === cleanId
  );

  const nextState = computeSm2NextState(
    {
      ...existing,
      itemType: normalizedType,
      itemId: cleanId,
    },
    qualityOrGrade,
    now
  );

  const filtered = current.filter(
    (entry) => !(entry.itemType === normalizedType && entry.itemId === cleanId)
  );
  saveLocalSrsQueue([nextState, ...filtered]);
  return nextState;
}

export function mergeSrsQueueItems(remoteItems: SrsCardState[]): SrsCardState[] {
  const local = loadLocalSrsQueue();
  const merged = new Map<string, SrsCardState>();
  for (const item of local) {
    merged.set(`${item.itemType}:${item.itemId}`, item);
  }
  for (const remote of remoteItems) {
    const clean = sanitizeLocalSrsItem(remote);
    if (!clean) continue;
    const key = `${clean.itemType}:${clean.itemId}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, clean);
      continue;
    }
    const existingTs = existing.lastReviewedAt ? Date.parse(existing.lastReviewedAt) : 0;
    const remoteTs = clean.lastReviewedAt ? Date.parse(clean.lastReviewedAt) : 0;
    if (remoteTs >= existingTs) {
      merged.set(key, clean);
    }
  }
  const result = Array.from(merged.values());
  saveLocalSrsQueue(result);
  return result;
}

export async function syncDueSrsItemsFromApi(
  itemType?: SrsItemType
): Promise<SrsCardState[]> {
  const localDue = getDueLocalSrsItems(itemType);
  if (typeof window === 'undefined') return localDue;

  try {
    const deviceId = getOrCreateDeviceId();
    const params = new URLSearchParams({ deviceId });
    if (itemType) params.set('itemType', itemType);
    const res = await clientFetch(`/api/srs?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
    });
    if (!res.ok) return localDue;
    const json = (await res.json()) as { ok?: boolean; items?: SrsCardState[] };
    if (json.ok && Array.isArray(json.items)) {
      const merged = mergeSrsQueueItems(json.items);
      const now = new Date();
      return merged
        .filter((item) => (!itemType || item.itemType === itemType) && isSrsItemDueOrMissed(item, now))
        .sort((a, b) => compareDuePriority(a, b, now));
    }
  } catch {
    // Offline fallback cleanly returns local due items
  }
  return localDue;
}

export async function recordSrsReviewAndSync(
  itemType: SrsItemType | string,
  itemId: string,
  qualityOrGrade: number | SrsReviewGrade,
  options?: {
    uiLang?: string;
    onSyncError?: () => void;
  }
): Promise<SrsCardState> {
  const localResult = recordLocalSrsReview(itemType, itemId, qualityOrGrade);
  if (typeof window === 'undefined' || !itemId.trim()) {
    return localResult;
  }

  const dispatchSyncErrorToast = () => {
    const isEn = options?.uiLang
      ? options.uiLang.toLowerCase().startsWith('en')
      : typeof document !== 'undefined' && document.documentElement?.lang === 'en';
    window.dispatchEvent(
      new CustomEvent('scrolly-toast', {
        detail: {
          text: isEn
            ? 'Review saved locally, but cloud sync failed. Will retry later.'
            : 'Tekrar bu cihaza kaydedildi ancak sunucu eşitlemesi başarısız oldu.',
        },
      })
    );
  };

  try {
    const deviceId = getOrCreateDeviceId();
    const res = await clientFetch('/api/srs', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
      body: JSON.stringify({
        deviceId,
        itemType: localResult.itemType,
        itemId: localResult.itemId,
        quality:
          typeof qualityOrGrade === 'number'
            ? qualityOrGrade
            : qualityOrGrade === 'again'
              ? 1
              : qualityOrGrade === 'hard'
                ? 3
                : qualityOrGrade === 'easy'
                  ? 5
                  : 4,
        grade: typeof qualityOrGrade === 'string' ? qualityOrGrade : undefined,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; item?: SrsCardState | null };
      if (json.ok && json.item) {
        mergeSrsQueueItems([json.item]);
        return json.item;
      }
    } else {
      options?.onSyncError?.();
      if (res.status >= 500 || options?.onSyncError) {
        dispatchSyncErrorToast();
      }
    }
  } catch {
    // Offline fallback stays persisted in localStorage
    if (options?.onSyncError) {
      options.onSyncError();
      dispatchSyncErrorToast();
    }
  }

  return localResult;
}

function extractFeedItemKeys(item: unknown): string[] {
  if (!item || typeof item !== 'object') return [];
  const obj = item as Record<string, unknown>;
  const keys: string[] = [];

  const collectFromObj = (target: Record<string, unknown>) => {
    if (typeof target.id === 'string' && target.id.trim()) keys.push(target.id.trim());
    if (typeof target.slug === 'string' && target.slug.trim()) keys.push(target.slug.trim());
    if (typeof target.word === 'string' && target.word.trim()) keys.push(target.word.trim());
    const en = target.en as Record<string, unknown> | undefined;
    const tr = target.tr as Record<string, unknown> | undefined;
    if (typeof en?.slug === 'string' && en.slug.trim()) keys.push(en.slug.trim());
    if (typeof tr?.slug === 'string' && tr.slug.trim()) keys.push(tr.slug.trim());
  };

  collectFromObj(obj);
  if (obj.fact && typeof obj.fact === 'object') {
    collectFromObj(obj.fact as Record<string, unknown>);
  }
  if (obj.card && typeof obj.card === 'object') {
    collectFromObj(obj.card as Record<string, unknown>);
  }
  return Array.from(new Set(keys));
}

function attachSrsMetadata<T>(
  item: T,
  dueItem: SrsCardState,
  badgeLabel: string
): WithSrsMeta<T> {
  const meta: SrsReviewBadgeMeta = {
    isSrsReview: true,
    srsBadgeLabel: badgeLabel,
    srsTag: 'Tekrar Zamanı',
    itemType: dueItem.itemType,
    itemId: dueItem.itemId,
    repetitions: dueItem.repetitions,
    intervalDays: dueItem.intervalDays,
    easeFactor: dueItem.easeFactor,
    nextReviewAt: dueItem.nextReviewAt,
  };
  return {
    ...(item as object),
    isSrsReview: true,
    srsBadgeLabel: badgeLabel,
    srsMeta: meta,
  } as WithSrsMeta<T>;
}

/**
 * Interleaves 1 due SRS review card every 6–7 feed cards, tagging each inserted card
 * with `"Tekrar Zamanı"` metadata so users reinforce memory inside the swipe stream.
 */
export function interleaveSrsCards<T>(
  feedItems: T[],
  dueItems: SrsCardState[],
  options?: {
    interval?: number;
    badgeLabel?: string;
    lookupPool?: T[];
  }
): Array<WithSrsMeta<T>> {
  if (!Array.isArray(feedItems) || feedItems.length === 0) return [];
  if (!Array.isArray(dueItems) || dueItems.length === 0) {
    return feedItems as Array<WithSrsMeta<T>>;
  }

  const interval =
    typeof options?.interval === 'number' && options.interval >= 3
      ? Math.floor(options.interval)
      : 6;
  const badgeLabel = options?.badgeLabel?.trim() || 'Tekrar Zamanı';
  const lookupSource = options?.lookupPool && options.lookupPool.length > 0
    ? [...feedItems, ...options.lookupPool]
    : feedItems;

  // Map every item identifier to its card object
  const itemByKey = new Map<string, T>();
  for (const candidate of lookupSource) {
    for (const key of extractFeedItemKeys(candidate)) {
      if (!itemByKey.has(key)) {
        itemByKey.set(key, candidate);
      }
    }
  }

  const resolvedDuePairs: Array<{ due: SrsCardState; item: T; primaryKeys: Set<string> }> = [];
  const usedItemIds = new Set<string>();
  for (const due of dueItems) {
    const matched = itemByKey.get(due.itemId);
    if (!matched) continue;
    const keys = extractFeedItemKeys(matched);
    if (keys.some((k) => usedItemIds.has(k))) continue;
    keys.forEach((k) => usedItemIds.add(k));
    resolvedDuePairs.push({ due, item: matched, primaryKeys: new Set(keys) });
  }

  if (resolvedDuePairs.length === 0) {
    return feedItems as Array<WithSrsMeta<T>>;
  }

  // Only reserve as many due cards as there are 6-7 card stride slots so no feed card is dropped.
  const maxSlots =
    feedItems.length >= interval
      ? Math.max(1, Math.floor(feedItems.length / interval))
      : 1;
  const scheduledPairs = resolvedDuePairs.slice(0, maxSlots);
  const scheduledKeys = new Set<string>();
  for (const pair of scheduledPairs) {
    pair.primaryKeys.forEach((k) => scheduledKeys.add(k));
  }

  const result: Array<WithSrsMeta<T>> = [];
  let dueCursor = 0;
  let cardsSinceInsert = 0;

  for (let i = 0; i < feedItems.length; i += 1) {
    const current = feedItems[i];
    const currentKeys = extractFeedItemKeys(current);
    const isScheduledDueInFeed = currentKeys.some((k) => scheduledKeys.has(k));

    // Skip duplicate occurrence in base stream if we are placing it as a due SRS review card
    if (isScheduledDueInFeed && dueCursor < scheduledPairs.length) {
      continue;
    }

    result.push(current as WithSrsMeta<T>);
    cardsSinceInsert += 1;

    if (cardsSinceInsert >= interval && dueCursor < scheduledPairs.length) {
      const pair = scheduledPairs[dueCursor];
      dueCursor += 1;
      cardsSinceInsert = 0;
      result.push(attachSrsMetadata(pair.item, pair.due, badgeLabel));
    }
  }

  // Surface any remaining scheduled due card if the stream ended just before the next stride
  while (dueCursor < scheduledPairs.length) {
    const pair = scheduledPairs[dueCursor];
    dueCursor += 1;
    result.push(attachSrsMetadata(pair.item, pair.due, badgeLabel));
  }

  return result;
}
