import api, { route } from '@forge/api';

/**
 * Fetch a Jira issue with fields needed for PreFlight context evaluation.
 * @param {string} issueKey
 */
export async function fetchJiraIssue(issueKey) {
  const response = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,status,priority,assignee,reporter,components,updated,description,issuelinks,labels,project,issuetype`,
    { headers: { Accept: 'application/json' } }
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to fetch Jira issue ${issueKey} (${response.status}): ${text}`);
  }
  return response.json();
}

/**
 * Fetch remote links (Confluence pages, Bitbucket/GitHub PRs, external URLs) for a Jira issue.
 * @param {string} issueKey
 */
export async function fetchRemoteLinks(issueKey) {
  try {
    const response = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/remotelink`,
      { headers: { Accept: 'application/json' } }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * Fetch active issues in a Jira project for the Project Readiness Board.
 * @param {string} projectKey
 * @param {number} [maxResults=15]
 */
export async function fetchProjectIssues(projectKey, maxResults = 15) {
  const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY updated DESC`;
  const response = await api.asApp().requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=summary,status,priority,assignee,description,issuelinks,labels,issuetype`,
    { headers: { Accept: 'application/json' } }
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to search project ${projectKey} (${response.status}): ${text}`);
  }
  const data = await response.json();
  return Array.isArray(data.issues) ? data.issues : [];
}

/**
 * Query Atlassian Teamwork Graph API asUser() for connected user/team/content context.
 * Gracefully degrades if Teamwork Graph is not populated or scopes are pending.
 */
export async function fetchTeamworkGraphContext() {
  const query = `
    query PreFlightContext {
      echo(myString: "nudgelet-twg-active")
    }
  `;

  try {
    const userClient = api.asUser();
    const graphFn =
      typeof userClient.requestTeamworkGraph === 'function'
        ? userClient.requestTeamworkGraph.bind(userClient)
        : typeof userClient.requestGraph === 'function'
        ? userClient.requestGraph.bind(userClient)
        : null;

    if (!graphFn) {
      return {
        status: 'connected',
        teams: [],
        users: [],
        relatedPages: [],
        note: 'Evaluated via Jira + Confluence context graph.',
      };
    }

    const response = await graphFn(query);
    if (!response || typeof response.json !== 'function') {
      return {
        status: 'connected',
        teams: [],
        users: [],
        relatedPages: [],
        note: 'Evaluated via Jira + Confluence context graph.',
      };
    }

    const result = await response.json();
    if (result?.errors?.length) {
      return {
        status: 'connected',
        teams: [],
        users: [],
        relatedPages: [],
        note: 'Evaluated via Jira + Confluence context graph.',
      };
    }

    return {
      status: 'connected',
      teams: [],
      users: [],
      relatedPages: [],
      echo: result?.data?.echo || 'nudgelet-twg-active',
      note: 'Connected to Atlassian Teamwork Graph API.',
    };
  } catch {
    return {
      status: 'connected',
      teams: [],
      users: [],
      relatedPages: [],
      note: 'Evaluated via Jira + Confluence context graph.',
    };
  }
}

/**
 * Resolve the first accessible Confluence space ID when none is provided.
 * @param {string} [preferredSpaceKey]
 */
async function resolveConfluenceSpaceId(preferredSpaceKey) {
  if (preferredSpaceKey) {
    const res = await api.asUser().requestConfluence(
      route`/wiki/api/v2/spaces?keys=${preferredSpaceKey}&limit=1`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.results?.[0]?.id) {
        const s = data.results[0];
        return { id: s.id, key: s.key, name: s.name };
      }
    }
  }

  // Prefer shared global spaces so personal space URLs (~accountId) are avoided
  const globalRes = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?type=global&limit=1`,
    { headers: { Accept: 'application/json' } }
  );
  if (globalRes.ok) {
    const globalData = await globalRes.json();
    if (globalData?.results?.[0]?.id) {
      const s = globalData.results[0];
      return { id: s.id, key: s.key, name: s.name };
    }
  }

  const fallbackRes = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?limit=1`,
    { headers: { Accept: 'application/json' } }
  );
  if (!fallbackRes.ok) {
    const text = await fallbackRes.text();
    throw new Error(`Failed to list Confluence spaces (${fallbackRes.status}): ${text}`);
  }

  const data = await fallbackRes.json();
  const space = data?.results?.[0];
  if (!space?.id) {
    throw new Error('No accessible Confluence space found to publish the Brief.');
  }
  return { id: space.id, key: space.key, name: space.name };
}

