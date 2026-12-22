import crypto from 'node:crypto';
import api, { route } from '@forge/api';
import {
  fetchJiraIssue,
  fetchProjectIssues,
  fetchRemoteLinks,
  fetchTeamworkGraphContext,
  createConfluenceReleaseBrief,
  postJiraComment,
} from '../services/atlassianClient.js';
import {
  evaluatePreFlight,
  extractPlainText,
  getDescriptionLength,
} from '../services/contextEngine.js';

/**
 * Find sibling active bugs/incidents or shared-label issues in the same project,
 * plus suggest a reviewer/owner from recently active assignees.
 */
function analyzeProjectSiblings(issue, siblings = []) {
  const myLabels = new Set(issue?.fields?.labels || []);
  const collisions = [];
  const ownerCounts = new Map();

  for (const sib of siblings) {
    if (sib.key === issue.key) continue;
    const sf = sib.fields || {};
    const assigneeName = sf.assignee?.displayName;
    if (assigneeName) {
      ownerCounts.set(assigneeName, (ownerCounts.get(assigneeName) || 0) + 1);
    }
    const sibLabels = sf.labels || [];
    const sharedLabels = sibLabels.filter((l) => myLabels.has(l));
    const isBugOrInc = /bug|incident/i.test(sf.issuetype?.name || '');

    if (sharedLabels.length > 0 || isBugOrInc) {
      collisions.push({
        key: sib.key,
        summary: sf.summary,
        type: sf.issuetype?.name || 'Task',
        status: sf.status?.name || 'Unknown',
        sharedLabels,
      });
    }
  }

  const suggestedReviewers = Array.from(ownerCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, activeCount]) => ({ name, activeProjectItems: activeCount }));

  return { collisions: collisions.slice(0, 5), suggestedReviewers };
}

/**
 * 1. Software Teams MCP Tool: get-fix-context
 * Compiles issue details, plain-text comments, dependency graph, project collisions,
 * suggested reviewers, Confluence/PR links, and TWG context in parallel.
 */
