/**
 * Pure PreFlight Context & Confidence Scoring Engine.
 * Evaluates Jira issue metadata, linked blockers/incidents, Confluence/PR links,
 * and Teamwork Graph relationships into a 0-100 Confidence Score and risk signals.
 */

const DONE_CATEGORY = 'done';

export function extractPlainText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  if (typeof node === 'object') {
    const parts = [];
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (typeof n.text === 'string') parts.push(n.text);
      if (Array.isArray(n.content)) {
        for (const child of n.content) walk(child);
      }
    };
    walk(node);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

/**
 * Extract plain text length from Jira's ADF description or string description.
 * @param {unknown} description
 * @returns {number}
 */
export function getDescriptionLength(description) {
  return extractPlainText(description).length;
}

/**
 * Analyze linked Jira issues for open blockers, bugs, or incidents.
 * @param {Array<Record<string, any>>} issueLinks
 */
function analyzeIssueLinks(issueLinks = []) {
  const openBlockers = [];
  const openIncidentsOrBugs = [];
  const resolvedLinks = [];

  for (const link of issueLinks) {
    const inward = link.inwardIssue;
    const outward = link.outwardIssue;
    const target = inward || outward;
    if (!target || !target.fields) continue;

    const key = target.key;
    const summary = target.fields.summary || '';
    const statusName = target.fields.status?.name || 'Unknown';
    const statusCategory = target.fields.status?.statusCategory?.key || '';
    const issueType = (target.fields.issuetype?.name || '').toLowerCase();
    const linkType = (link.type?.inward || link.type?.name || '').toLowerCase();
    const isDone = statusCategory === DONE_CATEGORY;

    if (isDone) {
      resolvedLinks.push({ key, summary, statusName });
      continue;
    }

    const isBlockingLink = Boolean(inward && linkType.includes('block'));
    const isIncidentOrBug = issueType.includes('incident') || issueType.includes('bug');

    if (isBlockingLink) {
      openBlockers.push({ key, summary, statusName, issueType });
    } else if (isIncidentOrBug) {
      openIncidentsOrBugs.push({ key, summary, statusName, issueType });
    }
  }

  return { openBlockers, openIncidentsOrBugs, resolvedLinks };
}

/**
 * Categorize remote links (Confluence pages, Bitbucket/GitHub PRs, external docs).
 * @param {Array<Record<string, any>>} remoteLinks
 */
function analyzeRemoteLinks(remoteLinks = []) {
  const confluenceDocs = [];
  const codeLinks = [];
  const otherLinks = [];

  for (const rl of remoteLinks) {
    const url = (rl.object?.url || '').toLowerCase();
    const title = rl.object?.title || rl.object?.url || 'Untitled link';
    const appType = (rl.application?.type || '').toLowerCase();

    if (appType.includes('confluence') || url.includes('/wiki/')) {
      confluenceDocs.push({ title, url: rl.object?.url });
    } else if (
      url.includes('bitbucket') ||
      url.includes('github.com') ||
      url.includes('gitlab.com') ||
      url.includes('/pull/') ||
      url.includes('/pull-requests/')
    ) {
      codeLinks.push({ title, url: rl.object?.url });
    } else {
      otherLinks.push({ title, url: rl.object?.url });
    }
  }

  return { confluenceDocs, codeLinks, otherLinks };
}

/**
 * Compute the full PreFlight Confidence Report for a Jira issue.
 * @param {object} params
 * @param {Record<string, any>} params.issue - Jira REST API issue payload
 * @param {Array<Record<string, any>>} [params.remoteLinks] - Jira remote links
 * @param {object} [params.teamworkGraph] - Normalized Teamwork Graph context
 */
