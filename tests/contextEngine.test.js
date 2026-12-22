import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePreFlight, getDescriptionLength } from '../src/services/contextEngine.js';

test('getDescriptionLength handles ADF and plain strings', () => {
  assert.equal(getDescriptionLength(null), 0);
  assert.equal(getDescriptionLength('Short note'), 10);
  assert.equal(
    getDescriptionLength({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Acceptance criteria: pass all tests.' }] }],
    }),
    36
  );
});

test('evaluatePreFlight returns READY when all context signals pass', () => {
  const report = evaluatePreFlight({
    issue: {
      key: 'PRE-101',
      fields: {
        summary: 'Ship OAuth2 token refresh',
        status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
        priority: { name: 'High' },
        assignee: { displayName: 'Alex Rivera' },
        description: 'Rollout plan: canary 10% then 100%. Rollback via feature flag.',
        issuelinks: [],
        labels: ['release-q4'],
      },
    },
    remoteLinks: [
      {
        application: { type: 'com.atlassian.confluence' },
        object: { title: 'ADR-019 Token Refresh', url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/123' },
      },
      {
        object: { title: 'PR #42: OAuth refresh', url: 'https://bitbucket.org/org/repo/pull-requests/42' },
      },
    ],
    teamworkGraph: {
      status: 'connected',
      teams: [{ name: 'Platform Auth' }],
      users: [{ name: 'Alex Rivera' }],
      relatedPages: [],
    },
  });

  assert.equal(report.score, 100);
  assert.equal(report.status, 'READY');
  assert.equal(report.recommendations.length, 0);
});

test('evaluatePreFlight flags AT_RISK when blockers and missing owner exist', () => {
  const report = evaluatePreFlight({
    issue: {
      key: 'PRE-202',
      fields: {
        summary: 'Database schema migration',
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        priority: { name: 'Highest' },
        assignee: null,
        description: 'Migrate table',
        issuelinks: [
          {
            type: { name: 'Blocks', inward: 'is blocked by' },
            inwardIssue: {
              key: 'INC-99',
              fields: {
                summary: 'Production lock contention',
                status: { name: 'Investigating', statusCategory: { key: 'indeterminate' } },
                issuetype: { name: 'Incident' },
              },
            },
          },
        ],
      },
    },
    remoteLinks: [],
    teamworkGraph: { status: 'fallback', teams: [], users: [], relatedPages: [] },
  });

  assert.ok(report.score < 50, `Expected score < 50, got ${report.score}`);
  assert.equal(report.status, 'AT_RISK');
  assert.equal(report.counts.openBlockers, 1);
  assert.ok(report.recommendations.length >= 2);
});
