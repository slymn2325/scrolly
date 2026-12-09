import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

test('all 12 enabled languages define non-empty localized notification empty-state copy', async () => {
  const { ENABLED_LANG_CODES } = await import(
    pathToFileURL(path.join(root, 'lib/languages.ts')).href
  );
  const { getUiChromeCopy } = await import(
    pathToFileURL(path.join(root, 'lib/uiChromeCopy.ts')).href
  );

  assert.equal(ENABLED_LANG_CODES.length, 12);

  const enCopy = getUiChromeCopy('en');
  assert.equal(enCopy.notificationsEmptyTitle, 'Nothing new');
  assert.equal(
    enCopy.notificationsEmptyBody,
    'Streak, league, and duel news will land here.'
  );

  for (const code of ENABLED_LANG_CODES) {
    const copy = getUiChromeCopy(code);
    assert.ok(
      typeof copy.notificationsEmptyTitle === 'string' &&
        copy.notificationsEmptyTitle.trim().length > 0,
      `${code} must define a non-empty notificationsEmptyTitle`
    );
    assert.ok(
      typeof copy.notificationsEmptyBody === 'string' &&
        copy.notificationsEmptyBody.trim().length > 0,
      `${code} must define a non-empty notificationsEmptyBody`
    );

    if (code !== 'en') {
      assert.notEqual(
        copy.notificationsEmptyTitle,
        enCopy.notificationsEmptyTitle,
        `${code} notificationsEmptyTitle should be localized rather than falling back to English`
      );
      assert.notEqual(
        copy.notificationsEmptyBody,
        enCopy.notificationsEmptyBody,
        `${code} notificationsEmptyBody should be localized rather than falling back to English`
      );
    }
  }
});

test('NotificationsBell removes hardcoded alerts and starts fresh visitors with zero unread alerts', () => {
  const source = fs.readFileSync(
    path.join(root, 'components/NotificationsBell.tsx'),
    'utf8'
  );

  assert.doesNotMatch(source, /\bbuildHomeNotes\b/);
  assert.match(source, /export type HomeNote\b/);
  assert.match(source, /const notes:\s*HomeNote\[\]\s*=\s*\[\];/);
  assert.match(source, /const unread\s*=\s*allRead\s*\?\s*0\s*:\s*notes\.length;/);
  assert.match(source, /chrome\.notificationsEmptyTitle/);
  assert.match(source, /chrome\.notificationsEmptyBody/);
  assert.match(source, /data-testid="notifications-empty-state"/);
  assert.match(source, /const READ_KEY = 'scrolly_notif_read_v1'/);
  assert.match(source, /getUiChromeCopy\(activeUiLang\)/);
  assert.doesNotMatch(source, /\bnoteLang\b/);
});

test('NotificationsSheet localizes EmptyState, gates markAllRead, and removes reminder permission button', () => {
  const source = fs.readFileSync(
    path.join(root, 'components/NotificationsSheet.tsx'),
    'utf8'
  );

  assert.match(source, /export function NotificationBadgeIcon\b/);
  assert.match(source, /title=\{chrome\.notificationsEmptyTitle\}/);
  assert.match(source, /body=\{chrome\.notificationsEmptyBody\}/);
  assert.match(source, /notes\.length > 0 && !allRead/);
  assert.doesNotMatch(source, /notification-reminders-btn/);
  assert.doesNotMatch(source, /\benableReminders\b/);
  assert.doesNotMatch(source, /\breminderLabel\b/);
  assert.doesNotMatch(source, /Notification\.requestPermission/);
});
