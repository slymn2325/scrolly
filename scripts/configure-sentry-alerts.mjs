#!/usr/bin/env node
/**
 * Idempotent Sentry alert rule provisioning script for Scrolly.
 *
 * Configures:
 *  1. New production issue alert (notifies within 5 minutes)
 *  2. 5xx / 503 API error spike alert (>= 5 events in 5 minutes)
 *  3. /api/db-status health degradation alert (immediate notification)
 *
 * Required env vars:
 *  - SENTRY_AUTH_TOKEN (with `project:write` and `alerts:write` scopes)
 *  - SENTRY_ORG
 *  - SENTRY_PROJECT
 * Optional:
 *  - SENTRY_BASE_URL (default: https://sentry.io)
 *  - SENTRY_ALERT_FREQUENCY_MIN (default: 5)
 *  - DRY_RUN=1 (print payloads without calling Sentry API)
 */

const baseUrl = (process.env.SENTRY_BASE_URL || 'https://sentry.io').replace(/\/$/, '');
const org = (process.env.SENTRY_ORG || '').trim();
const project = (process.env.SENTRY_PROJECT || '').trim();
const token = (process.env.SENTRY_AUTH_TOKEN || '').trim();
const frequency = Math.max(
  5,
  Number.parseInt(process.env.SENTRY_ALERT_FREQUENCY_MIN || '5', 10) || 5
);
const dryRun = process.env.DRY_RUN === '1' || process.argv.includes('--dry-run');

export const SENTRY_ALERT_RULES = [
  {
    name: '[Scrolly] New Production Issue',
    environment: 'production',
    actionMatch: 'all',
    filterMatch: 'all',
    frequency,
    conditions: [{ id: 'sentry.rules.conditions.first_seen_event.FirstSeenEventCondition' }],
    filters: [],
    actions: [
      {
        id: 'sentry.mail.actions.NotifyEmailAction',
        targetType: 'IssueOwners',
        fallthroughType: 'ActiveMembers',
      },
    ],
  },
  {
    name: '[Scrolly] API 5xx / 503 Outage Spike',
    environment: 'production',
    actionMatch: 'any',
    filterMatch: 'all',
    frequency,
    conditions: [
      {
        id: 'sentry.rules.conditions.event_frequency.EventFrequencyCondition',
        value: 5,
        interval: '5m',
      },
    ],
    filters: [
      {
        id: 'sentry.rules.filters.tagged_event.TaggedEventFilter',
        key: 'component',
        match: 'eq',
        value: 'api',
      },
    ],
    actions: [
      {
        id: 'sentry.mail.actions.NotifyEmailAction',
        targetType: 'IssueOwners',
        fallthroughType: 'ActiveMembers',
      },
    ],
  },
  {
    name: '[Scrolly] /api/db-status Health Degradation',
    environment: 'production',
    actionMatch: 'all',
    filterMatch: 'all',
    frequency,
    conditions: [
      {
        id: 'sentry.rules.conditions.every_event.EveryEventCondition',
      },
    ],
    filters: [
      {
        id: 'sentry.rules.filters.tagged_event.TaggedEventFilter',
        key: 'route',
        match: 'eq',
        value: '/api/db-status',
      },
    ],
    actions: [
      {
        id: 'sentry.mail.actions.NotifyEmailAction',
        targetType: 'IssueOwners',
        fallthroughType: 'ActiveMembers',
      },
    ],
  },
];

async function sentryRequest(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    throw new Error(
      `Sentry API ${options.method || 'GET'} ${path} failed (${res.status}): ${text}`
    );
  }
  return json;
}

async function main() {
  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          org: org || '<SENTRY_ORG>',
          project: project || '<SENTRY_PROJECT>',
          rules: SENTRY_ALERT_RULES,
        },
        null,
        2
      )
    );
    return;
  }

  if (!org || !project || !token) {
    console.error('Missing required env vars: SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT');
    process.exit(1);
  }

  const rulesEndpoint = `/api/0/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/rules/`;
  const existing = await sentryRequest(rulesEndpoint);
  const existingByName = new Map(
    (Array.isArray(existing) ? existing : []).map((rule) => [rule.name, rule])
  );

  for (const rule of SENTRY_ALERT_RULES) {
    const prev = existingByName.get(rule.name);
    if (prev?.id) {
      await sentryRequest(`${rulesEndpoint}${encodeURIComponent(prev.id)}/`, {
        method: 'PUT',
        body: JSON.stringify(rule),
      });
      console.log(`Updated Sentry alert rule: ${rule.name} (id=${prev.id})`);
    } else {
      const created = await sentryRequest(rulesEndpoint, {
        method: 'POST',
        body: JSON.stringify(rule),
      });
      console.log(`Created Sentry alert rule: ${rule.name} (id=${created?.id ?? 'unknown'})`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
