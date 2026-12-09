import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ButtonProps } from '../components/cikartma/Button.tsx';
import type { IconButtonProps } from '../components/cikartma/IconButton.tsx';
import type { EnabledLanguageCode } from '../lib/languages.ts';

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

register(`data:text/javascript;base64,${Buffer.from(loaderSource, 'utf8').toString('base64')}`);

const uiChromeCopy = await import('../lib/uiChromeCopy.ts');
const {
  formatNotificationsAriaLabel,
  formatVocabPlaybackSrContext,
  getUiChromeCopy,
} = uiChromeCopy;

const ENABLED_LOCALES: readonly EnabledLanguageCode[] = [
  'tr',
  'en',
  'es',
  'de',
  'fr',
  'it',
  'pt',
  'ja',
  'ko',
  'ar',
  'ru',
  'zh',
];

// Compile-time type checks verified by `npx tsc --noEmit`.
type HasAriaLabel<T> = 'aria-label' extends keyof T ? true : false;
const assertButtonOmitsAriaLabel: HasAriaLabel<ButtonProps> = false;
const assertIconButtonOmitsAriaLabel: HasAriaLabel<IconButtonProps> = false;

const validButtonProps: ButtonProps = {
  children: '0.7x',
  srContext: 'Listen slowly: ubiquitous',
  tone: 'unstyled',
  animated: false,
};

const invalidButtonWithAriaLabel: ButtonProps = {
  children: 'Save',
  // @ts-expect-error Button intentionally omits aria-label to enforce WCAG 2.5.3 Label in Name
  'aria-label': 'Mismatched override',
};

const validIconButtonProps: IconButtonProps = {
  label: 'Notifications, 7',
  badge: 7,
  animated: false,
  children: null,
};

// @ts-expect-error IconButton requires an explicit label prop
const invalidIconButtonWithoutLabel: IconButtonProps = {
  children: null,
};

test('compile-time prop contracts reject aria-label overrides on Button', () => {
  assert.equal(assertButtonOmitsAriaLabel, false);
  assert.equal(assertIconButtonOmitsAriaLabel, false);
  assert.equal(validButtonProps.srContext, 'Listen slowly: ubiquitous');
  assert.equal(validIconButtonProps.label, 'Notifications, 7');
  assert.ok(invalidButtonWithAriaLabel);
  assert.ok(invalidIconButtonWithoutLabel);
});

test('formatNotificationsAriaLabel formats zero and positive unread counts across all 12 locales', () => {
  for (const locale of ENABLED_LOCALES) {
    const chrome = getUiChromeCopy(locale);
    assert.ok(chrome.notifications.length > 0, `${locale} missing notifications copy`);
    assert.equal(formatNotificationsAriaLabel(locale, 0), chrome.notifications);
    assert.equal(formatNotificationsAriaLabel(locale, -1), chrome.notifications);
    assert.equal(formatNotificationsAriaLabel(locale, 7), `${chrome.notifications}, 7`);
  }

  assert.equal(formatNotificationsAriaLabel(undefined, 3), 'Notifications, 3');
  assert.equal(formatNotificationsAriaLabel('unknown', 0), 'Notifications');
});

test('formatVocabPlaybackSrContext covers 1x and 0.7x across all 12 locales', () => {
  for (const locale of ENABLED_LOCALES) {
    const chrome = getUiChromeCopy(locale);
    assert.ok(
      chrome.vocabListenNormalContext.length > 0,
      `${locale} missing vocabListenNormalContext`,
    );
    assert.ok(
      chrome.vocabListenSlowContext.length > 0,
      `${locale} missing vocabListenSlowContext`,
    );
    assert.notEqual(
      chrome.vocabListenNormalContext,
      chrome.vocabListenSlowContext,
      `${locale} 1x and 0.7x context should differ`,
    );

    const normal = formatVocabPlaybackSrContext(locale, '1x', 'ubiquitous');
    const slow = formatVocabPlaybackSrContext(locale, '0.7x', 'ubiquitous');
    assert.equal(normal, `${chrome.vocabListenNormalContext}: ubiquitous`);
    assert.equal(slow, `${chrome.vocabListenSlowContext}: ubiquitous`);

    assert.equal(
      formatVocabPlaybackSrContext(locale, '0.7x', '   '),
      chrome.vocabListenSlowContext,
    );
  }

  assert.equal(
    formatVocabPlaybackSrContext(null, '1x', 'entropy'),
    'Listen at normal speed: entropy',
  );
  assert.equal(
    formatVocabPlaybackSrContext('invalid', '0.7x', 'entropy'),
    'Listen slowly: entropy',
  );
});
