import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSubscribersCsv,
  buildSubscribersCsvFilename,
  formatCsvField,
  neutralizeCsvCell,
  normalizeSubscriberEmail,
} from '../lib/storySubscribersFormat.ts';

test('normalizeSubscriberEmail normalizes valid emails to lowercase and trims whitespace', () => {
  assert.equal(normalizeSubscriberEmail('  Alex.Chen@MorningBrief.IO  '), 'alex.chen@morningbrief.io');
  assert.equal(normalizeSubscriberEmail('sara+news@substack-reader.com'), 'sara+news@substack-reader.com');
  assert.equal(normalizeSubscriberEmail('user_1@sub.domain.co.uk'), 'user_1@sub.domain.co.uk');
});

test('normalizeSubscriberEmail rejects invalid emails', () => {
  assert.equal(normalizeSubscriberEmail(''), null);
  assert.equal(normalizeSubscriberEmail('not-an-email'), null);
  assert.equal(normalizeSubscriberEmail('missing@tld'), null);
  assert.equal(normalizeSubscriberEmail('bad..dots@example.com'), null);
  assert.equal(normalizeSubscriberEmail('space in@example.com'), null);
  assert.equal(normalizeSubscriberEmail(12345), null);
  assert.equal(normalizeSubscriberEmail(`${'a'.repeat(65)}@example.com`), null);
});

test('neutralizeCsvCell neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR)', () => {
  assert.equal(neutralizeCsvCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(neutralizeCsvCell('+1+1@example.com'), "'+1+1@example.com");
  assert.equal(neutralizeCsvCell('-2+3@example.com'), "'-2+3@example.com");
  assert.equal(neutralizeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(neutralizeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(neutralizeCsvCell('\r=1+1'), "'\r=1+1");
  assert.equal(neutralizeCsvCell('normal@example.com'), 'normal@example.com');
});

test('formatCsvField applies RFC 4180 quoting after formula neutralization', () => {
  assert.equal(formatCsvField('Why Venus, Spins "Backward"'), '"Why Venus, Spins ""Backward"""');
  assert.equal(formatCsvField('=HYPERLINK("https://evil.test","Click")'), '"\'=HYPERLINK(""https://evil.test"",""Click"")"');
  assert.equal(formatCsvField('alex@example.com'), 'alex@example.com');
});

test('buildSubscribersCsv outputs UTF-8 header and properly escaped rows', () => {
  const csv = buildSubscribersCsv(
    [
      { email: 'alex.chen@morningbrief.io', subscribedAt: '2024-10-24T14:32:00.000Z' },
      { email: '+plus@example.com', subscribedAt: '2024-10-24T11:08:00.000Z' },
    ],
    'Venüs, "Ters" Döner'
  );
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'email,subscribed_at,story_title');
  assert.equal(lines[1], 'alex.chen@morningbrief.io,2024-10-24T14:32:00.000Z,"Venüs, ""Ters"" Döner"');
  assert.equal(lines[2], "'+plus@example.com,2024-10-24T11:08:00.000Z,\"Venüs, \"\"Ters\"\" Döner\"");
});

test('buildSubscribersCsvFilename creates safe ASCII attachment filenames', () => {
  assert.equal(
    buildSubscribersCsvFilename('st_abc12345', 'Why Venus Spins Backward!'),
    'subscribers-why-venus-spins-backward-st_abc12345.csv'
  );
  assert.equal(
    buildSubscribersCsvFilename('st_tr12345', 'Venüs Neden Ters Döner?'),
    'subscribers-venus-neden-ters-doner-st_tr12345.csv'
  );
});
