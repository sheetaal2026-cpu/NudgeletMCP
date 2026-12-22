import {
  fetchJiraIssue,
  fetchRemoteLinks,
  fetchTeamworkGraphContext,
  createConfluenceReleaseBrief,
  flagIssueAtRisk,
} from '../services/atlassianClient.js';
import { evaluatePreFlight } from '../services/contextEngine.js';

/**
 * Shared helper to compute a full PreFlight report for an issueKey.
 * @param {string} issueKey
 */
export async function buildIssueReport(issueKey) {
  const [issue, remoteLinks, teamworkGraph] = await Promise.all([
    fetchJiraIssue(issueKey),
    fetchRemoteLinks(issueKey),
    fetchTeamworkGraphContext(),
  ]);

  return evaluatePreFlight({ issue, remoteLinks, teamworkGraph });
}

/**
 * Rovo Action: get-preflight-report
 */
export async function getPreflightReportAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    return { error: 'Missing required input: issueKey' };
  }
  return buildIssueReport(issueKey);
}

/**
 * Rovo Action: create-release-brief
 */
export async function createReleaseBriefAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    return { error: 'Missing required input: issueKey' };
  }
  const report = await buildIssueReport(issueKey);
  const page = await createConfluenceReleaseBrief(report, payload?.spaceKey);
  return {
    issueKey,
    score: report.score,
    status: report.status,
    confluencePage: page,
  };
}

/**
 * Rovo Action: flag-release-blocker
 */
export async function flagReleaseBlockerAction(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const reason = payload?.reason || 'Flagged by PreFlight Release Copilot due to open release risks.';
  if (!issueKey) {
    return { error: 'Missing required input: issueKey' };
  }
  return flagIssueAtRisk(issueKey, reason);
}
