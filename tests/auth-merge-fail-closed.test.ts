import assert from 'node:assert/strict';
import test from 'node:test';
import { formatAuthLinkToast, mapOtpError } from '../lib/authErrors.ts';

const MERGE_ERROR_CODES = [
  'merge_failed',
  'unauthenticated',
  'user_not_found',
  'rate_limited',
  'network_error',
] as const;

for (const code of MERGE_ERROR_CODES) {
  test(`mapOtpError maps "${code}" to user-friendly English and Turkish copy`, () => {
    const en = mapOtpError(code, 'en');
    const tr = mapOtpError(code, 'tr');

    assert.ok(en.length > 10, `expected non-empty English message for ${code}`);
    assert.ok(tr.length > 10, `expected non-empty Turkish message for ${code}`);
    assert.notEqual(en, code, `must not expose raw error code "${code}" in English`);
    assert.notEqual(tr, code, `must not expose raw error code "${code}" in Turkish`);
    assert.notEqual(en, tr, `English and Turkish copy should differ for ${code}`);
  });
}

test('mapOtpError never exposes raw internal error codes or stack traces', () => {
  const internalCodes = [
    'payload_too_large',
    'invalid_json',
    'ECONNREFUSED',
    'PrismaClientKnownRequestError: P2002',
    undefined,
  ];

  for (const raw of internalCodes) {
    const en = mapOtpError(raw, 'en');
    const tr = mapOtpError(raw, 'tr');

    if (raw) {
      assert.equal(en.includes(raw), false, `EN message leaked raw code: ${raw}`);
      assert.equal(tr.includes(raw), false, `TR message leaked raw code: ${raw}`);
    }
    assert.ok(en.length > 10);
    assert.ok(tr.length > 10);
  }
});

test('formatAuthLinkToast differentiates merge vs keep_existing in EN and TR', () => {
  const mergeEn = formatAuthLinkToast('merge', 1560, 'en');
  const keepEn = formatAuthLinkToast('keep_existing', 1240, 'en');
  const mergeTr = formatAuthLinkToast('merge', 1560, 'tr');
  const keepTr = formatAuthLinkToast('keep_existing', 1240, 'tr');

  assert.match(mergeEn, /synced/i);
  assert.doesNotMatch(keepEn, /synced/i);
  assert.match(keepEn, /loaded/i);

  assert.match(mergeTr, /senkronize edildi/i);
  assert.doesNotMatch(keepTr, /senkronize edildi/i);
  assert.match(keepTr, /yüklendi/i);
});
