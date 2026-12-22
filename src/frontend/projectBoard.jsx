import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const MCP_TOOLS = [
  {
    key: 'get-fix-context',
    domain: 'Software',
    appearance: 'inprogress',
    inputs: 'issueKey',
    summary:
      'Compiles issue metadata, acceptance criteria, comments, blockers, sibling collisions, suggested reviewers, Confluence/PR links & Teamwork Graph status in 1 call.',
  },
  {
    key: 'verify-patch-readiness',
    domain: 'Software',
    appearance: 'inprogress',
    inputs: 'issueKey, patchSummary',
    summary:
      'Validates a proposed code patch against open blockers, test evidence, resilience/rollback patterns & ownership; posts a verification comment to Jira.',
  },
  {
    key: 'validate-customer-commitment',
    domain: 'Business',
    appearance: 'moved',
    inputs: 'issueKey, targetDate',
    summary:
      'Calculates delivery health vs. target date, returns SAFE_TO_COMMIT / CONDITIONAL_COMMIT / DO_NOT_COMMIT, and drafts a customer-safe status summary.',
  },
  {
    key: 'check-regulatory-gate',
    domain: 'Regulated',
    appearance: 'removed',
    inputs: 'issueKey',
    summary:
      'Audits 6 change-control gates (owner, blockers, incidents, Confluence spec/ADR, scope, audit seal) and generates a remediation plan.',
  },
  {
    key: 'seal-audit-evidence',
    domain: 'Regulated',
    appearance: 'removed',
    inputs: 'issueKey, spaceKey?',
    summary:
      'Publishes a Confluence Audit Evidence page with a SHA-256 checksum, tags the Jira issue audit-sealed, and logs an audit comment.',
  },
  {
    key: 'triage-project-readiness',
    domain: 'Core',
    appearance: 'success',
    inputs: 'projectKey, limit?, compact?',
    summary:
      'Batch-scans all active project issues in 1 call and ranks them highest-risk first (AT_RISK → CAUTION → READY).',
  },
  {
    key: 'get-preflight-report',
    domain: 'Core',
    appearance: 'success',
    inputs: 'issueKey',
    summary:
      'Computes the 0-100 Confidence Score with itemized point deductions, categorized signals, and prioritized next steps.',
  },
];

function verdictAppearance(verdict) {
  if (!verdict) return 'default';
  if (/READY|SAFE_TO_COMMIT|COMPLIANT|PASS/i.test(verdict)) return 'success';
  if (/CONDITIONAL|NEEDS_REVIEW|CAUTION/i.test(verdict)) return 'moved';
  return 'removed';
}