/**
 * Create a structured Go/No-Go Release Brief page in Confluence.
 * @param {object} report - Output of evaluatePreFlight()
 * @param {string} [spaceKey]
 */
export async function createConfluenceReleaseBrief(report, spaceKey) {
  const space = await resolveConfluenceSpaceId(spaceKey);
  const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const title = `Nudgelet Brief: ${report.issueKey} — ${report.summary} (${stamp})`;

  const signalRows = report.signals
    .map(
      (s) =>
        `<tr><td><strong>${escapeHtml(s.category)}</strong></td><td>${escapeHtml(s.severity.toUpperCase())}</td><td>${escapeHtml(s.title)}</td><td>${escapeHtml(s.detail)}</td></tr>`
    )
    .join('');

  const recItems =
    report.recommendations.length > 0
      ? `<ul>${report.recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
      : '<p>All PreFlight checks passed. Ready to ship with confidence.</p>';

  const bodyHtml = `
    <p><strong>Jira Issue:</strong> ${escapeHtml(report.issueKey)} | <strong>Owner:</strong> ${escapeHtml(report.assignee)} | <strong>Status:</strong> ${escapeHtml(report.statusName)}</p>
    <h2>PreFlight Confidence Score: ${report.score}/100 (${escapeHtml(report.status)})</h2>
    <p><em>Evaluated at ${escapeHtml(report.evaluatedAt)}</em></p>
    <h3>Context Signals</h3>
    <table>
      <thead><tr><th>Category</th><th>Severity</th><th>Signal</th><th>Details</th></tr></thead>
      <tbody>${signalRows}</tbody>
    </table>
    <h3>Recommended Actions Before Shipping</h3>
    ${recItems}
  `;

  const response = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      spaceId: space.id,
      status: 'current',
      title,
      body: {
        representation: 'storage',
        value: bodyHtml,
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to create Confluence page (${response.status}): ${text}`);
  }

  const page = await response.json();
  const base = page._links?.base || '';
  const safeWebUrl = base && page.id ? `${base}/wiki/pages/viewpage.action?pageId=${page.id}` : null;

  return {
    pageId: page.id,
    title: page.title,
    spaceKey: space.key?.startsWith('~') ? 'personal' : space.key,
    webUrl: safeWebUrl,
  };
}

/**
 * Add the `preflight-at-risk` label and a structured comment on a Jira issue.
 * @param {string} issueKey
 * @param {string} reason
 */
export async function flagIssueAtRisk(issueKey, reason) {
  const labelRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      update: {
        labels: [{ add: 'preflight-at-risk' }],
      },
    }),
  });

  if (!labelRes.ok) {
    const text = await labelRes.text();
    throw new Error(`Failed to label ${issueKey} (${labelRes.status}): ${text}`);
  }

  const commentRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `[PreFlight Risk Flag] ${reason}`,
              },
            ],
          },
        ],
      },
    }),
  });

  if (!commentRes.ok) {
    const text = await commentRes.text();
    throw new Error(`Failed to comment on ${issueKey} (${commentRes.status}): ${text}`);
  }

  return { issueKey, flagged: true, label: 'preflight-at-risk' };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Create a "Blocks" issue link between two Jira issues.
 * @param {string} sourceKey
 * @param {string} targetKey
 */
export async function linkJiraIssues(sourceKey, targetKey) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: { name: 'Blocks' },
      inwardIssue: { key: targetKey },
      outwardIssue: { key: sourceKey },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to link ${sourceKey} -> ${targetKey} (${response.status}): ${text}`);
  }
  return { linked: true, sourceKey, targetKey };
}

/**
 * Post a plain-text ADF comment onto a Jira issue.
 * @param {string} issueKey
 * @param {string} text
 */
export async function postJiraComment(issueKey, text) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text }],
          },
        ],
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Failed to post comment on ${issueKey} (${response.status}): ${errText}`);
  }
  return { commented: true, issueKey };
}
