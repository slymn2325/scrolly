import { getCategoryMeta, type CategoryId, type Language } from '@/i18n/translations';

export type NotificationKind = 'streak' | 'vocab' | 'daily' | 'badge';

export interface LiveNotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  timestamp: string;
  when: string;
}

export interface LiveNotificationSignals {
  lang: Language;
  now?: Date;
  streak: number;
  lastActiveDate?: string | null;
  lastVisitDate?: string | null;
  lastDailyQuizDate?: string | null;
  xp: number;
  seenCount: number;
  badges: string[];
  dueVocabCount: number;
  latestDueVocabAt?: string | null;
  profileUpdatedAt?: string | null;
}

export function formatNotificationRelativeTime(
  isoOrDate: string | null | undefined,
  lang: Language,
  now: Date = new Date()
): string {
  if (!isoOrDate) {
    return lang === 'tr' ? 'Bugün' : 'Today';
  }
  const parsedMs = Date.parse(isoOrDate);
  if (!Number.isFinite(parsedMs)) {
    return lang === 'tr' ? 'Bugün' : 'Today';
  }
  const diffSec = Math.max(0, Math.floor((now.getTime() - parsedMs) / 1000));
  if (diffSec < 90) {
    return lang === 'tr' ? 'Şimdi' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'tr' ? `${diffMin} dk önce` : `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return lang === 'tr' ? `${diffHours} sa önce` : `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return lang === 'tr' ? 'Dün' : 'Yesterday';
  }
  if (diffDays < 7) {
    return lang === 'tr' ? `${diffDays} gün önce` : `${diffDays}d ago`;
  }
  return lang === 'tr' ? 'Bu hafta' : 'This week';
}

function resolveBadgeLabel(badgeId: string, lang: Language): string {
  try {
    const meta = getCategoryMeta(badgeId as CategoryId);
    if (meta?.badge?.[lang]) return meta.badge[lang];
    if (meta?.label?.[lang]) return meta.label[lang];
  } catch {
    // Fallback to readable badge string below.
  }
  return badgeId.replace(/[_-]+/g, ' ').trim();
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function deriveLiveNotifications(signals: LiveNotificationSignals): LiveNotificationItem[] {
  const now = signals.now ?? new Date();
  const today = getUtcDateKey(now);
  const lang: Language = signals.lang === 'tr' ? 'tr' : 'en';
  const items: LiveNotificationItem[] = [];

  const lastActivityDay = (signals.lastActiveDate || signals.lastVisitDate || '').trim().slice(0, 10);
  const streakAtRisk = signals.streak > 0 && lastActivityDay !== today;

  if (streakAtRisk) {
    items.push({
      id: `streak:${today}:${signals.streak}`,
      kind: 'streak',
      title: lang === 'tr' ? 'Seri tehlikede' : 'Streak at risk',
      body:
        lang === 'tr'
          ? `${signals.streak} günlük serini korumak için bugün 1 kart aç.`
          : `Open 1 card today to keep your ${signals.streak}-day streak.`,
      timestamp: now.toISOString(),
      when: lang === 'tr' ? 'Şimdi' : 'Just now',
    });
  }

  if (signals.dueVocabCount > 0) {
    const dueTs = signals.latestDueVocabAt || now.toISOString();
    const dueBucket = dueTs.slice(0, 13);
    items.push({
      id: `vocab:${signals.dueVocabCount}:${dueBucket}`,
      kind: 'vocab',
      title: lang === 'tr' ? 'Kelime tekrarları hazır' : 'Word Lab reviews due',
      body:
        lang === 'tr'
          ? `${signals.dueVocabCount} kayıtlı kelime kartı pratik için hazır.`
          : signals.dueVocabCount === 1
            ? '1 saved vocabulary card is ready to practice.'
            : `${signals.dueVocabCount} saved vocabulary cards are ready to practice.`,
      timestamp: dueTs,
      when: formatNotificationRelativeTime(signals.latestDueVocabAt, lang, now),
    });
  }

  const hasLearnerActivity = signals.xp > 0 || signals.seenCount > 0 || signals.streak > 0;
  const lastQuizDay = (signals.lastDailyQuizDate || '').trim().slice(0, 10);
  if (hasLearnerActivity && lastQuizDay !== today) {
    items.push({
      id: `daily:${today}`,
      kind: 'daily',
      title: lang === 'tr' ? 'Günlük Sprint hazır' : 'Daily Sprint ready',
      body:
        lang === 'tr'
          ? 'Bonus XP için bugünün 5 kartlık sprintini tamamla.'
          : "Complete today's 5-card sprint for bonus XP.",
      timestamp: `${today}T00:00:00.000Z`,
      when: lang === 'tr' ? 'Bugün' : 'Today',
    });
  }

  const cleanBadges = signals.badges
    .map((b) => String(b || '').trim())
    .filter(Boolean);
  if (cleanBadges.length > 0) {
    const latestBadge = cleanBadges[cleanBadges.length - 1];
    const badgeLabel = resolveBadgeLabel(latestBadge, lang);
    const badgeTs = signals.profileUpdatedAt || now.toISOString();
    items.push({
      id: `badge:${latestBadge}`,
      kind: 'badge',
      title: lang === 'tr' ? 'Rozet açıldı' : 'Badge unlocked',
      body:
        lang === 'tr'
          ? `${badgeLabel} rozetini açtın.`
          : `You unlocked the ${badgeLabel} badge.`,
      timestamp: badgeTs,
      when: formatNotificationRelativeTime(signals.profileUpdatedAt, lang, now),
    });
  }

  return items;
}