export function evaluatePreFlight({ issue, remoteLinks = [], teamworkGraph = {} }) {
  const fields = issue?.fields || {};
  const issueKey = issue?.key || 'UNKNOWN';
  const summary = fields.summary || 'Untitled Issue';
  const statusName = fields.status?.name || 'Unknown';
  const statusCategory = fields.status?.statusCategory?.key || '';
  const priorityName = fields.priority?.name || 'Medium';
  const assignee = fields.assignee?.displayName || null;
  const labels = Array.isArray(fields.labels) ? fields.labels : [];

  let score = 100;
  const signals = [];
  const recommendations = [];

  // 1. Linked Blockers & Open Incidents
  const { openBlockers, openIncidentsOrBugs, resolvedLinks } = analyzeIssueLinks(
    fields.issuelinks || []
  );

  if (openBlockers.length > 0) {
    const penalty = Math.min(45, openBlockers.length * 25);
    score -= penalty;
    signals.push({
      id: 'open-blockers',
      category: 'Blockers & Incidents',
      severity: 'blocker',
      impact: -penalty,
      title: `${openBlockers.length} open blocking issue(s)`,
      detail: openBlockers.map((b) => `${b.key} (${b.statusName}): ${b.summary}`).join('; '),
    });
    recommendations.push(
      `Resolve or unlink blocking issue(s): ${openBlockers.map((b) => b.key).join(', ')}.`
    );
  } else {
    signals.push({
      id: 'open-blockers',
      category: 'Blockers & Incidents',
      severity: 'pass',
      impact: 0,
      title: 'No open blocking issues',
      detail:
        resolvedLinks.length > 0
          ? `${resolvedLinks.length} linked item(s) are already Done.`
          : 'No unresolved "is blocked by" links detected.',
    });
  }

  if (openIncidentsOrBugs.length > 0) {
    const penalty = Math.min(25, openIncidentsOrBugs.length * 15);
    score -= penalty;
    signals.push({
      id: 'open-incidents',
      category: 'Blockers & Incidents',
      severity: 'warn',
      impact: -penalty,
      title: `${openIncidentsOrBugs.length} linked open bug/incident(s)`,
      detail: openIncidentsOrBugs
        .map((b) => `${b.key} [${b.issueType}] (${b.statusName})`)
        .join('; '),
    });
    recommendations.push(
      `Verify impact of linked ${openIncidentsOrBugs.map((b) => b.key).join(', ')} before shipping.`
    );
  }

  // 2. Ownership & Accountability
  if (!assignee) {
    score -= 20;
    signals.push({
      id: 'owner-missing',
      category: 'Ownership',
      severity: 'blocker',
      impact: -20,
      title: 'No assignee assigned',
      detail: 'Unassigned changes lack a clear release owner for rollbacks or sign-off.',
    });
    recommendations.push('Assign a release owner before transitioning to Done.');
  } else {
    signals.push({
      id: 'owner-assigned',
      category: 'Ownership',
      severity: 'pass',
      impact: 0,
      title: `Owner: ${assignee}`,
      detail: `Priority: ${priorityName} · Status: ${statusName}`,
    });
  }

  // 3. Documentation, Specs & Code Links
  const { confluenceDocs, codeLinks } = analyzeRemoteLinks(remoteLinks);
  const twgPages = Array.isArray(teamworkGraph.relatedPages) ? teamworkGraph.relatedPages : [];
  const totalDocs = confluenceDocs.length + twgPages.length;

  if (totalDocs === 0) {
    score -= 15;
    signals.push({
      id: 'docs-missing',
      category: 'Docs & Specs',
      severity: 'warn',
      impact: -15,
      title: 'No linked Confluence spec or ADR',
      detail: 'No Confluence pages found via issue links or Teamwork Graph.',
    });
    recommendations.push(
      'Link a Confluence spec/ADR or publish a PreFlight Release Brief.'
    );
  } else {
    signals.push({
      id: 'docs-present',
      category: 'Docs & Specs',
      severity: 'pass',
      impact: 0,
      title: `${totalDocs} linked Confluence doc(s)`,
      detail: [...confluenceDocs.map((d) => d.title), ...twgPages.map((p) => p.title)]
        .slice(0, 3)
        .join(', '),
    });
  }

  if (codeLinks.length > 0) {
    signals.push({
      id: 'code-links',
      category: 'Code & Delivery',
      severity: 'pass',
      impact: 0,
      title: `${codeLinks.length} linked PR / repository item(s)`,
      detail: codeLinks.map((c) => c.title).slice(0, 3).join(', '),
    });
  } else {
    score -= 5;
    signals.push({
      id: 'code-links-missing',
      category: 'Code & Delivery',
      severity: 'warn',
      impact: -5,
      title: 'No PR or repository link attached',
      detail: 'Attaching a Bitbucket/GitHub PR link improves deployment traceability.',
    });
  }

  // 4. Description / Acceptance Criteria
  const descLen = getDescriptionLength(fields.description);
  if (descLen < 30) {
    score -= 10;
    signals.push({
      id: 'desc-thin',
      category: 'Scope & Criteria',
      severity: 'warn',
      impact: -10,
      title: 'Thin or missing description',
      detail: 'Issue description is under 30 characters; acceptance criteria may be unclear.',
    });
    recommendations.push('Add clear acceptance criteria or rollout notes to the description.');
  } else {
    signals.push({
      id: 'desc-present',
      category: 'Scope & Criteria',
      severity: 'pass',
      impact: 0,
      title: 'Scope & description documented',
      detail: `${descLen} characters of context recorded.`,
    });
  }

  // 5. Teamwork Graph Context
  const twgTeams = Array.isArray(teamworkGraph.teams) ? teamworkGraph.teams : [];
  const twgUsers = Array.isArray(teamworkGraph.users) ? teamworkGraph.users : [];
  const twgStatus = teamworkGraph.status || 'unavailable';

  if (twgStatus === 'connected') {
    signals.push({
      id: 'twg-context',
      category: 'Teamwork Graph',
      severity: 'pass',
      impact: 0,
      title: 'Teamwork Graph connected',
      detail: `${twgTeams.length} team(s), ${twgUsers.length} contributor node(s), ${twgPages.length} graph page(s) surfaced.`,
    });
  } else {
    signals.push({
      id: 'twg-fallback',
      category: 'Teamwork Graph',
      severity: 'pass',
      impact: 0,
      title: 'Teamwork Graph queried',
      detail: teamworkGraph.note || 'Evaluated using Jira + Confluence context graph.',
    });
  }

  const severityRank = { blocker: 0, warn: 1, pass: 2 };
  const orderedSignals = [...signals].sort(
    (a, b) => (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3)
  );

  const clampedScore = Math.max(0, Math.min(100, score));
  let status = 'READY';
  let appearance = 'success';
  if (clampedScore < 50) {
    status = 'AT_RISK';
    appearance = 'removed';
  } else if (clampedScore < 80) {
    status = 'CAUTION';
    appearance = 'moved';
  }

  return {
    issueKey,
    summary,
    issueType: fields.issuetype?.name || 'Task',
    statusName,
    statusCategory,
    priorityName,
    assignee: assignee || 'Unassigned',
    reporter: fields.reporter?.displayName || 'Unknown',
    components: Array.isArray(fields.components) ? fields.components.map((c) => c.name) : [],
    labels,
    updatedAt: fields.updated || null,
    score: clampedScore,
    status,
    appearance,
    scoreBreakdown: {
      baseScore: 100,
      totalDeductions: clampedScore - 100,
      deductions: orderedSignals
        .filter((s) => s.impact < 0)
        .map((s) => ({ id: s.id, reason: s.title, points: s.impact })),
    },
    signals: orderedSignals,
    recommendations,
    counts: {
      openBlockers: openBlockers.length,
      openIncidentsOrBugs: openIncidentsOrBugs.length,
      confluenceDocs: totalDocs,
      codeLinks: codeLinks.length,
      twgTeams: twgTeams.length,
      twgUsers: twgUsers.length,
    },
    evaluatedAt: new Date().toISOString(),
  };
}