function McpVisualSummary({ toolKey, output }) {
  if (!output) return null;

  if (toolKey === 'get-fix-context') {
    const meta = output.issueMetadata || {};
    const conf = output.confidence || {};
    const scope = output.acceptanceCriteriaAndScope || {};
    const deductions = conf.scoreBreakdown?.deductions || [];
    const collisions = output.crossTeamCollisions || [];
    const reviewers = output.suggestedReviewers || [];
    const comments = output.recentComments || [];

    return (
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">
            <Link href={`/browse/${meta.issueKey}`} openNewTab>
              {meta.issueKey}
            </Link>
            : {meta.summary}
          </Heading>
          <Lozenge appearance={verdictAppearance(conf.status)} isBold>
            {conf.score}/100 ({conf.status})
          </Lozenge>
        </Inline>

        <Text>
          <Strong>Type:</Strong> {meta.issueType} · <Strong>Status:</Strong> {meta.status} ·{' '}
          <Strong>Priority:</Strong> {meta.priority} · <Strong>Owner:</Strong> {meta.assignee} ·{' '}
          <Strong>Reporter:</Strong> {meta.reporter}
        </Text>

        <Text>
          <Strong>Scope & Acceptance Criteria ({scope.characterCount || 0} chars):</Strong>{' '}
          {scope.descriptionText}
        </Text>

        {deductions.length > 0 ? (
          <Stack space="space.050">
            <Text><Strong>Score Deductions:</Strong></Text>
            {deductions.map((d, i) => (
              <Text key={i}>• {d.reason} ({d.points} pts)</Text>
            ))}
          </Stack>
        ) : null}

        <Text>
          <Strong>Cross-Team Collisions:</Strong>{' '}
          {collisions.length > 0
            ? collisions.map((c) => `${c.key} (${c.type} · ${c.status})`).join(', ')
            : 'None detected in project'}
          {' · '}
          <Strong>Suggested Reviewers:</Strong>{' '}
          {reviewers.length > 0
            ? reviewers.map((r) => `${r.name} (${r.activeProjectItems} active)`).join(', ')
            : 'None yet'}
        </Text>

        <Text>
          <Strong>Teamwork Graph:</Strong> {output.teamworkGraph?.status} — {output.teamworkGraph?.note}
        </Text>

        {comments.length > 0 ? (
          <Stack space="space.050">
            <Text><Strong>Recent Comments ({comments.length}):</Strong></Text>
            {comments.slice(0, 2).map((c, i) => (
              <Text key={i}>• <Strong>{c.author}:</Strong> {c.text}</Text>
            ))}
          </Stack>
        ) : null}

        {(output.agentGuidance || []).length > 0 ? (
          <SectionMessage appearance="information" title={`Agent Guidance (Next: ${output.nextRecommendedMcpTool})`}>
            <Stack space="space.050">
              {output.agentGuidance.map((g, i) => (
                <Text key={i}>• {g}</Text>
              ))}
            </Stack>
          </SectionMessage>
        ) : null}
      </Stack>
    );
  }

  if (toolKey === 'verify-patch-readiness') {
    return (
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Patch Verification ({output.issueKey})</Heading>
          <Lozenge appearance={verdictAppearance(output.verdict)} isBold>
            {output.verdict} · {output.patchReadinessScore}%
          </Lozenge>
        </Inline>
        <ProgressBar ariaLabel="Patch readiness" value={(output.patchReadinessScore || 0) / 100} />
        <Stack space="space.050">
          {(output.verificationChecklist || []).map((c, i) => (
            <Inline key={i} space="space.100" alignBlock="center">
              <Lozenge appearance={c.passed ? 'success' : 'removed'}>
                {c.passed ? 'PASS' : 'FAIL'}
              </Lozenge>
              <Text>{c.check}</Text>
            </Inline>
          ))}
        </Stack>
        <Text>
          <Strong>Jira Sync:</Strong> Verification report posted as a comment on{' '}
          <Link href={`/browse/${output.issueKey}`} openNewTab>{output.issueKey}</Link>.{' '}
          <Strong>Next Recommended Tool:</Strong> {output.nextRecommendedMcpTool}
        </Text>
      </Stack>
    );
  }

  if (toolKey === 'validate-customer-commitment') {
    const health = output.deliveryHealth || {};
    return (
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Customer Commitment Verdict ({output.issueKey})</Heading>
          <Lozenge appearance={verdictAppearance(output.commitmentVerdict)} isBold>
            {output.commitmentVerdict}
          </Lozenge>
        </Inline>
        <Text>
          <Strong>Target Date:</Strong> {output.targetDate}{' '}
          {output.daysUntilTargetDate !== null ? `(${output.daysUntilTargetDate} days remaining)` : ''} ·{' '}
          <Strong>Escalation Owner:</Strong> {output.escalationOwner}
        </Text>
        <Text>
          <Strong>Delivery Health:</Strong> Confidence {health.confidenceScore}/100 ({health.status}) ·{' '}
          Open Blockers: {health.openBlockers} · Linked Bugs/Incidents: {health.openIncidentsOrBugs}
        </Text>
        <SectionMessage appearance="information" title="Customer-Safe Status Summary (Ready to Share)">
          <Text>{output.customerSafeStatusSummary}</Text>
        </SectionMessage>
        {(output.internalRisksToDisclose || []).length > 0 ? (
          <Stack space="space.050">
            <Text><Strong>Internal Risks to Disclose Before Committing:</Strong></Text>
            {output.internalRisksToDisclose.map((r, i) => (
              <Text key={i}>• {r}</Text>
            ))}
          </Stack>
        ) : null}
      </Stack>
    );
  }

  if (toolKey === 'check-regulatory-gate') {
    return (
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Regulatory Compliance Gate ({output.issueKey})</Heading>
          <Lozenge appearance={verdictAppearance(output.gateStatus)} isBold>
            {output.gateStatus} · {output.passedControls}/{output.totalControls} Controls ({output.complianceScore}%)
          </Lozenge>
        </Inline>
        <ProgressBar ariaLabel="Compliance score" value={(output.complianceScore || 0) / 100} />
        <Stack space="space.050">
          {(output.controls || []).map((c, i) => (
            <Inline key={i} space="space.100" alignBlock="center">
              <Lozenge appearance={c.passed ? 'success' : 'removed'}>
                {c.passed ? 'PASS' : 'FAIL'}
              </Lozenge>
              <Text>
                <Strong>{c.control}</Strong>
                {!c.passed ? ` — ${c.remediation}` : ''}
              </Text>
            </Inline>
          ))}
        </Stack>
        <Text>
          <Strong>Next Recommended Tool:</Strong> {output.nextRecommendedMcpTool}
        </Text>
      </Stack>
    );
  }

  if (toolKey === 'seal-audit-evidence') {
    const page = output.confluencePage || {};
    const snap = output.snapshot || {};
    return (
      <SectionMessage appearance="confirmation" title={`Audit Evidence Sealed (${output.issueKey})`}>
        <Stack space="space.050">
          <Text>
            <Strong>SHA-256 Checksum:</Strong> {output.evidenceChecksum} · <Strong>Sealed At:</Strong>{' '}
            {output.sealedAt} · <Strong>Label Added:</Strong> {output.label}
          </Text>
          <Text>
            <Strong>Snapshot:</Strong> Score {snap.confidenceScore}/100 ({snap.status}) · Owner:{' '}
            {snap.owner} · Open Blockers: {snap.openBlockers}
          </Text>
          <Text>
            <Strong>Confluence Page:</Strong> {page.title}
            {page.webUrl ? (
              <>
                {' '}
                — <Link href={page.webUrl} openNewTab>Open Audit Record</Link>
              </>
            ) : null}
          </Text>
        </Stack>
      </SectionMessage>
    );
  }

  if (toolKey === 'triage-project-readiness') {
    const sum = output.summary || {};
    const ranked = output.rankedIssues || [];
    return (
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Project Triage ({output.projectKey})</Heading>
          <Lozenge appearance={sum.averageScore >= 80 ? 'success' : sum.averageScore >= 50 ? 'moved' : 'removed'} isBold>
            Avg Score: {sum.averageScore}/100
          </Lozenge>
        </Inline>
        <ProgressBar ariaLabel="Average project score" value={(sum.averageScore || 0) / 100} />
        <Inline space="space.100">
          <Lozenge appearance="default">Scanned: {sum.totalScanned}</Lozenge>
          <Lozenge appearance="removed" isBold>At Risk: {sum.atRisk}</Lozenge>
          <Lozenge appearance="moved" isBold>Caution: {sum.caution}</Lozenge>
          <Lozenge appearance="success" isBold>Ready: {sum.ready}</Lozenge>
        </Inline>
        {ranked.map((item, i) => (
          <Inline key={i} space="space.100" alignBlock="center">
            <Lozenge appearance={verdictAppearance(item.status)}>{item.score}/100</Lozenge>
            <Text>
              <Link href={`/browse/${item.issueKey}`} openNewTab><Strong>{item.issueKey}</Strong></Link>{' '}
              — {item.summary}
            </Text>
          </Inline>
        ))}
      </Stack>
    );
  }

  const deductions = output.scoreBreakdown?.deductions || [];
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Heading as="h4">{output.issueKey}: {output.summary}</Heading>
        <Lozenge appearance={verdictAppearance(output.status)} isBold>
          {output.score}/100 ({output.status})
        </Lozenge>
      </Inline>
      <ProgressBar ariaLabel="Confidence score" value={(output.score || 0) / 100} />
      {deductions.length > 0 ? (
        <Stack space="space.050">
          <Text><Strong>Score Breakdown (Base 100):</Strong></Text>
          {deductions.map((d, i) => (
            <Text key={i}>• {d.reason}: {d.points} pts</Text>
          ))}
        </Stack>
      ) : null}
      {(output.recommendations || []).length > 0 ? (
        <Stack space="space.050">
          <Text><Strong>Recommended Actions:</Strong></Text>
          {output.recommendations.map((r, i) => (
            <Text key={i}>• {r}</Text>
          ))}
        </Stack>
      ) : (
        <Text>All checks passed. Ready to ship with confidence.</Text>
      )}
    </Stack>
  );
}

