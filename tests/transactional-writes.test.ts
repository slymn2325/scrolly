import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveLocalFile(basePath: string): string | null {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.mts`,
    `${basePath}.js`,
    `${basePath}.mjs`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const resolved = resolveLocalFile(path.join(root, specifier.slice(2)));
      if (resolved) {
        return { url: resolved, shortCircuit: true };
      }
    }
    if (specifier === 'next/server') {
      const nextServerPath = path.join(root, 'node_modules/next/server.js');
      if (fs.existsSync(nextServerPath)) {
        return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      if (context.parentURL?.startsWith('file:')) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const resolved = resolveLocalFile(path.resolve(parentDir, specifier));
        if (resolved) {
          return { url: resolved, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && url.endsWith('.json')) {
      const filePath = fileURLToPath(url);
      const raw = fs.readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface ProfileRow {
  device_id: string;
  user_id: string | null;
  username: string;
  handle: string;
  xp: number;
  weekly_xp: number;
  daily_best_score: number;
  last_daily_quiz_date: string;
  streak: number;
  last_visit_date: string;
  last_active_date: string | null;
  seen_ids: string[];
  favorite_ids: string[];
  liked_ids: string[];
  vocab_notebook: unknown[];
  category_weights: Record<string, number>;
  category_accuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  ui_lang: string | null;
  native_lang: string | null;
  learning_langs: string[];
  active_target_lang: string;
  weekly_digest_opt_in: boolean;
  updated_at: Date;
}

interface UserRow {
  id: string;
  email: string;
  canonical_email: string | null;
  nickname: string;
  xp: number;
  weekly_xp: number;
  daily_best_score: number;
  last_daily_quiz_date: string;
  streak: number;
  last_visit_date: string;
  last_active_date: string | null;
  seen_ids: string[];
  favorite_ids: string[];
  liked_ids: string[];
  vocab_notebook: unknown[];
  category_weights: Record<string, number>;
  category_accuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  linked_device_ids: string[];
  guest_merged_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface OtpRow {
  id: string;
  email: string;
  code_hash: string;
  expires_at: Date;
  attempts: number;
  consumed_at: Date | null;
  created_at: Date;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
}

interface QuizRow {
  id: number;
  device_id: string;
  username: string;
  mode: string;
  score: number;
  correct_count: number;
  total_questions: number;
  quiz_date: string;
  created_at: Date;
}

interface SrsRow {
  id: number;
  device_id: string;
  item_type: string;
  item_id: string;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: Date;
  last_reviewed_at: Date | null;
  created_at: Date;
}

interface DbState {
  profiles: Map<string, ProfileRow>;
  users: Map<string, UserRow>;
  auth_otps: Map<string, OtpRow>;
  user_sessions: Map<string, SessionRow>;
  quiz_submissions: QuizRow[];
  user_srs_queue: Map<string, SrsRow>;
  fact_events: Array<{ device_id: string; user_id: string | null; fact_slug: string; event_type: string }>;
  fact_likes: Set<string>;
  nextId: number;
}

function cloneDbState(state: DbState): DbState {
  return {
    profiles: new Map(
      Array.from(state.profiles.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    users: new Map(
      Array.from(state.users.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    auth_otps: new Map(
      Array.from(state.auth_otps.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    user_sessions: new Map(
      Array.from(state.user_sessions.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    quiz_submissions: structuredClone(state.quiz_submissions),
    user_srs_queue: new Map(
      Array.from(state.user_srs_queue.entries()).map(([k, v]) => [k, structuredClone(v)])
    ),
    fact_events: structuredClone(state.fact_events),
    fact_likes: new Set(state.fact_likes),
    nextId: state.nextId,
  };
}

function parseJsonArg<T>(val: unknown, fallback: T): T {
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return (val as T) ?? fallback;
}

function makeDefaultProfile(deviceId: string): ProfileRow {
  return {
    device_id: deviceId,
    user_id: null,
    username: '',
    handle: '',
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
    ui_lang: null,
    native_lang: null,
    learning_langs: ['en'],
    active_target_lang: 'en',
    weekly_digest_opt_in: false,
    updated_at: new Date(),
  };
}

class TransactionalFakePgPool {
  state: DbState = {
    profiles: new Map(),
    users: new Map(),
    auth_otps: new Map(),
    user_sessions: new Map(),
    quiz_submissions: [],
    user_srs_queue: new Map(),
    fact_events: [],
    fact_likes: new Set(),
    nextId: 1,
  };

  private locks = new Map<string, { holder: object; waiters: Array<() => void> }>();
  activeClients = 0;
  totalCheckouts = 0;
  totalReleases = 0;
  lockHistory: Array<{ txId: number; table: string; key: string }> = [];
  private nextTxId = 1;
  failOnQuery: ((sql: string, params: unknown[]) => Error | null) | null = null;
  yieldMs = 12;

  private async acquireRowLock(holder: object, txId: number, table: string, key: string) {
    const lockKey = `${table}:${key}`;
    while (true) {
      const existing = this.locks.get(lockKey);
      if (!existing) {
        this.locks.set(lockKey, { holder, waiters: [] });
        this.lockHistory.push({ txId, table, key });
        return;
      }
      if (existing.holder === holder) {
        return;
      }
      await new Promise<void>((resolve) => {
        existing.waiters.push(resolve);
      });
    }
  }

  private releaseLocksFor(holder: object) {
    for (const [lockKey, entry] of this.locks.entries()) {
      if (entry.holder === holder) {
        this.locks.delete(lockKey);
        for (const wake of entry.waiters) wake();
      }
    }
  }

  async query(sql: string, params: unknown[] = []) {
    const client = await this.connect();
    try {
      return await client.query(sql, params);
    } finally {
      client.release();
    }
  }

  async connect() {
    this.activeClients += 1;
    this.totalCheckouts += 1;
    let released = false;
    let inTx = false;
    let txId = 0;
    let txSnapshot: DbState | null = null;
    const holder = {};

    const executeQuery = async (rawSql: string, params: unknown[] = []) => {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (this.failOnQuery) {
        const injected = this.failOnQuery(sql, params);
        if (injected) throw injected;
      }

      if (sql === 'BEGIN') {
        inTx = true;
        txId = this.nextTxId++;
        txSnapshot = cloneDbState(this.state);
        return { rows: [], rowCount: 0 };
      }

      if (sql === 'COMMIT') {
        inTx = false;
        txSnapshot = null;
        this.releaseLocksFor(holder);
        return { rows: [], rowCount: 0 };
      }

      if (sql === 'ROLLBACK') {
        if (inTx && txSnapshot) {
          this.state = txSnapshot;
        }
        inTx = false;
        txSnapshot = null;
        this.releaseLocksFor(holder);
        return { rows: [], rowCount: 0 };
      }

      // ---- PROFILES ----
      if (sql.startsWith('INSERT INTO profiles (device_id) VALUES ($1) ON CONFLICT (device_id) DO NOTHING')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        if (!this.state.profiles.has(deviceId)) {
          this.state.profiles.set(deviceId, makeDefaultProfile(deviceId));
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('INSERT INTO profiles (device_id, user_id, username)') && sql.includes('ON CONFLICT (device_id) DO NOTHING')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        if (!this.state.profiles.has(deviceId)) {
          const row = makeDefaultProfile(deviceId);
          row.user_id = (params[1] as string | null) ?? null;
          row.username = (params[2] as string | null) ?? 'Merak Kâşifi';
          this.state.profiles.set(deviceId, row);
          return { rows: [{ device_id: deviceId }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('SELECT') && sql.includes('FROM profiles WHERE device_id = $1')) {
        const deviceId = String(params[0]);
        if (inTx && sql.includes('FOR UPDATE')) {
          await this.acquireRowLock(holder, txId, 'profiles', deviceId);
          await delay(this.yieldMs);
        }
        const row = this.state.profiles.get(deviceId);
        if (sql.includes('user_id IS NOT NULL AND user_id <> $2')) {
          const excludeUserId = String(params[1]);
          const matched = row && row.user_id && row.user_id !== excludeUserId ? [{ owner: row.user_id }] : [];
          return { rows: matched, rowCount: matched.length };
        }
        return { rows: row ? [structuredClone(row)] : [], rowCount: row ? 1 : 0 };
      }

      if (sql.startsWith('INSERT INTO profiles ( device_id, user_id, username, handle, xp,')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId) ?? makeDefaultProfile(deviceId);
        const xp = Number(params[4] ?? 0);
        const weeklyXp = Number(params[5] ?? 0);
        const updated: ProfileRow = {
          ...existing,
          device_id: deviceId,
          user_id: existing.user_id ?? ((params[1] as string | null) ?? null),
          username: String(params[2] ?? existing.username),
          handle: String(params[3] ?? '').trim() || existing.handle,
          xp: Math.max(existing.xp, xp),
          weekly_xp: Math.max(existing.weekly_xp, weeklyXp),
          daily_best_score: Math.max(existing.daily_best_score, Number(params[6] ?? 0)),
          last_daily_quiz_date: String(params[7] ?? existing.last_daily_quiz_date),
          streak: Math.max(existing.streak, Number(params[8] ?? 0)),
          last_visit_date: String(params[9] ?? existing.last_visit_date),
          seen_ids: parseJsonArg<string[]>(params[10], []),
          favorite_ids: parseJsonArg<string[]>(params[11], []),
          liked_ids: parseJsonArg<string[]>(params[12], []),
          vocab_notebook: parseJsonArg<unknown[]>(params[13], []),
          category_weights: parseJsonArg<Record<string, number>>(params[14], {}),
          category_accuracy: parseJsonArg<Record<string, { attempts: number; totalPct: number }>>(params[15], {}),
          badges: parseJsonArg<string[]>(params[16], []),
          ui_lang: (params[17] as string | null) ?? existing.ui_lang,
          native_lang: (params[18] as string | null) ?? existing.native_lang,
          learning_langs: (params[19] as string[]) ?? existing.learning_langs,
          active_target_lang: String(params[20] ?? existing.active_target_lang),
          weekly_digest_opt_in: Boolean(params[21]),
          updated_at: new Date(),
        };
        this.state.profiles.set(deviceId, updated);
        return { rows: [{ updated_at: updated.updated_at }], rowCount: 1 };
      }

      if (sql.startsWith('INSERT INTO profiles ( device_id, username, handle, xp, weekly_xp, daily_best_score,')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId) ?? makeDefaultProfile(deviceId);
        const xpAward = Number(params[3] ?? 0);
        const dailyScore = Number(params[4] ?? 0);
        const quizDate = String(params[6] ?? '');
        const mode = String(params[7] ?? '');
        const updated: ProfileRow = {
          ...existing,
          username: String(params[1] ?? existing.username),
          handle: String(params[2] ?? '').trim() || existing.handle,
          xp: existing.xp + xpAward,
          weekly_xp: existing.weekly_xp + xpAward,
          daily_best_score:
            mode === 'daily'
              ? Math.max(existing.daily_best_score, dailyScore)
              : existing.daily_best_score,
          last_daily_quiz_date: mode === 'daily' ? quizDate : existing.last_daily_quiz_date,
          streak: xpAward > 0 ? Math.max(existing.streak, 1) : existing.streak,
          updated_at: new Date(),
        };
        this.state.profiles.set(deviceId, updated);
        return { rows: [], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE profiles SET user_id = COALESCE(user_id, $2)')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId) ?? makeDefaultProfile(deviceId);
        const xpDelta = Number(params[3] ?? 0);
        const updated: ProfileRow = {
          ...existing,
          user_id: existing.user_id ?? ((params[1] as string | null) ?? null),
          username: (params[2] as string | null) || existing.username || 'Merak Kâşifi',
          xp: existing.xp + xpDelta,
          weekly_xp: existing.weekly_xp + xpDelta,
          streak: xpDelta > 0 ? Math.max(existing.streak, 1) : existing.streak,
          seen_ids: parseJsonArg<string[]>(params[4], []),
          favorite_ids: parseJsonArg<string[]>(params[5], []),
          liked_ids: parseJsonArg<string[]>(params[6], []),
          updated_at: new Date(),
        };
        this.state.profiles.set(deviceId, updated);
        return { rows: [], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE profiles SET username = $2, handle =')) {
        const deviceId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId);
        if (!existing) return { rows: [], rowCount: 0 };
        existing.username = String(params[1] ?? existing.username);
        existing.daily_best_score = Math.max(existing.daily_best_score, Number(params[3] ?? 0));
        existing.last_daily_quiz_date = String(params[4] ?? existing.last_daily_quiz_date);
        existing.updated_at = new Date();
        return { rows: [], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE profiles SET user_id = $2, updated_at = NOW() WHERE device_id = $1 AND user_id IS NULL')) {
        const deviceId = String(params[0]);
        const userId = String(params[1]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId);
        if (existing && !existing.user_id) {
          existing.user_id = userId;
          return { rows: [{ device_id: deviceId }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('UPDATE profiles SET user_id = $2 WHERE device_id = $1')) {
        const deviceId = String(params[0]);
        const userId = String(params[1]);
        if (inTx) await this.acquireRowLock(holder, txId, 'profiles', deviceId);
        const existing = this.state.profiles.get(deviceId);
        if (existing && (!existing.user_id || existing.user_id === userId)) {
          existing.user_id = userId;
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('UPDATE profiles SET user_id = $2, username = CASE')) {
        const deviceIds = (params[0] as string[]) ?? [];
        const userId = String(params[1]);
        for (const id of deviceIds) {
          if (inTx) await this.acquireRowLock(holder, txId, 'profiles', id);
          const existing = this.state.profiles.get(id);
          if (existing && (!existing.user_id || existing.user_id === userId)) {
            existing.user_id = userId;
          }
        }
        return { rows: [], rowCount: deviceIds.length };
      }

      // ---- QUIZ SUBMISSIONS ----
      if (sql.startsWith('INSERT INTO quiz_submissions')) {
        const deviceId = String(params[0]);
        const username = String(params[1]);
        const mode = String(params[2]);
        const score = Number(params[3]);
        const correctCount = Number(params[4]);
        const totalQuestions = Number(params[5]);
        const quizDate = String(params[6]);

        const lockKey = `daily:${deviceId}:${quizDate}`;
        if (mode === 'daily') {
          await this.acquireRowLock(holder, txId, 'quiz_submissions', lockKey);
          await delay(this.yieldMs);
        }

        const hasConflict = this.state.quiz_submissions.some(
          (q) =>
            mode === 'daily' &&
            quizDate.trim() !== '' &&
            q.device_id === deviceId &&
            q.mode === 'daily' &&
            q.quiz_date === quizDate
        );

        if (hasConflict) {
          if (
            sql.includes('ON CONFLICT (device_id, mode, quiz_date)') &&
            sql.includes("WHERE mode = 'daily' AND quiz_date IS NOT NULL AND TRIM(quiz_date) <> ''") &&
            sql.includes('DO NOTHING')
          ) {
            return { rows: [], rowCount: 0 };
          }
          const err = new Error('duplicate key value violates unique constraint "idx_quiz_submissions_daily_once"') as Error & { code?: string };
          err.code = '23505';
          throw err;
        }

        const id = this.state.nextId++;
        this.state.quiz_submissions.push({
          id,
          device_id: deviceId,
          username,
          mode,
          score,
          correct_count: correctCount,
          total_questions: totalQuestions,
          quiz_date: quizDate,
          created_at: new Date(),
        });
        return { rows: [{ id }], rowCount: 1 };
      }

      // ---- AUTH OTPS ----
      if (sql.startsWith('SELECT id, code_hash, expires_at, attempts, consumed_at FROM auth_otps')) {
        const email = String(params[0]);
        if (inTx && sql.includes('FOR UPDATE')) {
          await this.acquireRowLock(holder, txId, 'auth_otps', email);
        }
        const matches = Array.from(this.state.auth_otps.values())
          .filter((o) => o.email === email)
          .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
        return { rows: matches[0] ? [structuredClone(matches[0])] : [], rowCount: matches[0] ? 1 : 0 };
      }

      if (sql.startsWith('UPDATE auth_otps SET consumed_at = NOW(), code_hash =')) {
        const otpId = String(params[0]);
        const row = this.state.auth_otps.get(otpId);
        if (!row || row.consumed_at !== null) {
          return { rows: [], rowCount: 0 };
        }
        row.consumed_at = new Date();
        row.code_hash = '';
        return { rows: [{ id: row.id }], rowCount: 1 };
      }

      // ---- USERS ----
      if (sql.startsWith('SELECT') && sql.includes('FROM users WHERE canonical_email = $1')) {
        const canonical = String(params[0]);
        const cleanEmail = String(params[1]);
        if (inTx && sql.includes('FOR UPDATE')) {
          await this.acquireRowLock(holder, txId, 'users', canonical);
        }
        const found = Array.from(this.state.users.values()).find(
          (u) => u.canonical_email === canonical || u.email === cleanEmail || u.email === canonical
        );
        return { rows: found ? [structuredClone(found)] : [], rowCount: found ? 1 : 0 };
      }

      if (sql.startsWith('SELECT') && sql.includes('FROM users WHERE id = $1')) {
        const userId = String(params[0]);
        if (inTx && sql.includes('FOR UPDATE')) {
          await this.acquireRowLock(holder, txId, 'users', userId);
          await delay(this.yieldMs);
        }
        const found = this.state.users.get(userId);
        return { rows: found ? [structuredClone(found)] : [], rowCount: found ? 1 : 0 };
      }

      if (sql.startsWith('SELECT id FROM users WHERE id <> $1 AND linked_device_ids ? $2')) {
        const excludeId = String(params[0]);
        const deviceId = String(params[1]);
        const found = Array.from(this.state.users.values()).find(
          (u) => u.id !== excludeId && u.linked_device_ids.includes(deviceId)
        );
        return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
      }

      if (sql.startsWith('INSERT INTO users (id, email, canonical_email)')) {
        const id = String(params[0]);
        const email = String(params[1]);
        const canonical = String(params[2]);
        if (inTx) await this.acquireRowLock(holder, txId, 'users', canonical);
        const now = new Date();
        const user: UserRow = {
          id,
          email,
          canonical_email: canonical,
          nickname: 'Merak Kâşifi',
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
          created_at: now,
          updated_at: now,
        };
        this.state.users.set(id, user);
        return { rows: [structuredClone(user)], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE users SET nickname = $2, xp = COALESCE(xp, 0) + $3')) {
        const userId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'users', userId);
        const user = this.state.users.get(userId);
        if (!user) return { rows: [], rowCount: 0 };
        const xpDelta = Number(params[2] ?? 0);
        user.nickname = String(params[1]);
        user.xp += xpDelta;
        user.weekly_xp += xpDelta;
        if (xpDelta > 0) user.streak = Math.max(user.streak, 1);
        user.liked_ids = parseJsonArg<string[]>(params[3], []);
        user.linked_device_ids = parseJsonArg<string[]>(params[4], []);
        user.favorite_ids = parseJsonArg<string[]>(params[5], []);
        user.seen_ids = parseJsonArg<string[]>(params[6], []);
        user.updated_at = new Date();
        return { rows: [], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE users SET nickname = $2, xp = $3')) {
        const userId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'users', userId);
        const user = this.state.users.get(userId);
        if (!user) return { rows: [], rowCount: 0 };
        user.nickname = String(params[1]);
        user.xp = Number(params[2]);
        user.weekly_xp = Number(params[3]);
        user.daily_best_score = Number(params[4]);
        user.last_daily_quiz_date = String(params[5]);
        user.streak = Number(params[6]);
        user.last_visit_date = String(params[7]);
        user.seen_ids = parseJsonArg<string[]>(params[8], []);
        user.favorite_ids = parseJsonArg<string[]>(params[9], []);
        user.liked_ids = parseJsonArg<string[]>(params[10], []);
        user.vocab_notebook = parseJsonArg<unknown[]>(params[11], []);
        user.category_weights = parseJsonArg<Record<string, number>>(params[12], {});
        user.category_accuracy = parseJsonArg<Record<string, { attempts: number; totalPct: number }>>(params[13], {});
        user.badges = parseJsonArg<string[]>(params[14], []);
        user.linked_device_ids = parseJsonArg<string[]>(params[15], []);
        user.updated_at = new Date();
        return { rows: [structuredClone(user)], rowCount: 1 };
      }

      // ---- USER SESSIONS ----
      if (sql.startsWith('INSERT INTO user_sessions')) {
        const sessionId = String(params[0]);
        if (inTx) await this.acquireRowLock(holder, txId, 'user_sessions', sessionId);
        this.state.user_sessions.set(sessionId, {
          id: sessionId,
          user_id: String(params[1]),
          token_hash: String(params[2]),
          expires_at: new Date(Date.now() + 30 * 86_400_000),
        });
        return { rows: [], rowCount: 1 };
      }

      // ---- USER SRS QUEUE ----
      if (sql.startsWith('INSERT INTO user_srs_queue (device_id, item_type, item_id)')) {
        const key = `${params[0]}:${params[1]}:${params[2]}`;
        if (inTx) await this.acquireRowLock(holder, txId, 'user_srs_queue', key);
        if (!this.state.user_srs_queue.has(key)) {
          const now = new Date();
          this.state.user_srs_queue.set(key, {
            id: this.state.nextId++,
            device_id: String(params[0]),
            item_type: String(params[1]),
            item_id: String(params[2]),
            ease_factor: 2.5,
            interval_days: 1,
            repetitions: 0,
            next_review_at: now,
            last_reviewed_at: null,
            created_at: now,
          });
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('SELECT * FROM user_srs_queue')) {
        const key = `${params[0]}:${params[1]}:${params[2]}`;
        if (inTx && sql.includes('FOR UPDATE')) {
          await this.acquireRowLock(holder, txId, 'user_srs_queue', key);
          await delay(this.yieldMs);
        }
        const row = this.state.user_srs_queue.get(key);
        return { rows: row ? [structuredClone(row)] : [], rowCount: row ? 1 : 0 };
      }

      if (sql.startsWith('UPDATE user_srs_queue SET ease_factor = $4')) {
        const key = `${params[0]}:${params[1]}:${params[2]}`;
        if (inTx) await this.acquireRowLock(holder, txId, 'user_srs_queue', key);
        const row = this.state.user_srs_queue.get(key);
        if (!row) return { rows: [], rowCount: 0 };
        row.ease_factor = Number(params[3]);
        row.interval_days = Number(params[4]);
        row.repetitions = Number(params[5]);
        row.next_review_at = new Date(String(params[6]));
        row.last_reviewed_at = params[7] ? new Date(String(params[7])) : new Date();
        return { rows: [structuredClone(row)], rowCount: 1 };
      }

      // ---- FACT EVENTS & LIKES & FACTS ----
      if (sql.startsWith('SELECT slug AS matched FROM facts') || sql.startsWith('SELECT id AS matched FROM vocabulary_cards')) {
        const slugs = (params[0] as string[]) ?? [];
        return { rows: slugs.map((s) => ({ matched: s })), rowCount: slugs.length };
      }

      if (sql.startsWith('SELECT id FROM fact_events')) {
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('INSERT INTO fact_events')) {
        const id = this.state.nextId++;
        this.state.fact_events.push({
          device_id: String(params[0]),
          user_id: (params[1] as string | null) ?? null,
          fact_slug: String(params[2]),
          event_type: String(params[4]),
        });
        return { rows: [{ id }], rowCount: 1 };
      }

      if (sql.startsWith('INSERT INTO fact_likes')) {
        const key = `${params[0]}:${params[1]}`;
        if (this.state.fact_likes.has(key)) return { rows: [], rowCount: 0 };
        this.state.fact_likes.add(key);
        return { rows: [{ id: this.state.nextId++ }], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE facts SET likes_count')) {
        return { rows: [{ slug: String(params[0]), likes_count: 1 }], rowCount: 1 };
      }

      if (sql.startsWith('UPDATE fact_events SET user_id = $2')) {
        return { rows: [], rowCount: 0 };
      }

      if (sql.startsWith('SELECT fact_slug FROM fact_likes') || sql.startsWith('SELECT quiz_date, MAX(score)')) {
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    };

    return {
      query: executeQuery,
      release: () => {
        if (!released) {
          released = true;
          this.activeClients -= 1;
          this.totalReleases += 1;
          this.releaseLocksFor(holder);
        }
      },
    };
  }
}

const { withTransaction, upsertSrsReviewServer } = await import('@/lib/db');
const { upsertProfileState, recordQuizSubmission } = await import('@/lib/dbActions');
const {
  verifyOtpAndCreateSession,
  syncAuthenticatedUserFromEvents,
  requestOtpChallenge,
  SESSION_COOKIE_NAME,
  buildSignedSessionCookieValue,
} = await import('@/lib/auth');
const { POST: postEvents } = await import('@/app/api/events/route');
const { POST: postSrs } = await import('@/app/api/srs/route');
const { createHash } = await import('node:crypto');

function installFakeDb(): TransactionalFakePgPool {
  const fakePool = new TransactionalFakePgPool();
  process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/scrolly_test';
  (globalThis as Record<string, unknown>).__scrollyPgPool = fakePool;
  (globalThis as Record<string, unknown>).__scrollySchemaReadyPromise = Promise.resolve();
  return fakePool;
}

function clearFakeDb() {
  delete process.env.DATABASE_URL;
  delete (globalThis as Record<string, unknown>).__scrollyPgPool;
  delete (globalThis as Record<string, unknown>).__scrollySchemaReadyPromise;
}

test('withTransaction commits on success, rolls back on error, and always releases client', async () => {
  const pool = installFakeDb();
  try {
    const okValue = await withTransaction(async (client) => {
      await client.query(`INSERT INTO profiles (device_id) VALUES ($1) ON CONFLICT (device_id) DO NOTHING`, ['tx-device-ok']);
      return 'committed';
    });
    assert.equal(okValue, 'committed');
    assert.ok(pool.state.profiles.has('tx-device-ok'));
    assert.equal(pool.activeClients, 0);

    await assert.rejects(
      () =>
        withTransaction(async (client) => {
          await client.query(`INSERT INTO profiles (device_id) VALUES ($1) ON CONFLICT (device_id) DO NOTHING`, ['tx-device-fail']);
          throw new Error('forced_tx_failure');
        }),
      /forced_tx_failure/
    );
    assert.equal(pool.state.profiles.has('tx-device-fail'), false);
    assert.equal(pool.activeClients, 0);
    assert.equal(pool.totalCheckouts, pool.totalReleases);
  } finally {
    clearFakeDb();
  }
});

test('concurrent upsertProfileState calls preserve all seen, liked, favorite, vocab, stats, and badges', async () => {
  const pool = installFakeDb();
  try {
    const deviceId = 'device-concurrent-profile-1';
    const [resA, resB] = await Promise.all([
      upsertProfileState({
        deviceId,
        username: 'Tab A',
        xp: 40,
        seenIds: ['fact-a1', 'fact-a2'],
        likedIds: ['fact-a1'],
        favoriteIds: ['fact-a2'],
        vocabNotebook: [
          {
            id: 'v-alpha',
            word: 'ephemeral',
            phonetic: '',
            partOfSpeech: 'sıfat',
            meaningTr: 'geçici',
            exampleEn: '',
            exampleTr: '',
            savedAt: '2026-12-09T10:00:00.000Z',
          },
        ],
        categoryWeights: { space: 2.5 },
        categoryAccuracy: { space: { attempts: 3, totalPct: 240 } },
        badges: ['badge-a'],
      }),
      upsertProfileState({
        deviceId,
        username: 'Tab B',
        xp: 80,
        seenIds: ['fact-b1'],
        likedIds: ['fact-b1'],
        favoriteIds: ['fact-b1'],
        vocabNotebook: [
          {
            id: 'v-beta',
            word: 'ubiquitous',
            phonetic: '',
            partOfSpeech: 'sıfat',
            meaningTr: 'her yerde',
            exampleEn: '',
            exampleTr: '',
            savedAt: '2026-12-09T10:01:00.000Z',
          },
        ],
        categoryWeights: { nature: 4.0 },
        categoryAccuracy: { nature: { attempts: 2, totalPct: 180 } },
        badges: ['badge-b'],
      }),
    ]);

    assert.equal(resA.persisted, true);
    assert.equal(resB.persisted, true);
    assert.equal(pool.activeClients, 0);

    const saved = pool.state.profiles.get(deviceId);
    assert.ok(saved);
    assert.deepEqual(new Set(saved.seen_ids), new Set(['fact-a1', 'fact-a2', 'fact-b1']));
    assert.deepEqual(new Set(saved.liked_ids), new Set(['fact-a1', 'fact-b1']));
    assert.deepEqual(new Set(saved.favorite_ids), new Set(['fact-a2', 'fact-b1']));
    assert.equal(saved.vocab_notebook.length, 2);
    assert.equal(saved.category_weights.space, 2.5);
    assert.equal(saved.category_weights.nature, 4);
    assert.equal(saved.category_accuracy.space.attempts, 3);
    assert.equal(saved.category_accuracy.nature.attempts, 2);
    assert.deepEqual(new Set(saved.badges), new Set(['badge-a', 'badge-b']));
  } finally {
    clearFakeDb();
  }
});

test('concurrent POST /api/events and syncAuthenticatedUserFromEvents preserve all likes, saves, and seen items', async () => {
  const pool = installFakeDb();
  try {
    const deviceId = 'device-events-race-1';
    const userId = 'user-events-race-1';
    pool.state.users.set(userId, {
      id: userId,
      email: 'events@example.com',
      canonical_email: 'events@example.com',
      nickname: 'Explorer',
      xp: 10,
      weekly_xp: 10,
      daily_best_score: 0,
      last_daily_quiz_date: '',
      streak: 1,
      last_visit_date: '',
      last_active_date: null,
      seen_ids: ['initial-seen'],
      favorite_ids: [],
      liked_ids: [],
      vocab_notebook: [],
      category_weights: {},
      category_accuracy: {},
      badges: [],
      linked_device_ids: [deviceId],
      guest_merged_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const makeReq = (events: Array<{ fact_slug: string; event_type: string }>) =>
      new Request('http://localhost:3000/api/events', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          device_id: deviceId,
          events,
        }),
      });

    const [evRes1, evRes2] = await Promise.all([
      postEvents(
        makeReq([
          { fact_slug: 'slug-ev-1', event_type: 'like' },
          { fact_slug: 'slug-ev-1', event_type: 'view' },
        ])
      ),
      postEvents(
        makeReq([
          { fact_slug: 'slug-ev-2', event_type: 'save' },
          { fact_slug: 'slug-ev-2', event_type: 'view' },
        ])
      ),
    ]);

    assert.equal(evRes1.status, 200);
    assert.equal(evRes2.status, 200);

    const profile = pool.state.profiles.get(deviceId);
    assert.ok(profile);
    assert.deepEqual(new Set(profile.seen_ids), new Set(['slug-ev-1', 'slug-ev-2']));
    assert.deepEqual(new Set(profile.liked_ids), new Set(['slug-ev-1']));
    assert.deepEqual(new Set(profile.favorite_ids), new Set(['slug-ev-2']));

    await Promise.all([
      syncAuthenticatedUserFromEvents({
        userId,
        deviceId,
        xpDelta: 15,
        addedLikes: ['slug-ev-1'],
        addedSeenIds: ['slug-ev-1'],
      }),
      syncAuthenticatedUserFromEvents({
        userId,
        deviceId,
        xpDelta: 20,
        addedFavorites: ['slug-ev-2'],
        addedSeenIds: ['slug-ev-2'],
      }),
    ]);

    const user = pool.state.users.get(userId);
    assert.ok(user);
    assert.equal(user.xp, 45);
    assert.deepEqual(new Set(user.liked_ids), new Set(['slug-ev-1']));
    assert.deepEqual(new Set(user.favorite_ids), new Set(['slug-ev-2']));
    assert.deepEqual(new Set(user.seen_ids), new Set(['initial-seen', 'slug-ev-1', 'slug-ev-2']));
    assert.equal(pool.activeClients, 0);
  } finally {
    clearFakeDb();
  }
});

test('concurrent daily recordQuizSubmission calls return cleanly with zero unique-constraint errors and award XP once', async () => {
  const pool = installFakeDb();
  try {
    const deviceId = 'device-daily-quiz-race-1';
    const today = new Date().toISOString().slice(0, 10);

    // Use distinct scores so the in-memory 8s dedupe does not short-circuit before PostgreSQL
    const [r1, r2] = await Promise.all([
      recordQuizSubmission({
        deviceId,
        username: 'Quizzer',
        mode: 'daily',
        score: 300,
        correctCount: 3,
        totalQuestions: 5,
        clientDate: today,
      }),
      recordQuizSubmission({
        deviceId,
        username: 'Quizzer',
        mode: 'daily',
        score: 350,
        correctCount: 4,
        totalQuestions: 5,
        clientDate: today,
      }),
    ]);

    assert.equal(r1.persisted, true);
    assert.equal(r2.persisted, true);
    assert.equal(pool.state.quiz_submissions.length, 1);
    assert.equal([r1.xpAwarded, r2.xpAwarded].filter((xp) => xp > 0).length, 1);
    assert.equal([r1.xpAwarded, r2.xpAwarded].filter((xp) => xp === 0).length, 1);

    const profile = pool.state.profiles.get(deviceId);
    assert.ok(profile);
    assert.equal(profile.xp, r1.xpAwarded + r2.xpAwarded);
    assert.equal(profile.daily_best_score, Math.max(r1.safeScore, r2.safeScore));
    assert.equal(pool.activeClients, 0);
  } finally {
    clearFakeDb();
  }
});

test('verifyOtpAndCreateSession rolls back OTP consumption on session insert failure and allows retry with same code', async () => {
  const pool = installFakeDb();
  try {
    process.env.AUTH_SECRET = 'test-otp-pepper';
    const email = 'rollback-user@example.com';
    const code = '654321';
    const guestId = 'guest-device-otp-1';
    const codeHash = createHash('sha256')
      .update(`${process.env.AUTH_SECRET}:otp:${email}:${code}`)
      .digest('hex');

    pool.state.auth_otps.set('otp-1', {
      id: 'otp-1',
      email,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + 10 * 60_000),
      attempts: 0,
      consumed_at: null,
      created_at: new Date(),
    });
    pool.state.profiles.set(guestId, {
      ...makeDefaultProfile(guestId),
      xp: 55,
      seen_ids: ['guest-fact-1'],
    });

    let failOnce = true;
    pool.failOnQuery = (sql) => {
      if (failOnce && sql.startsWith('INSERT INTO user_sessions')) {
        failOnce = false;
        return new Error('simulated_session_insert_failure');
      }
      return null;
    };

    await assert.rejects(
      () =>
        verifyOtpAndCreateSession({
          email,
          code,
          guestId,
          lang: 'en',
        }),
      /simulated_session_insert_failure/
    );

    // OTP must still be unconsumed after rollback
    const otpAfterFailure = pool.state.auth_otps.get('otp-1');
    assert.ok(otpAfterFailure);
    assert.equal(otpAfterFailure.consumed_at, null);
    assert.equal(otpAfterFailure.code_hash, codeHash);
    assert.equal(pool.state.user_sessions.size, 0);
    assert.equal(pool.activeClients, 0);

    // Retrying with the exact same valid 6-digit code must succeed
    pool.lockHistory = [];
    const retryOutcome = await verifyOtpAndCreateSession({
      email,
      code,
      guestId,
      lang: 'en',
    });

    assert.equal(retryOutcome.ok, true);
    assert.equal(retryOutcome.status, 200);
    assert.ok(retryOutcome.sessionToken);
    assert.ok(retryOutcome.user);
    assert.equal(retryOutcome.user.xp, 55);
    assert.equal(pool.state.user_sessions.size, 1);
    assert.notEqual(pool.state.auth_otps.get('otp-1')?.consumed_at, null);

    // Verify fixed lock acquisition order: auth_otps -> users -> profiles -> user_sessions
    const firstSeenOrder: string[] = [];
    for (const entry of pool.lockHistory) {
      if (!firstSeenOrder.includes(entry.table)) {
        firstSeenOrder.push(entry.table);
      }
    }
    assert.deepEqual(firstSeenOrder, ['auth_otps', 'users', 'profiles', 'user_sessions']);
    assert.equal(pool.activeClients, 0);
  } finally {
    clearFakeDb();
  }
});

test('concurrent SRS reviews serialize on FOR UPDATE, follow 1->3->7->21 SM-2 ladder, and propagate DB errors', async () => {
  const pool = installFakeDb();
  try {
    const deviceId = 'device-srs-race-1';
    const itemType = 'vocab';
    const itemId = 'word-serendipity';

    // Two concurrent "good" (quality=4) reviews on a new card must serialize:
    // Review 1 -> reps=1, intervalDays=1
    // Review 2 -> reps=2, intervalDays=3 (NOT 6!)
    const [first, second] = await Promise.all([
      upsertSrsReviewServer({ deviceId, itemType, itemId, quality: 4 }),
      upsertSrsReviewServer({ deviceId, itemType, itemId, quality: 4 }),
    ]);

    assert.ok(first);
    assert.ok(second);
    const intervals = [first.intervalDays, second.intervalDays].sort((a, b) => a - b);
    const reps = [first.repetitions, second.repetitions].sort((a, b) => a - b);
    assert.deepEqual(intervals, [1, 3]);
    assert.deepEqual(reps, [1, 2]);

    // Next two reviews via POST /api/srs must advance to 7 and 21 days
    const makeSrsReq = () =>
      new Request('http://localhost:3000/api/srs', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          deviceId,
          itemType,
          itemId,
          grade: 'good',
        }),
      });

    const resp3 = await postSrs(makeSrsReq());
    assert.equal(resp3.status, 200);
    const body3 = (await resp3.json()) as { ok: boolean; item: { intervalDays: number; nextReviewAt: string } };
    assert.equal(body3.ok, true);
    assert.equal(body3.item.intervalDays, 7);

    const resp4 = await postSrs(makeSrsReq());
    assert.equal(resp4.status, 200);
    const body4 = (await resp4.json()) as { ok: boolean; item: { intervalDays: number; nextReviewAt: string } };
    assert.equal(body4.ok, true);
    assert.equal(body4.item.intervalDays, 21);

    // Persisted DB next_review_at must match returned nextReviewAt exactly
    const dbRow = pool.state.user_srs_queue.get(`${deviceId}:${itemType}:${itemId}`);
    assert.ok(dbRow);
    assert.equal(dbRow.next_review_at.toISOString(), body4.item.nextReviewAt);

    // Forced DB failure must propagate (503 from POST /api/srs, rejection from upsertSrsReviewServer)
    pool.failOnQuery = (sql) =>
      sql.startsWith('UPDATE user_srs_queue') ? new Error('forced_srs_db_error') : null;

    await assert.rejects(
      () => upsertSrsReviewServer({ deviceId, itemType, itemId, quality: 4 }),
      /forced_srs_db_error/
    );
    const errResp = await postSrs(makeSrsReq());
    assert.equal(errResp.status, 503);
    const errBody = (await errResp.json()) as { ok: boolean };
    assert.equal(errBody.ok, false);
    assert.equal(pool.activeClients, 0);
  } finally {
    clearFakeDb();
  }
});

test('in-memory fallback when DATABASE_URL is unset remains functional', async () => {
  clearFakeDb();

  const profileRes = await upsertProfileState({
    deviceId: 'mem-device-1',
    username: 'MemUser',
    seenIds: ['mem-fact-1'],
    likedIds: ['mem-fact-1'],
  });
  assert.equal(profileRes.persisted, false);
  assert.deepEqual(profileRes.profile?.likedIds, ['mem-fact-1']);

  const quizRes = await recordQuizSubmission({
    deviceId: 'mem-device-1',
    username: 'MemUser',
    mode: 'daily',
    score: 250,
    correctCount: 3,
    totalQuestions: 5,
  });
  assert.equal(quizRes.persisted, false);
  assert.ok(quizRes.xpAwarded > 0);

  const otpReq = await requestOtpChallenge({
    email: 'mem-user@example.com',
    clientIp: '127.0.0.1',
    lang: 'en',
  });
  assert.equal(otpReq.ok, true);
  assert.ok(otpReq.devOtpCode);

  const otpVerify = await verifyOtpAndCreateSession({
    email: 'mem-user@example.com',
    code: otpReq.devOtpCode!,
    guestId: 'mem-device-1',
    lang: 'en',
  });
  assert.equal(otpVerify.ok, true);
  assert.ok(otpVerify.sessionToken);

  const srsResp = await postSrs(
    new Request('http://localhost:3000/api/srs', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        cookie: `${SESSION_COOKIE_NAME}=${buildSignedSessionCookieValue(otpVerify.sessionToken!)}`,
      },
      body: JSON.stringify({
        deviceId: 'mem-device-1',
        itemType: 'fact',
        itemId: 'mem-fact-1',
        grade: 'good',
      }),
    })
  );
  assert.equal(srsResp.status, 200);
  const srsBody = (await srsResp.json()) as { ok: boolean; source: string; item: { intervalDays: number } };
  assert.equal(srsBody.ok, true);
  assert.equal(srsBody.source, 'memory');
  assert.equal(srsBody.item.intervalDays, 1);
});