export async function getFixContextAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return { error: 'Missing required input: issueKey' };

  const projectKey = issueKey.split('-')[0];
  const compact = Boolean(payload?.compact);

  const [issue, remoteLinks, teamworkGraph, commentsRes, siblings] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
    api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=5`, {
      headers: { Accept: 'application/json' },
    }),
    projectKey ? fetchProjectIssues(projectKey, 20).catch(() => []) : Promise.resolve([]),
  ]);

  const { collisions, suggestedReviewers } = analyzeProjectSiblings(issue, siblings);

  let recentComments = [];
  if (commentsRes.ok) {
    const cData = await commentsRes.json();
    recentComments = (cData.comments || []).map((c) => ({
      author: c.author?.displayName || 'Unknown',
      created: c.created,
      text: extractPlainText(c.body).slice(0, 300),
    }));
  }

  const report = evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
  const fields = issue.fields || {};
  const descriptionText = extractPlainText(fields.description);

  if (compact) {
    return {
      tool: 'get-fix-context',
      compact: true,
      issueKey,
      summary: fields.summary,
      status: fields.status?.name || 'Unknown',
      assignee: fields.assignee?.displayName || 'Unassigned',
      confidenceScore: report.score,
      confidenceStatus: report.status,
      blockersAndRisks: report.signals
        .filter((s) => s.severity !== 'pass')
        .map((s) => `${s.severity.toUpperCase()}: ${s.title}`),
      collisionsCount: collisions.length,
      agentGuidance: report.recommendations,
      nextRecommendedMcpTool: 'verify-patch-readiness',
    };
  }

  const confluenceDocs = remoteLinks
    .filter((r) => (r.object?.url || '').toLowerCase().includes('/wiki/'))
    .map((r) => ({ title: r.object?.title || r.object?.url, url: r.object?.url }));
  const codeLinks = remoteLinks
    .filter((r) => /bitbucket|github|gitlab|pull/i.test(r.object?.url || ''))
    .map((r) => ({ title: r.object?.title || r.object?.url, url: r.object?.url }));

  return {
    tool: 'get-fix-context',
    issueMetadata: {
      issueKey,
      summary: fields.summary,
      issueType: fields.issuetype?.name || 'Task',
      status: fields.status?.name || 'Unknown',
      priority: fields.priority?.name || 'Medium',
      assignee: fields.assignee?.displayName || 'Unassigned',
      reporter: fields.reporter?.displayName || 'Unknown',
      components: report.components,
      labels: fields.labels || [],
      updatedAt: fields.updated || null,
    },
    acceptanceCriteriaAndScope: {
      descriptionText: descriptionText || 'No description provided.',
      characterCount: descriptionText.length,
      hasAcceptanceKeywords: /accept|criteria|expected|should|verify|test/i.test(descriptionText),
    },
    confidence: {
      score: report.score,
      status: report.status,
      scoreBreakdown: report.scoreBreakdown,
    },
    blockersAndRisks: report.signals.filter((s) => s.severity !== 'pass'),
    crossTeamCollisions: collisions,
    suggestedReviewers,
    links: {
      confluenceDocs,
      codeAndPRs: codeLinks,
    },
    recentComments,
    teamworkGraph: {
      status: teamworkGraph.status,
      note: teamworkGraph.note,
    },
    agentGuidance:
      report.recommendations.length > 0
        ? report.recommendations
        : ['No active blockers. Proceed with implementation and run verify-patch-readiness.'],
    nextRecommendedMcpTool: 'verify-patch-readiness',
  };
}

/**
 * 2. Software Teams MCP Tool: verify-patch-readiness
 * Validates a proposed patch/diff summary against blockers, test evidence, and safety checks,
 * computes a patch readiness score, and posts a structured verification comment to Jira.
 */
export async function verifyPatchReadinessAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const patchSummary = payload?.patchSummary || '';
  if (!issueKey) return { error: 'Missing required input: issueKey' };
  if (!patchSummary.trim()) return { error: 'Missing required input: patchSummary' };

  const [issue, remoteLinks, teamworkGraph] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
  ]);

  const report = evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
  const hasBlockers = report.counts.openBlockers > 0;
  const hasTests = /test|spec|assert|unit|e2e|coverage|verified/i.test(patchSummary);
  const hasSafetyOrRollback = /idempoten|retry|rollback|guard|fallback|timeout|flag/i.test(patchSummary);
  const hasOwner = report.assignee !== 'Unassigned';

  const verificationChecklist = [
    { check: 'Zero Open Blocking Issues', passed: !hasBlockers },
    { check: 'Automated Test Evidence Referenced', passed: hasTests },
    { check: 'Resilience / Rollback Pattern Mentioned', passed: hasSafetyOrRollback },
    { check: 'Release Owner Assigned', passed: hasOwner },
  ];

  const passedCount = verificationChecklist.filter((c) => c.passed).length;
  const patchReadinessScore = Math.round((passedCount / verificationChecklist.length) * 100);
  const verdict = hasBlockers
    ? 'BLOCKED_BY_DEPENDENCIES'
    : hasTests && passedCount >= 3
    ? 'VERIFIED_READY'
    : 'NEEDS_REVIEW';

  const commentText = [
    `[ContextGate MCP — Patch Verification: ${verdict} (${patchReadinessScore}%)]`,
    `Patch Summary: ${patchSummary}`,
    `Issue Confidence: ${report.score}/100 (${report.status})`,
    `Checklist: ${verificationChecklist.map((c) => `${c.passed ? 'PASS' : 'FAIL'} ${c.check}`).join(' | ')}`,
  ].join('\n');

  await postJiraComment(issueKey, commentText);

  return {
    tool: 'verify-patch-readiness',
    issueKey,
    verdict,
    patchReadinessScore,
    issueConfidenceScore: report.score,
    verificationChecklist,
    missingChecks: verificationChecklist.filter((c) => !c.passed).map((c) => c.check),
    postedToJira: true,
    nextRecommendedMcpTool: verdict === 'VERIFIED_READY' ? 'seal-audit-evidence' : 'get-fix-context',
  };
}

/**
 * 3. Business Teams MCP Tool: validate-customer-commitment
 * Evaluates whether a feature or issue is safe to promise to a customer by a target date,
 * and generates a customer-safe status summary for Sales / Customer Success AI assistants.
 */
export async function validateCustomerCommitmentAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const targetDate = payload?.targetDate || 'Unspecified';
  if (!issueKey) return { error: 'Missing required input: issueKey' };

  const [issue, remoteLinks, teamworkGraph] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
  ]);

  const report = evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
  const isDone = report.statusCategory === 'done';

  let daysUntilTargetDate = null;
  if (targetDate && targetDate !== 'Unspecified') {
    const targetMs = Date.parse(targetDate);
    if (!Number.isNaN(targetMs)) {
      daysUntilTargetDate = Math.ceil((targetMs - Date.now()) / (1000 * 60 * 60 * 24));
    }
  }

  let commitmentVerdict = 'DO_NOT_COMMIT';
  if (isDone || (report.score >= 80 && report.counts.openBlockers === 0)) {
    commitmentVerdict = 'SAFE_TO_COMMIT';
  } else if (report.score >= 50 && report.counts.openBlockers === 0) {
    commitmentVerdict = 'CONDITIONAL_COMMIT';
  }

  const customerSafeStatusSummary =
    commitmentVerdict === 'SAFE_TO_COMMIT'
      ? `${report.summary} (${issueKey}) is on track with ${report.score}/100 delivery confidence and no open blockers.`
      : commitmentVerdict === 'CONDITIONAL_COMMIT'
      ? `${report.summary} (${issueKey}) is currently "${report.statusName}" (${report.score}/100 confidence). Confirm owner sign-off before locking ${targetDate}.`
      : `${report.summary} (${issueKey}) has active delivery blockers and should not be committed for ${targetDate} without engineering escalation.`;

  return {
    tool: 'validate-customer-commitment',
    issueKey,
    summary: report.summary,
    targetDate,
    daysUntilTargetDate,
    currentStatus: report.statusName,
    escalationOwner: report.assignee,
    commitmentVerdict,
    deliveryHealth: {
      confidenceScore: report.score,
      status: report.status,
      openBlockers: report.counts.openBlockers,
      openIncidentsOrBugs: report.counts.openIncidentsOrBugs,
    },
    customerSafeStatusSummary,
    internalRisksToDisclose: report.recommendations,
  };
}

/**
 * 4. Specialized Industries MCP Tool: check-regulatory-gate
 * Enforces 6 regulated change-control gates and returns remediation steps.
 */
export async function checkRegulatoryGateAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return { error: 'Missing required input: issueKey' };

  const [issue, remoteLinks, teamworkGraph] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
  ]);

  const report = evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
  const descLen = getDescriptionLength(issue.fields?.description);
  const hasAuditSeal = (report.labels || []).includes('audit-sealed');

  const controls = [
    {
      control: 'Assigned Change Owner',
      passed: report.assignee !== 'Unassigned',
      remediation: 'Assign an accountable engineer or release owner.',
    },
    {
      control: 'Zero Open Blockers',
      passed: report.counts.openBlockers === 0,
      remediation: 'Resolve or unlink all blocking Jira issues.',
    },
    {
      control: 'Zero Open Linked Incidents/Bugs',
      passed: report.counts.openIncidentsOrBugs === 0,
      remediation: 'Close or mitigate linked open bugs/incidents.',
    },
    {
      control: 'Linked Confluence Spec / ADR',
      passed: report.counts.confluenceDocs > 0,
      remediation: 'Link a Confluence design doc, DPIA, or ADR.',
    },
    {
      control: 'Documented Change Scope (>=30 chars)',
      passed: descLen >= 30,
      remediation: 'Document change scope and rollback plan in the description.',
    },
    {
      control: 'Audit Evidence Sealed',
      passed: hasAuditSeal,
      remediation: 'Run seal-audit-evidence to generate an immutable Confluence audit record.',
    },
  ];

  const passedCount = controls.filter((c) => c.passed).length;
  const complianceScore = Math.round((passedCount / controls.length) * 100);
  const failedControls = controls.filter((c) => !c.passed);
  const gateStatus =
    failedControls.length === 0
      ? 'COMPLIANT'
      : report.counts.openBlockers > 0
      ? 'BLOCKED'
      : 'CONDITIONAL';

  return {
    tool: 'check-regulatory-gate',
    issueKey,
    gateStatus,
    complianceScore,
    passedControls: passedCount,
    totalControls: controls.length,
    controls,
    remediationPlan: failedControls.map((c) => `${c.control}: ${c.remediation}`),
    confidenceScore: report.score,
    nextRecommendedMcpTool: hasAuditSeal ? 'get-preflight-report' : 'seal-audit-evidence',
  };
}

/**
 * 5. Specialized Industries MCP Tool: seal-audit-evidence
 * Generates a timestamped Confluence Audit Evidence page, computes a SHA-256 evidence checksum,
 * tags the Jira issue `audit-sealed`, and posts an audit comment.
 */
export async function sealAuditEvidenceAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return { error: 'Missing required input: issueKey' };

  const [issue, remoteLinks, teamworkGraph] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
  ]);

  const report = evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
  const page = await createConfluenceReleaseBrief(report, payload?.spaceKey);
  const sealedAt = new Date().toISOString();
  const evidenceChecksum = crypto
    .createHash('sha256')
    .update(JSON.stringify({ issueKey, score: report.score, signals: report.signals, pageId: page.pageId, sealedAt }))
    .digest('hex')
    .slice(0, 16);

  await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      update: { labels: [{ add: 'audit-sealed' }] },
    }),
  });

  await postJiraComment(
    issueKey,
    `[ContextGate MCP — Audit Evidence Sealed]\nChecksum: ${evidenceChecksum}\nConfluence Record: ${page.title}${page.webUrl ? ` (${page.webUrl})` : ''}`
  );

  return {
    tool: 'seal-audit-evidence',
    issueKey,
    sealed: true,
    sealedAt,
    evidenceChecksum,
    label: 'audit-sealed',
    confluencePage: page,
    snapshot: {
      confidenceScore: report.score,
      status: report.status,
      owner: report.assignee,
      openBlockers: report.counts.openBlockers,
    },
  };
}

/**
 * 6. Batch Triage MCP Tool: triage-project-readiness
 * Scans active issues in a Jira project in a single call and returns them ranked
 * highest-risk first (AT_RISK -> CAUTION -> READY).
 */
export async function triageProjectReadinessAction(payload) {
  const projectKey = payload?.projectKey || payload?.context?.jira?.projectKey;
  if (!projectKey) return { error: 'Missing required input: projectKey' };

  const limit = Math.min(25, Math.max(1, Number(payload?.limit) || 15));
  const compact = Boolean(payload?.compact);

  const [issues, teamworkGraph] = await Promise.all([
    fetchProjectIssues(projectKey, limit),
    fetchTeamworkGraphContext(),
  ]);

  const reports = issues
    .map((issue) => evaluatePreFlight({ issue, remoteLinks: [], teamworkGraph }))
    .sort((a, b) => a.score - b.score);

  const averageScore =
    reports.length > 0
      ? Math.round(reports.reduce((sum, r) => sum + r.score, 0) / reports.length)
      : 100;

  const summary = {
    totalScanned: reports.length,
    averageScore,
    atRisk: reports.filter((r) => r.status === 'AT_RISK').length,
    caution: reports.filter((r) => r.status === 'CAUTION').length,
    ready: reports.filter((r) => r.status === 'READY').length,
    teamworkGraphStatus: teamworkGraph.status,
  };

  return {
    tool: 'triage-project-readiness',
    projectKey,
    compact,
    summary,
    rankedIssues: reports.map((r) =>
      compact
        ? {
            issueKey: r.issueKey,
            summary: r.summary,
            score: r.score,
            status: r.status,
            topRecommendation: r.recommendations[0] || 'Ready',
          }
        : {
            issueKey: r.issueKey,
            summary: r.summary,
            issueType: r.issueType,
            assignee: r.assignee,
            score: r.score,
            status: r.status,
            openBlockers: r.counts.openBlockers,
            recommendations: r.recommendations,
          }
    ),
    nextRecommendedMcpTool: reports[0] ? 'get-fix-context' : null,
  };
}
