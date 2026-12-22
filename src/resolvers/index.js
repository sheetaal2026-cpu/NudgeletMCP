import Resolver from '@forge/resolver';
import {
  fetchProjectIssues,
  fetchTeamworkGraphContext,
  createConfluenceReleaseBrief,
  flagIssueAtRisk,
  linkJiraIssues,
  postJiraComment,
} from '../services/atlassianClient.js';
import { evaluatePreFlight } from '../services/contextEngine.js';
import { buildIssueReport } from '../actions/rovoActions.js';
import {
  getFixContextAction,
  verifyPatchReadinessAction,
  validateCustomerCommitmentAction,
  checkRegulatoryGateAction,
  sealAuditEvidenceAction,
  triageProjectReadinessAction,
} from '../actions/mcpActions.js';

const ResolverCtor = Resolver?.default || Resolver;
const resolver = new ResolverCtor();

resolver.define('getIssueReport', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Could not determine Jira issue key from context.');
  }
  return buildIssueReport(issueKey);
});

resolver.define('publishReleaseBrief', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Could not determine Jira issue key from context.');
  }
  const report = await buildIssueReport(issueKey);
  return createConfluenceReleaseBrief(report, req.payload?.spaceKey);
});

resolver.define('getProjectReadiness', async (req) => {
  const projectKey = req.payload?.projectKey || req.context?.extension?.project?.key;
  if (!projectKey) {
    throw new Error('Could not determine Jira project key from context.');
  }

  const [issues, teamworkGraph] = await Promise.all([
    fetchProjectIssues(projectKey, 15),
    fetchTeamworkGraphContext(),
  ]);

  const reports = issues.map((issue) =>
    evaluatePreFlight({ issue, remoteLinks: [], teamworkGraph })
  );

  const averageScore =
    reports.length > 0
      ? Math.round(reports.reduce((acc, r) => acc + r.score, 0) / reports.length)
      : 100;

  const summary = {
    total: reports.length,
    averageScore,
    ready: reports.filter((r) => r.status === 'READY').length,
    caution: reports.filter((r) => r.status === 'CAUTION').length,
    atRisk: reports.filter((r) => r.status === 'AT_RISK').length,
  };

  return { projectKey, summary, reports };
});

resolver.define('flagIssueRisk', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Could not determine Jira issue key from context.');
  }
  const report = await buildIssueReport(issueKey);
  const reason =
    req.payload?.reason ||
    (report.recommendations.length > 0
      ? `Confidence ${report.score}/100 (${report.status}): ${report.recommendations.join(' ')}`
      : `Confidence ${report.score}/100 (${report.status})`);
  return flagIssueAtRisk(issueKey, reason);
});

resolver.define('getStudioGraph', async (req) => {
  const projectKey = req.payload?.projectKey || req.context?.extension?.project?.key;
  if (!projectKey) {
    throw new Error('Could not determine Jira project key from context.');
  }

  const [issues, teamworkGraph] = await Promise.all([
    fetchProjectIssues(projectKey, 15),
    fetchTeamworkGraphContext(),
  ]);

  const nodes = issues.map((issue, idx) => {
    const f = issue.fields || {};
    const typeName = f.issuetype?.name || 'Task';
    const isBugOrIncident = /bug|incident/i.test(typeName);
    const hasOwner = Boolean(f.assignee?.displayName);
    const risk = isBugOrIncident && !hasOwner ? 'HIGH' : !hasOwner ? 'MEDIUM' : 'LOW';

    return {
      key: issue.key,
      summary: f.summary || 'Untitled',
      status: f.status?.name || 'To Do',
      type: typeName,
      assignee: f.assignee?.displayName || 'Unassigned',
      risk,
      isSimulated: false,
      x: 40 + (idx % 3) * 260,
      y: 70 + Math.floor(idx / 3) * 140,
    };
  });

  const keySet = new Set(nodes.map((n) => n.key));
  const edges = [];
  for (const issue of issues) {
    const links = issue.fields?.issuelinks || [];
    for (const l of links) {
      if (l.outwardIssue?.key && keySet.has(l.outwardIssue.key)) {
        edges.push({ from: issue.key, to: l.outwardIssue.key });
      }
    }
  }

  const bugCount = issues.filter((i) => /bug|incident/i.test(i.fields?.issuetype?.name || '')).length;
  const unassignedCount = issues.filter((i) => !i.fields?.assignee?.displayName).length;

  return {
    projectKey,
    nodes,
    edges,
    benchmarks: {
      totalIssues: issues.length,
      bugRatio: issues.length > 0 ? Math.round((bugCount / issues.length) * 100) : 0,
      unassignedCount,
      twgStatus: teamworkGraph.status || 'connected',
    },
  };
});

resolver.define('linkStudioIssues', async (req) => {
  const { sourceKey, targetKey } = req.payload || {};
  if (!sourceKey || !targetKey) {
    throw new Error('Both sourceKey and targetKey are required.');
  }
  return linkJiraIssues(sourceKey, targetKey);
});

resolver.define('saveSimulationTrace', async (req) => {
  const { issueKey, traceText } = req.payload || {};
  if (!issueKey || !traceText) {
    throw new Error('issueKey and traceText are required.');
  }
  return postJiraComment(issueKey, `[BlastLab Flow Simulator Trace]\n${traceText}`);
});

resolver.define('saveCalibrationConsensus', async (req) => {
  const { issueKey, points, riskTier, note } = req.payload || {};
  if (!issueKey) {
    throw new Error('issueKey is required.');
  }
  const msg = `[BlastLab Calibration Consensus] Estimate: ${points} pts | Risk Tier: ${riskTier}${note ? ` | Note: ${note}` : ''}`;
  return postJiraComment(issueKey, msg);
});

resolver.define('runMcpTool', async (req) => {
  const { toolKey, issueKey, patchSummary, targetDate, compact } = req.payload || {};
  const projectKey = req.payload?.projectKey || req.context?.extension?.project?.key || issueKey?.split('-')[0];
  switch (toolKey) {
    case 'get-fix-context':
      return getFixContextAction({ issueKey, compact });
    case 'verify-patch-readiness':
      return verifyPatchReadinessAction({ issueKey, patchSummary });
    case 'validate-customer-commitment':
      return validateCustomerCommitmentAction({ issueKey, targetDate });
    case 'check-regulatory-gate':
      return checkRegulatoryGateAction({ issueKey });
    case 'seal-audit-evidence':
      return sealAuditEvidenceAction({ issueKey });
    case 'triage-project-readiness':
      return triageProjectReadinessAction({ projectKey, compact });
    case 'get-preflight-report':
      return buildIssueReport(issueKey);
    default:
      throw new Error(`Unknown MCP tool: ${toolKey}`);
  }
});

export const handler = resolver.getDefinitions();
