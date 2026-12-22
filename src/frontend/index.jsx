import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const SEVERITY_APPEARANCE = {
  pass: 'success',
  warn: 'moved',
  blocker: 'removed',
};

const SEVERITY_LABEL = {
  pass: 'PASS',
  warn: 'WARN',
  blocker: 'BLOCKER',
};

function PreFlightIssuePanel() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [flagging, setFlagging] = useState(false);
  const [publishedPage, setPublishedPage] = useState(null);
  const [flaggedResult, setFlaggedResult] = useState(null);
  const [error, setError] = useState(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getIssueReport');
      setReport(data);
    } catch (err) {
      setError(err?.message || 'Failed to load PreFlight report.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handlePublishBrief = async () => {
    setPublishing(true);
    setError(null);
    try {
      const page = await invoke('publishReleaseBrief');
      setPublishedPage(page);
    } catch (err) {
      setError(err?.message || 'Failed to publish Release Brief to Confluence.');
    } finally {
      setPublishing(false);
    }
  };

  const handleFlagAtRisk = async () => {
    setFlagging(true);
    setError(null);
    try {
      const res = await invoke('flagIssueRisk');
      setFlaggedResult(res);
    } catch (err) {
      setError(err?.message || 'Failed to flag issue as at risk.');
    } finally {
      setFlagging(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Evaluating Jira, Confluence & Teamwork Graph context…</Text>
        </Inline>
      </Box>
    );
  }

  if (error && !report) {
    return (
      <SectionMessage appearance="error" title="PreFlight Error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  return (
    <Box padding="space.100">
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h3">Confidence Score: {report.score}/100</Heading>
            <Lozenge appearance={report.appearance} isBold>
              {report.status.replace('_', ' ')}
            </Lozenge>
          </Inline>
          <Inline space="space.100">
            <Button appearance="subtle" onClick={loadReport}>
              Re-scan
            </Button>
            {report.score < 80 ? (
              <Button
                appearance="warning"
                isDisabled={flagging}
                onClick={handleFlagAtRisk}
              >
                {flagging ? 'Flagging…' : 'Flag At Risk'}
              </Button>
            ) : null}
            <Button
              appearance="primary"
              isDisabled={publishing}
              onClick={handlePublishBrief}
            >
              {publishing ? 'Publishing…' : 'Publish Release Brief'}
            </Button>
          </Inline>
        </Inline>

        <ProgressBar
          ariaLabel="PreFlight confidence score"
          value={report.score / 100}
          appearance={report.status === 'READY' ? 'success' : 'default'}
        />

        {error ? (
          <SectionMessage appearance="warning" title="Action Notice">
            <Text>{error}</Text>
          </SectionMessage>
        ) : null}

        {flaggedResult ? (
          <SectionMessage appearance="warning" title="Issue Flagged At Risk">
            <Text>
              Added label <Strong>{flaggedResult.label}</Strong> and posted a PreFlight risk comment on{' '}
              <Strong>{flaggedResult.issueKey}</Strong>.
            </Text>
          </SectionMessage>
        ) : null}

        {publishedPage ? (
          <SectionMessage appearance="confirmation" title="Release Brief Published">
            <Text>
              Created Confluence page: <Strong>{publishedPage.title}</Strong>
              {publishedPage.webUrl ? (
                <>
                  {' '}
                  — <Link href={publishedPage.webUrl} openNewTab>Open page</Link>
                </>
              ) : null}
            </Text>
          </SectionMessage>
        ) : null}

        <Stack space="space.100">
          <Heading as="h4">Context Signals</Heading>
          {report.signals.map((sig) => (
            <Box key={sig.id} padding="space.075">
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance={SEVERITY_APPEARANCE[sig.severity] || 'default'}>
                    {SEVERITY_LABEL[sig.severity] || 'INFO'}
                  </Lozenge>
                  <Text>
                    <Strong>{sig.title}</Strong> ({sig.category})
                    {sig.impact < 0 ? ` · ${sig.impact} pts` : ''}
                  </Text>
                </Inline>
                <Text>{sig.detail}</Text>
              </Stack>
            </Box>
          ))}
        </Stack>

        {report.recommendations.length > 0 ? (
          <SectionMessage appearance="information" title="Recommended Before Shipping">
            <Stack space="space.050">
              {report.recommendations.map((rec, idx) => (
                <Text key={idx}>• {rec}</Text>
              ))}
            </Stack>
          </SectionMessage>
        ) : (
          <SectionMessage appearance="confirmation" title="Ready to Ship">
            <Text>All PreFlight context checks passed. You can ship with confidence.</Text>
          </SectionMessage>
        )}
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <PreFlightIssuePanel />
  </React.StrictMode>
);
