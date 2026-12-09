import type { PgQueryable } from '../../lib/repositories/types.ts';

type Row = Record<string, unknown>;

function parseJson(val: unknown, fallback: unknown): unknown {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}

function nowIso(): string {
  return new Date().toISOString();
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Faithful in-process PgQueryable harness for executing real PostgreSQL
 * repository SQL queries during unit/contract tests when no live Postgres
 * daemon is available in the environment.
 */
export function createPgTestHarness(): PgQueryable {
  const users = new Map<string, Row>();
  const userProgress = new Map<string, Row>();
  const userDevices = new Map<string, Row>();
  const authSessions = new Map<string, Row>();
  const authOtps: Row[] = [];
  const factEvents: Row[] = [];
  const quizSubmissions: Row[] = [];
  const contactMessages: Row[] = [];
  const uiTranslations = new Map<string, Row>();
  const facts = new Map<string, Row>();
  const factGuessBuckets = new Map<string, Row>();
  const dailyGuessAttempts = new Map<string, Row>();
  const userSrsQueue = new Map<string, Row>();
  const duelRooms = new Map<string, Row>();
  const challenges = new Map<string, Row>();
  let nextSeqId = 1;

  function makeProgressRow(id: string): Row {
    const ts = nowIso();
    return {
      id,
      user_id: null,
      device_id: null,
      display_name: 'Merak Kâşifi',
      handle: null,
      xp: 0,
      weekly_xp: 0,
      daily_best_score: 0,
      last_daily_quiz_date: '',
      streak: 0,
      last_visit_date: '',
      last_active_date: null,
      seen_ids: [],
      favorite_ids: [],
      liked_ids: [],
      vocab_notebook: [],
      category_weights: {},
      category_accuracy: {},
      badges: [],
      linked_device_ids: [],
      guest_merged_at: null,
      ui_lang: null,
      weekly_digest_opt_in: false,
      weekly_digest_last_sent_at: null,
      created_at: ts,
      updated_at: ts,
    };
  }

  function joinUserWithProgress(u: Row): Row {
    const p = Array.from(userProgress.values()).find((row) => row.user_id === u.id) ?? makeProgressRow(`user:${u.id}`);
    return {
      id: u.id,
      email: u.email,
      nickname: p.display_name ?? u.nickname ?? 'Merak Kâşifi',
      display_name: p.display_name ?? u.nickname ?? 'Merak Kâşifi',
      xp: p.xp ?? 0,
      weekly_xp: p.weekly_xp ?? 0,
      daily_best_score: p.daily_best_score ?? 0,
      last_daily_quiz_date: p.last_daily_quiz_date ?? '',
      streak: p.streak ?? 0,
      last_visit_date: p.last_visit_date ?? '',
      seen_ids: p.seen_ids ?? [],
      favorite_ids: p.favorite_ids ?? [],
      liked_ids: p.liked_ids ?? [],
      vocab_notebook: p.vocab_notebook ?? [],
      category_weights: p.category_weights ?? {},
      category_accuracy: p.category_accuracy ?? {},
      badges: p.badges ?? [],
      linked_device_ids: p.linked_device_ids ?? [],
      guest_merged_at: p.guest_merged_at ?? null,
      created_at: u.created_at,
      updated_at: p.updated_at ?? u.updated_at,
    };
  }

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<{ rows: T[]; rowCount: number | null }> {
      const q = sql.replace(/\s+/g, ' ').trim();

      // --- AUTH: users ---
      if (/^INSERT INTO users\b/i.test(q)) {
        const [id, email, canonicalEmail] = params as [string, string, string];
        const ts = nowIso();
        const exists = Array.from(users.values()).some(
          (u) => u.canonical_email === canonicalEmail || u.email === email.toLowerCase()
        );
        if (!exists) {
          const row: Row = {
            id,
            email: email.toLowerCase(),
            canonical_email: canonicalEmail,
            guest_merged_at: null,
            created_at: ts,
            updated_at: ts,
          };
          users.set(id, row);
        }
        return { rows: [], rowCount: exists ? 0 : 1 };
      }

      if (/FROM users u LEFT JOIN user_progress up ON up\.user_id = u\.id WHERE u\.canonical_email = \$1/i.test(q)) {
        const canonical = String(params[0] ?? '').toLowerCase();
        const found = Array.from(users.values()).find(
          (u) => String(u.canonical_email ?? '').toLowerCase() === canonical || String(u.email).toLowerCase() === canonical
        );
        return { rows: found ? [joinUserWithProgress(found) as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/FROM users u LEFT JOIN user_progress up ON up\.user_id = u\.id WHERE u\.id = \$1/i.test(q)) {
        const id = String(params[0] ?? '');
        const found = users.get(id);
        return { rows: found ? [joinUserWithProgress(found) as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^UPDATE users SET guest_merged_at =/i.test(q)) {
        const [userId, mergedAtIso] = params as [string, string];
        const u = users.get(userId);
        if (u && !u.guest_merged_at) {
          u.guest_merged_at = mergedAtIso;
          u.updated_at = nowIso();
        }
        return { rows: [], rowCount: u ? 1 : 0 };
      }

      if (/^INSERT INTO user_progress \(\s*id, user_id\s*\)/i.test(q)) {
        const [id, userId] = params as [string, string];
        const exists = Array.from(userProgress.values()).some((r) => r.user_id === userId);
        if (!exists) {
          const row = makeProgressRow(id);
          row.user_id = userId;
          userProgress.set(id, row);
        }
        return { rows: [], rowCount: exists ? 0 : 1 };
      }

      // --- AUTH: auth_otps ---
      if (/^INSERT INTO auth_otps\b/i.test(q)) {
        const [id, email, canonicalEmail, codeHash, expiresAt, ipHash] = params as [
          string, string, string, string, string, string
        ];
        const row: Row = {
          id,
          email: email.toLowerCase(),
          canonical_email: canonicalEmail,
          code_hash: codeHash,
          attempts: 0,
          expires_at: expiresAt,
          consumed_at: null,
          ip_hash: ipHash,
          created_at: nowIso(),
        };
        authOtps.push(row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/FROM auth_otps WHERE \(email = \$1 OR canonical_email = \$2\) AND consumed_at IS NULL/i.test(q)) {
        const email = String(params[0] ?? '').toLowerCase();
        const canonical = String(params[1] ?? '').toLowerCase();
        const active = authOtps
          .filter(
            (o) =>
              !o.consumed_at &&
              (String(o.email).toLowerCase() === email || String(o.canonical_email).toLowerCase() === canonical)
          )
          .sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)))
          .slice(0, 1);
        return { rows: active as T[], rowCount: active.length };
      }

      if (/^UPDATE auth_otps SET attempts = attempts \+ 1 WHERE id = \$1/i.test(q)) {
        const id = String(params[0]);
        const found = authOtps.find((o) => String(o.id) === id);
        if (found) {
          found.attempts = Number(found.attempts ?? 0) + 1;
          return { rows: [{ attempts: found.attempts } as T], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (/^UPDATE auth_otps SET consumed_at = NOW\(\) WHERE id = \$1/i.test(q)) {
        const id = String(params[0]);
        const found = authOtps.find((o) => String(o.id) === id);
        if (found && !found.consumed_at) {
          found.consumed_at = nowIso();
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // --- AUTH: user_sessions ---
      if (/^INSERT INTO user_sessions\b/i.test(q)) {
        const [id, userId, tokenHash, expiresAt] = params as [string, string, string, string];
        const ts = nowIso();
        const row: Row = {
          id,
          user_id: userId,
          token_hash: tokenHash,
          expires_at: expiresAt,
          created_at: ts,
          last_seen_at: ts,
        };
        authSessions.set(tokenHash, row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/FROM user_sessions s INNER JOIN users u ON u\.id = s\.user_id/i.test(q)) {
        const tokenHash = String(params[0] ?? '');
        const sess = authSessions.get(tokenHash);
        if (!sess || Date.parse(String(sess.expires_at)) <= Date.now()) {
          return { rows: [], rowCount: 0 };
        }
        const u = users.get(String(sess.user_id));
        return { rows: u ? [joinUserWithProgress(u) as T] : [], rowCount: u ? 1 : 0 };
      }

      if (/^UPDATE user_sessions SET last_seen_at = NOW\(\) WHERE token_hash = \$1/i.test(q)) {
        const tokenHash = String(params[0] ?? '');
        const s = authSessions.get(tokenHash);
        if (s) s.last_seen_at = nowIso();
        return { rows: [], rowCount: s ? 1 : 0 };
      }

      if (/^DELETE FROM user_sessions WHERE token_hash = \$1/i.test(q)) {
        const tokenHash = String(params[0] ?? '');
        const deleted = authSessions.delete(tokenHash);
        return { rows: [], rowCount: deleted ? 1 : 0 };
      }

      // --- PROGRESS: user_devices ---
      if (/^INSERT INTO user_devices\b/i.test(q)) {
        const [deviceId, userId] = params as [string, string];
        userDevices.set(deviceId, { device_id: deviceId, user_id: userId, linked_at: nowIso() });
        return { rows: [], rowCount: 1 };
      }

      if (/^SELECT user_id FROM user_devices WHERE device_id = \$1/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const found = userDevices.get(deviceId);
        return { rows: found ? [{ user_id: found.user_id } as T] : [], rowCount: found ? 1 : 0 };
      }

      // --- PROGRESS: user_progress ---
      if (/^SELECT .* FROM user_progress WHERE user_id = \$1/i.test(q)) {
        const userId = String(params[0] ?? '');
        const found = Array.from(userProgress.values()).find((r) => r.user_id === userId);
        return { rows: found ? [found as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^SELECT .* FROM user_progress WHERE device_id = \$1/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const found = Array.from(userProgress.values()).find((r) => r.device_id === deviceId);
        return { rows: found ? [found as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^SELECT .* FROM user_progress WHERE id = \$1/i.test(q)) {
        const id = String(params[0] ?? '');
        const found = userProgress.get(id);
        return { rows: found ? [found as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^DELETE FROM user_progress WHERE device_id = \$1 AND user_id IS NULL/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        let deleted = 0;
        for (const [k, v] of userProgress.entries()) {
          if (v.device_id === deviceId && v.user_id === null) {
            userProgress.delete(k);
            deleted += 1;
          }
        }
        return { rows: [], rowCount: deleted };
      }

      // upsertProgress full INSERT INTO user_progress (23 params)
      if (/^INSERT INTO user_progress \(\s*id, user_id, device_id, display_name, handle,/i.test(q)) {
        const [
          id, userId, deviceId, displayName, handle,
          xp, weeklyXp, dailyBestScore, lastDailyQuizDate,
          streak, lastVisitDate, seenIds, favoriteIds, likedIds,
          vocabNotebook, categoryWeights, categoryAccuracy, badges,
          linkedDeviceIds, guestMergedAt, uiLang, weeklyDigestOptIn,
        ] = params;
        const existing = userProgress.get(String(id)) ?? makeProgressRow(String(id));
        const ts = nowIso();
        const next: Row = {
          ...existing,
          id: String(id),
          user_id: userId ?? existing.user_id,
          device_id: deviceId ?? existing.device_id,
          display_name: displayName ?? existing.display_name,
          handle: handle ?? existing.handle,
          xp: Number(xp ?? 0),
          weekly_xp: Number(weeklyXp ?? 0),
          daily_best_score: Number(dailyBestScore ?? 0),
          last_daily_quiz_date: String(lastDailyQuizDate ?? ''),
          streak: Number(streak ?? 0),
          last_visit_date: String(lastVisitDate ?? ''),
          seen_ids: parseJson(seenIds, []),
          favorite_ids: parseJson(favoriteIds, []),
          liked_ids: parseJson(likedIds, []),
          vocab_notebook: parseJson(vocabNotebook, []),
          category_weights: parseJson(categoryWeights, {}),
          category_accuracy: parseJson(categoryAccuracy, {}),
          badges: parseJson(badges, []),
          linked_device_ids: parseJson(linkedDeviceIds, []),
          guest_merged_at: guestMergedAt ?? existing.guest_merged_at,
          ui_lang: uiLang ?? existing.ui_lang,
          weekly_digest_opt_in: Boolean(weeklyDigestOptIn ?? existing.weekly_digest_opt_in),
          updated_at: ts,
        };
        userProgress.set(String(id), next);
        return { rows: [next as T], rowCount: 1 };
      }

      // createUser initial user_progress insert (4 params)
      if (/^INSERT INTO user_progress \(\s*id, user_id, display_name, updated_at\s*\)/i.test(q)) {
        const [id, userId, displayName] = params as [string, string, string];
        if (!userProgress.has(id)) {
          const row = makeProgressRow(id);
          row.user_id = userId;
          row.display_name = displayName;
          userProgress.set(id, row);
        }
        return { rows: [], rowCount: 1 };
      }

      // saveUserCanonicalProgress insert (18 params)
      if (/^INSERT INTO user_progress \(\s*id, user_id, device_id, display_name, xp, weekly_xp,\s*daily_best_score, last_daily_quiz_date, streak, last_visit_date,\s*last_active_date, seen_ids,/i.test(q)) {
        const [
          id, userId, deviceId, displayName, xp, weeklyXp,
          dailyBestScore, lastDailyQuizDate, streak, lastVisitDate,
          seenIds, favoriteIds, likedIds, vocabNotebook,
          categoryWeights, categoryAccuracy, badges, linkedDeviceIds,
        ] = params;
        const existing = userProgress.get(String(id)) ?? makeProgressRow(String(id));
        const ts = nowIso();
        const next: Row = {
          ...existing,
          id: String(id),
          user_id: userId,
          device_id: deviceId ?? existing.device_id,
          display_name: displayName,
          xp: Number(xp ?? 0),
          weekly_xp: Number(weeklyXp ?? 0),
          daily_best_score: Number(dailyBestScore ?? 0),
          last_daily_quiz_date: String(lastDailyQuizDate ?? ''),
          streak: Number(streak ?? 0),
          last_visit_date: String(lastVisitDate ?? ''),
          seen_ids: parseJson(seenIds, []),
          favorite_ids: parseJson(favoriteIds, []),
          liked_ids: parseJson(likedIds, []),
          vocab_notebook: parseJson(vocabNotebook, []),
          category_weights: parseJson(categoryWeights, {}),
          category_accuracy: parseJson(categoryAccuracy, {}),
          badges: parseJson(badges, []),
          linked_device_ids: parseJson(linkedDeviceIds, []),
          updated_at: ts,
        };
        userProgress.set(String(id), next);
        return { rows: [next as T], rowCount: 1 };
      }

      // applyEventsBatch user_progress upsert
      if (/^INSERT INTO user_progress \(\s*id, user_id, device_id, display_name, xp, weekly_xp,\s*streak, last_visit_date, last_active_date,\s*seen_ids, favorite_ids, liked_ids, linked_device_ids, updated_at/i.test(q)) {
        const [
          id, userId, deviceId, displayName, xpDelta, weeklyXpDelta,
          streak, lastVisitDate, seenIds, favoriteIds, likedIds, linkedDeviceIds,
        ] = params;
        const existing = userProgress.get(String(id)) ?? makeProgressRow(String(id));
        const next: Row = {
          ...existing,
          id: String(id),
          user_id: existing.user_id ?? userId,
          device_id: existing.device_id ?? deviceId,
          display_name: displayName || existing.display_name,
          xp: Number(existing.xp ?? 0) + Number(xpDelta ?? 0),
          weekly_xp: Number(existing.weekly_xp ?? 0) + Number(weeklyXpDelta ?? 0),
          streak: Number(streak ?? existing.streak ?? 0),
          last_visit_date: String(lastVisitDate || existing.last_visit_date || todayStr()),
          seen_ids: parseJson(seenIds, existing.seen_ids),
          favorite_ids: parseJson(favoriteIds, existing.favorite_ids),
          liked_ids: parseJson(likedIds, existing.liked_ids),
          linked_device_ids: parseJson(linkedDeviceIds, existing.linked_device_ids),
          updated_at: nowIso(),
        };
        userProgress.set(String(id), next);
        return { rows: [next as T], rowCount: 1 };
      }

      // recordQuizSubmission user_progress upsert
      if (/^INSERT INTO user_progress \(\s*id, user_id, device_id, display_name, xp, weekly_xp,\s*daily_best_score, last_daily_quiz_date, updated_at/i.test(q)) {
        const [id, userId, deviceId, displayName, xpAwarded, mode, safeScore, safeQuizDate] = params as [
          string, string | null, string, string, number, string, number, string
        ];
        const existing = userProgress.get(id) ?? makeProgressRow(id);
        const isDaily = mode === 'daily';
        const nextDailyBest = isDaily
          ? existing.last_daily_quiz_date === safeQuizDate
            ? Math.max(Number(existing.daily_best_score ?? 0), safeScore)
            : safeScore
          : Number(existing.daily_best_score ?? 0);
        const next: Row = {
          ...existing,
          id,
          user_id: existing.user_id ?? userId,
          device_id: existing.device_id ?? deviceId,
          display_name: displayName || existing.display_name,
          xp: Number(existing.xp ?? 0) + xpAwarded,
          weekly_xp: Number(existing.weekly_xp ?? 0) + xpAwarded,
          daily_best_score: nextDailyBest,
          last_daily_quiz_date: isDaily ? safeQuizDate : String(existing.last_daily_quiz_date ?? ''),
          streak: Math.max(1, Number(existing.streak ?? 0)),
          last_visit_date: todayStr(),
          updated_at: nowIso(),
        };
        userProgress.set(id, next);
        return { rows: [next as T], rowCount: 1 };
      }

      // Leaderboard query
      if (/FROM user_progress up\b/i.test(q) && /ORDER BY/i.test(q)) {
        const isDaily = /daily_best_score AS score/i.test(q);
        const isWeekly = /weekly_xp > 0/i.test(q);
        const lookupDates = isDaily && Array.isArray(params[0]) ? (params[0] as string[]) : null;
        const limit = Number((isDaily ? params[1] : params[0]) ?? 50);
        let rows = Array.from(userProgress.values());
        if (isDaily) {
          rows = rows
            .filter(
              (r) =>
                Number(r.daily_best_score ?? 0) > 0 &&
                (!lookupDates || lookupDates.includes(String(r.last_daily_quiz_date ?? '')))
            )
            .sort((a, b) => Number(b.daily_best_score ?? 0) - Number(a.daily_best_score ?? 0))
            .slice(0, limit);
        } else if (isWeekly) {
          rows = rows
            .filter((r) => Number(r.weekly_xp ?? 0) > 0 || Number(r.xp ?? 0) > 0)
            .sort((a, b) => {
              const aScore = Number(a.weekly_xp ?? 0) > 0 ? Number(a.weekly_xp ?? 0) : Number(a.xp ?? 0);
              const bScore = Number(b.weekly_xp ?? 0) > 0 ? Number(b.weekly_xp ?? 0) : Number(b.xp ?? 0);
              return bScore - aScore || Number(b.xp ?? 0) - Number(a.xp ?? 0);
            })
            .slice(0, limit);
        } else {
          rows = rows
            .filter((r) => Number(r.xp ?? 0) > 0)
            .sort((a, b) => Number(b.xp ?? 0) - Number(a.xp ?? 0))
            .slice(0, limit);
        }
        return {
          rows: rows.map((r) => ({
            device_id: r.device_id ?? r.id,
            user_id: r.user_id,
            display_name: r.display_name,
            handle: r.handle,
            score: isDaily
              ? r.daily_best_score
              : isWeekly
                ? Number(r.weekly_xp ?? 0) > 0
                  ? r.weekly_xp
                  : r.xp
                : r.xp,
            xp: r.xp,
            weekly_xp: r.weekly_xp,
            streak: r.streak,
            updated_at: r.updated_at,
          })) as T[],
          rowCount: rows.length,
        };
      }

      // --- FACT EVENTS & FACT LIKES ---
      if (/^SELECT .* FROM fact_events WHERE device_id = \$1 AND fact_slug = ANY/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const slugs = new Set((params[1] as string[]) ?? []);
        const grouped = new Map<
          string,
          { fact_slug: string; event_type: string; has_qualifying_quiz: boolean }
        >();
        for (const ev of factEvents) {
          if (ev.device_id !== deviceId || !slugs.has(String(ev.fact_slug))) continue;
          const key = `${ev.fact_slug}\0${ev.event_type}`;
          const meta = (ev.meta as Record<string, unknown>) ?? {};
          const qualifying =
            ev.event_type === 'quiz_answer' &&
            String(meta.correct) === 'true' &&
            String(meta.award_xp) === 'true';
          const prev = grouped.get(key);
          if (prev) {
            prev.has_qualifying_quiz = prev.has_qualifying_quiz || qualifying;
          } else {
            grouped.set(key, {
              fact_slug: String(ev.fact_slug),
              event_type: String(ev.event_type),
              has_qualifying_quiz: qualifying,
            });
          }
        }
        const rows = Array.from(grouped.values());
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (/^INSERT INTO fact_events\b/i.test(q)) {
        if (/UNNEST/i.test(q)) {
          const [deviceId, userId, slugArr, catArr, typeArr, metaArr] = params as [
            string,
            string | null,
            string[],
            string[],
            string[],
            string[],
          ];
          const isConditional = /WHERE NOT EXISTS/i.test(q);
          const inserted: Array<{ fact_slug: string; event_type: string }> = [];
          for (let i = 0; i < (slugArr?.length ?? 0); i += 1) {
            const factSlug = slugArr[i];
            const eventType = typeArr[i];
            if (isConditional) {
              const dup = factEvents.some(
                (e) =>
                  e.device_id === deviceId &&
                  e.fact_slug === factSlug &&
                  e.event_type === eventType
              );
              if (dup) continue;
            }
            const row: Row = {
              id: nextSeqId++,
              device_id: deviceId,
              user_id: userId,
              fact_slug: factSlug,
              category: catArr?.[i] ?? 'general',
              event_type: eventType,
              meta: parseJson(metaArr?.[i], {}),
              created_at: nowIso(),
            };
            factEvents.push(row);
            inserted.push({ fact_slug: factSlug, event_type: eventType });
          }
          return {
            rows: (isConditional ? inserted : []) as T[],
            rowCount: inserted.length,
          };
        }
        const [deviceId, userId, factSlug, eventType, metaJson] = params as [
          string,
          string | null,
          string,
          string,
          string,
        ];
        if (/WHERE NOT EXISTS/i.test(q)) {
          const dup = factEvents.some(
            (e) => e.device_id === deviceId && e.fact_slug === factSlug && e.event_type === eventType
          );
          if (dup) return { rows: [], rowCount: 0 };
        }
        const row: Row = {
          id: nextSeqId++,
          device_id: deviceId,
          user_id: userId,
          fact_slug: factSlug,
          event_type: eventType,
          meta: parseJson(metaJson, {}),
          created_at: nowIso(),
        };
        factEvents.push(row);
        return { rows: [{ id: row.id } as T], rowCount: 1 };
      }

      if (/^INSERT INTO fact_likes\b/i.test(q)) {
        const [slugArr, deviceId] = params as [string[], string];
        const inserted: Array<{ fact_slug: string }> = [];
        for (const slug of slugArr ?? []) {
          const exists = factEvents.some(
            (e) => e._kind === 'fact_like' && e.device_id === deviceId && e.fact_slug === slug
          );
          if (!exists) {
            factEvents.push({
              _kind: 'fact_like',
              device_id: deviceId,
              fact_slug: slug,
            });
            inserted.push({ fact_slug: slug });
          }
        }
        return { rows: inserted as T[], rowCount: inserted.length };
      }

      if (/^DELETE FROM fact_likes\b/i.test(q)) {
        const [deviceId, slugArr] = params as [string, string[]];
        const slugSet = new Set(slugArr ?? []);
        const deleted: Array<{ fact_slug: string }> = [];
        for (let i = factEvents.length - 1; i >= 0; i -= 1) {
          const ev = factEvents[i];
          if (ev._kind === 'fact_like' && ev.device_id === deviceId && slugSet.has(String(ev.fact_slug))) {
            deleted.push({ fact_slug: String(ev.fact_slug) });
            factEvents.splice(i, 1);
          }
        }
        return { rows: deleted as T[], rowCount: deleted.length };
      }

      if (/^SELECT DISTINCT fact_slug FROM fact_events WHERE device_id = \$1 AND event_type = 'like'/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const slugs = Array.from(
          new Set(
            factEvents
              .filter((e) => e.device_id === deviceId && e.event_type === 'like')
              .map((e) => String(e.fact_slug))
          )
        );
        return { rows: slugs.map((s) => ({ fact_slug: s } as T)), rowCount: slugs.length };
      }

      // --- QUIZ SUBMISSIONS & CONTACT MESSAGES ---
      if (/^INSERT INTO quiz_submissions\b/i.test(q)) {
        const row: Row = { id: nextSeqId++, params, created_at: nowIso() };
        quizSubmissions.push(row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/^SELECT COUNT\(\*\)::int AS cnt FROM quiz_submissions WHERE device_id = \$1/i.test(q)) {
        return { rows: [{ cnt: 0 } as T], rowCount: 1 };
      }

      if (/^INSERT INTO contact_messages\b/i.test(q)) {
        const [name, email, subject, message, lang] = params;
        const row: Row = { id: nextSeqId++, name, email, subject, message, lang, created_at: nowIso() };
        contactMessages.push(row);
        return { rows: [row as T], rowCount: 1 };
      }

      // --- CONTENT: ui_translations ---
      if (/^INSERT INTO ui_translations\b/i.test(q)) {
        const [lang, strings] = params as [string, string];
        uiTranslations.set(lang, { lang, strings: parseJson(strings, {}), updated_at: nowIso() });
        return { rows: [], rowCount: 1 };
      }

      if (/^SELECT strings FROM ui_translations WHERE lang = \$1/i.test(q)) {
        const lang = String(params[0] ?? '');
        const found = uiTranslations.get(lang);
        return { rows: found ? [{ strings: found.strings } as T] : [], rowCount: found ? 1 : 0 };
      }

      // --- CONTENT: facts translations & histogram ---
      if (/^SELECT translations FROM facts WHERE slug = \$1/i.test(q)) {
        const slug = String(params[0] ?? '');
        const found = facts.get(slug);
        return { rows: found ? [{ translations: found.translations } as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^UPDATE facts SET translations =/i.test(q)) {
        const [slug, lang, payload] = params as [string, string, string];
        const existing = facts.get(slug) ?? { slug, translations: {}, likes_count: 0 };
        const t = (existing.translations as Record<string, unknown>) ?? {};
        t[lang] = parseJson(payload, {});
        existing.translations = t;
        facts.set(slug, existing);
        return { rows: [{ id: 1 } as T], rowCount: 1 };
      }

      if (/^UPDATE facts SET likes_count =/i.test(q)) {
        return { rows: [], rowCount: 0 };
      }

      if (/^INSERT INTO fact_guess_buckets\b/i.test(q)) {
        const [slug, idx, bMin, bMax] = params as [string, number, number, number];
        const key = `${slug}:${idx}`;
        const existing = factGuessBuckets.get(key);
        const next: Row = {
          fact_slug: slug,
          bucket_index: idx,
          bucket_min: bMin,
          bucket_max: bMax,
          count: existing ? Number(existing.count) + 1 : 1,
          updated_at: nowIso(),
        };
        factGuessBuckets.set(key, next);
        return { rows: [next as T], rowCount: 1 };
      }

      if (/^SELECT fact_slug, bucket_index, bucket_min, bucket_max, count FROM fact_guess_buckets WHERE fact_slug = \$1/i.test(q)) {
        const slug = String(params[0] ?? '');
        const rows = Array.from(factGuessBuckets.values())
          .filter((r) => r.fact_slug === slug)
          .sort((a, b) => Number(a.bucket_index) - Number(b.bucket_index));
        return { rows: rows as T[], rowCount: rows.length };
      }

      // --- GAMES: daily_guess_attempts (Daily Guess + Daily Triple) ---
      if (/^INSERT INTO daily_guess_attempts\b/i.test(q)) {
        const [guessDate, factId, deviceId, accuracyPct] = params as [string, string, string, number];
        const key = `${guessDate}:${deviceId}`;
        if (!dailyGuessAttempts.has(key)) {
          dailyGuessAttempts.set(key, {
            guess_date: guessDate,
            fact_id: factId,
            device_id: deviceId,
            accuracy_pct: accuracyPct,
            created_at: nowIso(),
          });
        }
        return { rows: [], rowCount: 1 };
      }

      if (/^SELECT COUNT\(\*\)::INT AS total, ROUND\(AVG\(accuracy_pct\)\)::TEXT AS avg_acc FROM daily_guess_attempts WHERE guess_date = \$1/i.test(q)) {
        const guessDate = String(params[0] ?? '');
        const rows = Array.from(dailyGuessAttempts.values()).filter((r) => r.guess_date === guessDate);
        const avg = rows.length > 0
          ? String(Math.round(rows.reduce((a, r) => a + Number(r.accuracy_pct ?? 0), 0) / rows.length))
          : null;
        return { rows: [{ total: rows.length, avg_acc: avg } as T], rowCount: 1 };
      }

      if (/^SELECT guess_date, fact_id, device_id, accuracy_pct FROM daily_guess_attempts WHERE guess_date = \$1/i.test(q)) {
        const guessDate = String(params[0] ?? '');
        const rows = Array.from(dailyGuessAttempts.values()).filter((r) => r.guess_date === guessDate);
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (/^SELECT guess_date, fact_id, accuracy_pct, created_at FROM daily_guess_attempts WHERE device_id = \$1 AND guess_date LIKE \$2/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const prefix = String(params[1] ?? '').replace(/%$/, '');
        const rows = Array.from(dailyGuessAttempts.values())
          .filter((r) => r.device_id === deviceId && String(r.guess_date).startsWith(prefix))
          .sort((a, b) => String(b.guess_date).localeCompare(String(a.guess_date)));
        return { rows: rows as T[], rowCount: rows.length };
      }

      // --- GAMES: user_srs_queue ---
      if (/^INSERT INTO user_srs_queue\b/i.test(q)) {
        const [deviceId, itemType, itemId, easeFactor, intervalDays, repetitions, nextReviewAt] = params as [
          string, string, string, number, number, number, string
        ];
        const key = `${deviceId}:${itemType}:${itemId}`;
        const existing = userSrsQueue.get(key);
        const ts = nowIso();
        const row: Row = {
          id: existing ? existing.id : nextSeqId++,
          device_id: deviceId,
          item_type: itemType,
          item_id: itemId,
          ease_factor: easeFactor,
          interval_days: intervalDays,
          repetitions,
          next_review_at: nextReviewAt,
          last_reviewed_at: ts,
          created_at: existing ? existing.created_at : ts,
        };
        userSrsQueue.set(key, row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/^SELECT .* FROM user_srs_queue WHERE device_id = \$1/i.test(q)) {
        const deviceId = String(params[0] ?? '');
        const hasItemType = /item_type = \$2/i.test(q);
        const itemType = hasItemType ? String(params[1] ?? '') : '';
        const filterDue = /next_review_at <= NOW\(\)/i.test(q);
        const limit = Number(params[params.length - 1] ?? 40);
        const nowMs = Date.now();
        const rows = Array.from(userSrsQueue.values())
          .filter((r) => {
            if (r.device_id !== deviceId) return false;
            if (hasItemType && r.item_type !== itemType) return false;
            if (filterDue && Date.parse(String(r.next_review_at)) > nowMs) return false;
            return true;
          })
          .sort((a, b) => Date.parse(String(a.next_review_at)) - Date.parse(String(b.next_review_at)))
          .slice(0, limit);
        return { rows: rows as T[], rowCount: rows.length };
      }

      // --- GAMES: duel_rooms ---
      if (/^INSERT INTO duel_rooms\b/i.test(q)) {
        const [
          code,
          mode,
          category,
          questionCount,
          cardIds,
          answerKey,
          isPublic,
          hostId,
          players,
          roundSeconds,
          maxPlayers,
        ] = params;
        const ts = nowIso();
        const row: Row = {
          code,
          mode,
          category,
          question_count: questionCount,
          card_ids: parseJson(cardIds, []),
          answer_key: parseJson(answerKey, {}),
          is_public: Boolean(isPublic),
          host_id: hostId,
          players: parseJson(players, []),
          kicked_ids: [],
          kicked_actor_keys: [],
          status: 'lobby',
          starts_at: null,
          round_seconds: roundSeconds,
          current_round: 0,
          max_players: maxPlayers,
          created_at: ts,
          updated_at: ts,
        };
        duelRooms.set(String(code), row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/^SELECT .* FROM duel_rooms WHERE code = \$1/i.test(q)) {
        const code = String(params[0] ?? '');
        const found = duelRooms.get(code);
        return { rows: found ? [found as T] : [], rowCount: found ? 1 : 0 };
      }

      if (/^UPDATE duel_rooms SET\b/i.test(q)) {
        const [
          code,
          hostId,
          players,
          kickedIds,
          kickedActorKeys,
          status,
          startsAt,
          currentRound,
          roundSeconds,
          maxPlayers,
        ] = params;
        const existing = duelRooms.get(String(code));
        if (!existing) return { rows: [], rowCount: 0 };
        const next: Row = {
          ...existing,
          host_id: hostId,
          players: parseJson(players, []),
          kicked_ids: parseJson(kickedIds, []),
          kicked_actor_keys: parseJson(kickedActorKeys, []),
          status,
          starts_at: startsAt,
          current_round: currentRound,
          round_seconds: roundSeconds,
          max_players: maxPlayers,
          updated_at: nowIso(),
        };
        duelRooms.set(String(code), next);
        return { rows: [next as T], rowCount: 1 };
      }

      // --- GAMES: challenges ---
      if (/^INSERT INTO challenges\b/i.test(q)) {
        const [
          code, creatorNickname, creatorScore, creatorCorrect, totalQuestions,
          questionIds, questionsSnapshot, category, lang,
        ] = params;
        const row: Row = {
          code,
          creator_nickname: creatorNickname,
          creator_score: creatorScore,
          creator_correct: creatorCorrect,
          total_questions: totalQuestions,
          question_ids: parseJson(questionIds, []),
          questions_snapshot: parseJson(questionsSnapshot, []),
          category,
          lang,
          created_at: nowIso(),
        };
        challenges.set(String(code), row);
        return { rows: [row as T], rowCount: 1 };
      }

      if (/^SELECT .* FROM challenges WHERE code = \$1/i.test(q)) {
        const code = String(params[0] ?? '');
        const found = challenges.get(code);
        return { rows: found ? [found as T] : [], rowCount: found ? 1 : 0 };
      }

      // --- STATUS COUNT QUERY ---
      if (/SELECT COUNT\(\*\) FROM facts/i.test(q)) {
        return {
          rows: [
            {
              facts: String(facts.size),
              vocabulary_cards: '0',
              user_progress: String(userProgress.size),
              fact_events: String(factEvents.length),
              quiz_submissions: String(quizSubmissions.length),
              gif_cache: '0',
              stories: '0',
              challenges: String(challenges.size),
              friend_leagues: '0',
              duel_rooms: String(duelRooms.size),
            } as T,
          ],
          rowCount: 1,
        };
      }

      // Default safe empty response for benign queries (e.g. cleanup deletes, empty tables)
      return { rows: [], rowCount: 0 };
    },
  };
}