function ContextGateMcpConsole() {
  const [issues, setIssues] = useState([]);
  const [selectedIssue, setSelectedIssue] = useState('');
  const [patchSummary, setPatchSummary] = useState('Added idempotency key and unit tests for payment interruption');
  const [targetDate, setTargetDate] = useState('2026-12-20');
  const [projectKey, setProjectKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [runningTool, setRunningTool] = useState(null);
  const [toolResult, setToolResult] = useState(null);
  const [showRawJson, setShowRawJson] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [error, setError] = useState(null);

  const loadIssues = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke('getProjectReadiness');
      setProjectKey(res.projectKey);
      const list = res.reports || [];
      setIssues(list);
      if (list.length > 0 && !selectedIssue) {
        setSelectedIssue(list[0].issueKey);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load project issues.');
    } finally {
      setLoading(false);
    }
  }, [selectedIssue]);

  useEffect(() => {
    loadIssues();
  }, [loadIssues]);

  const handleRunTool = async (toolKey) => {
    if (!selectedIssue) return;
    setRunningTool(toolKey);
    setError(null);
    try {
      const output = await invoke('runMcpTool', {
        toolKey,
        issueKey: selectedIssue,
        projectKey,
        patchSummary,
        targetDate,
        compact: compactMode,
      });
      setToolResult({ toolKey, output });
    } catch (err) {
      setError(err?.message || `Failed to run ${toolKey}`);
    } finally {
      setRunningTool(null);
    }
  };

  if (loading) {
    return (
      <Box padding="space.300">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="large" />
          <Text>Loading Nudgelet MCP Server console…</Text>
        </Inline>
      </Box>
    );
  }

  const issueOptions = issues.map((i) => ({
    label: `${i.issueKey} — ${i.summary}`,
    value: i.issueKey,
  }));

  const head = {
    cells: [
      { key: 'tool', content: 'MCP Tool' },
      { key: 'domain', content: 'Track' },
      { key: 'inputs', content: 'Inputs' },
      { key: 'desc', content: 'What It Does' },
      { key: 'action', content: 'Live Test' },
    ],
  };

  const rows = MCP_TOOLS.map((t) => ({
    key: t.key,
    cells: [
      { key: 'tool', content: <Strong>{t.key}</Strong> },
      {
        key: 'domain',
        content: <Lozenge appearance={t.appearance}>{t.domain}</Lozenge>,
      },
      { key: 'inputs', content: t.inputs },
      { key: 'desc', content: t.summary },
      {
        key: 'action',
        content: (
          <Button
            appearance="primary"
            isDisabled={!selectedIssue || runningTool === t.key}
            onClick={() => handleRunTool(t.key)}
          >
            {runningTool === t.key ? 'Running…' : 'Run Tool'}
          </Button>
        ),
      },
    ],
  }));

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h2">Nudgelet MCP Server — {projectKey}</Heading>
            <Text>
              Domain-intelligent MCP tools (`rovo:mcp`) for Software, Business, and Regulated AI agents.
            </Text>
          </Stack>
          <Inline space="space.100">
            <Button
              appearance={compactMode ? 'primary' : 'subtle'}
              onClick={() => setCompactMode(!compactMode)}
            >
              {compactMode ? 'Compact Mode: ON' : 'Compact Mode: OFF'}
            </Button>
            <Button appearance="subtle" onClick={loadIssues}>
              Refresh Issues
            </Button>
          </Inline>
        </Inline>

        <SectionMessage appearance="information" title="How External AI Agents & Rovo Use Nudgelet MCP">
          <Stack space="space.050">
            <Text>
              Registered as <Strong>Nudgelet MCP Server</Strong> (tag: <Strong>nudgelet</Strong>). Enable in
              Atlassian Administration → <Strong>Apps &gt; Sites &gt; Connected apps</Strong> for Cursor, Claude, VS Code, or Rovo Studio.
            </Text>
            <Text>
              <Strong>Example Agent Chain:</Strong> &quot;Run nudgelet:get-fix-context on {selectedIssue || 'KAN-1'}, verify my patch with verify-patch-readiness, and seal audit evidence.&quot;
            </Text>
          </Stack>
        </SectionMessage>

        {error ? (
          <SectionMessage appearance="error" title="MCP Tool Error">
            <Text>{error}</Text>
          </SectionMessage>
        ) : null}

        <Stack space="space.100">
          <Text><Strong>Target Jira Issue</Strong></Text>
          {issueOptions.length > 0 ? (
            <Select
              options={issueOptions}
              value={issueOptions.find((o) => o.value === selectedIssue)}
              onChange={(opt) => setSelectedIssue(opt?.value || '')}
            />
          ) : (
            <Text>No open issues found in {projectKey}.</Text>
          )}
          <Inline space="space.200">
            <Box xcss={{ width: '50%' }}>
              <Text>Patch Summary (for verify-patch-readiness)</Text>
              <Textfield
                value={patchSummary}
                onChange={(e) => setPatchSummary(e.target.value)}
              />
            </Box>
            <Box xcss={{ width: '50%' }}>
              <Text>Target Date (for validate-customer-commitment)</Text>
              <Textfield
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </Box>
          </Inline>
        </Stack>

        <DynamicTable head={head} rows={rows} />

        {toolResult ? (
          <Box padding="space.150">
            <Stack space="space.150">
              <Inline spread="space-between" alignBlock="center">
                <Heading as="h3">Result: {toolResult.toolKey}</Heading>
                <Button appearance="subtle" onClick={() => setShowRawJson(!showRawJson)}>
                  {showRawJson ? 'Hide Raw MCP JSON' : 'Show Raw MCP JSON'}
                </Button>
              </Inline>

              <McpVisualSummary toolKey={toolResult.toolKey} output={toolResult.output} />

              {showRawJson ? (
                <CodeBlock
                  language="json"
                  text={JSON.stringify(toolResult.output, null, 2)}
                />
              ) : null}
            </Stack>
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <ContextGateMcpConsole />
  </React.StrictMode>
);
