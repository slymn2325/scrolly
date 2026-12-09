import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSubscribersCsv, escapeCsvCell } from '../lib/csv.ts';
import { formatStudioApiError } from '../lib/storyStudioErrors.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('escapeCsvCell neutralizes leading formula injection characters', () => {
  assert.equal(escapeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(escapeCsvCell('+1234@example.com'), `"'+1234@example.com"`);
  assert.equal(escapeCsvCell('-2+3@example.com'), `"'-2+3@example.com"`);
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('\tfoo@example.com'), `"'\tfoo@example.com"`);
  assert.equal(escapeCsvCell('reader@example.com'), 'reader@example.com');
  assert.equal(escapeCsvCell('has,comma"quote'), '"has,comma""quote"');
});

test('buildSubscribersCsv outputs header and escaped rows', () => {
  const csv = buildSubscribersCsv([
    { id: '1', email: '=HYPERLINK("http://evil")@a.com', subscribedAt: '2026-12-09T10:00:00.000Z' },
    { id: '2', email: 'alice@example.com', subscribedAt: '2026-12-09T11:00:00.000Z' },
  ]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'email,subscribed_at');
  assert.ok(lines[1].startsWith(`"'=HYPERLINK(`));
  assert.equal(lines[2], 'alice@example.com,2026-12-09T11:00:00.000Z');
});

test('formatStudioApiError maps raw API error codes to plain language in EN and TR', () => {
  const codes = [
    'generation_failed',
    'invalid_url',
    'rate_limited',
    'story_limit_reached',
    'unauthorized',
    'forbidden',
    'not_found',
    'story_delete_failed',
    'subscribers_fetch_failed',
  ];

  for (const language of ['en', 'tr'] as const) {
    for (const errorCode of codes) {
      const msg = formatStudioApiError({
        action: 'generate',
        errorCode,
        status: 422,
        language,
      });
      assert.ok(msg.length > 15, `expected descriptive message for ${errorCode} (${language})`);
      assert.ok(
        !msg.includes(errorCode),
        `raw error code "${errorCode}" leaked into message: ${msg}`
      );
    }
  }
});

test('formatStudioApiError handles unknown error codes and HTTP status fallbacks without leaking codes', () => {
  const unknownEn = formatStudioApiError({
    action: 'publish',
    errorCode: 'unexpected_internal_code',
    status: 500,
    language: 'en',
  });
  assert.ok(!unknownEn.includes('unexpected_internal_code'));
  assert.ok(!unknownEn.includes('500'));

  const rateLimitTr = formatStudioApiError({
    action: 'delete',
    errorCode: null,
    status: 429,
    language: 'tr',
  });
  assert.ok(!rateLimitTr.includes('429'));
  assert.ok(rateLimitTr.length > 15);
});

test('StoryStudioClient contains zero CSP or HTTP status jargon and includes Publish tab and delete modal', () => {
  const source = fs.readFileSync(
    path.join(root, 'components/stories/StoryStudioClient.tsx'),
    'utf8'
  );
  assert.doesNotMatch(source, /frame-ancestors/i);
  assert.doesNotMatch(source, /\/embed returns 404/i);
  assert.doesNotMatch(source, /\/embed 404/i);
  assert.match(source, /studio-publish-panel/);
  assert.match(source, /studio-delete-confirm-modal/);
  assert.match(source, /studio-subscribers-modal/);
});
