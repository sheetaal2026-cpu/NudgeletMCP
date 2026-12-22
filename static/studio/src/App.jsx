import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { invoke } from '@forge/bridge';
import RippleCanvas from './components/RippleCanvas.jsx';
import FlowSimulator from './components/FlowSimulator.jsx';
import CalibrationRoom from './components/CalibrationRoom.jsx';

const TABS = [
  { id: 'ripple', label: '1. Ripple Canvas' },
  { id: 'flow', label: '2. Flow Simulator' },
  { id: 'calibrate', label: '3. Calibration Room' },
];

function computeDownstream(originKey, edges) {
  if (!originKey) return [];
  const visited = new Set();
  const queue = [originKey];
  while (queue.length > 0) {
    const curr = queue.shift();
    for (const e of edges) {
      if (e.from === curr && !visited.has(e.to) && e.to !== originKey) {
        visited.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return Array.from(visited);
}

export default function App() {
  const [activeTab, setActiveTab] = useState('ripple');
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [benchmarks, setBenchmarks] = useState({
    totalIssues: 0,
    bugRatio: 0,
    unassignedCount: 0,
    twgStatus: 'connected',
  });
  const [projectKey, setProjectKey] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);
  const [simOriginKey, setSimOriginKey] = useState(null);
  const [votes, setVotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadStudio = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke('getStudioGraph');
      let loadedNodes = data.nodes || [];
      let loadedEdges = data.edges || [];

      // Seed interactive sandbox downstream nodes when a fresh project has < 2 issues
      if (loadedNodes.length === 1) {
        const root = loadedNodes[0];
        loadedNodes = [
          { ...root, x: 40, y: 80 },
          {
            key: 'SIM-AUTH',
            summary: 'Payment Webhook Retry & Idempotency',
            status: 'In Progress',
            type: 'Service',
            assignee: 'Sandbox',
            risk: 'HIGH',
            isSimulated: true,
            x: 310,
            y: 70,
          },
          {
            key: 'SIM-LEDGER',
            summary: 'Order Confirmation & Receipt Dispatch',
            status: 'To Do',
            type: 'Downstream',
            assignee: 'Sandbox',
            risk: 'MEDIUM',
            isSimulated: true,
            x: 580,
            y: 150,
          },
        ];
        loadedEdges = [
          ...loadedEdges,
          { from: root.key, to: 'SIM-AUTH' },
          { from: 'SIM-AUTH', to: 'SIM-LEDGER' },
        ];
      }

      setProjectKey(data.projectKey || 'JIRA');
      setNodes(loadedNodes);
      setEdges(loadedEdges);
      setBenchmarks(data.benchmarks || benchmarks);
      setSelectedKey((prev) => prev || loadedNodes[0]?.key || null);
    } catch (err) {
      showToast(`Load error: ${err?.message || 'Unable to fetch studio graph'}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStudio();
  }, [loadStudio]);

  const impactedKeys = useMemo(
    () => computeDownstream(simOriginKey, edges),
    [simOriginKey, edges]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.key === selectedKey) || nodes[0] || null,
    [nodes, selectedKey]
  );

  const handleMoveNode = (key, x, y) => {
    setNodes((prev) => prev.map((n) => (n.key === key ? { ...n, x, y } : n)));
  };

  const handleCreateEdge = async (fromKey, toKey) => {
    setEdges((prev) => [...prev, { from: fromKey, to: toKey }]);
    const fromNode = nodes.find((n) => n.key === fromKey);
    const toNode = nodes.find((n) => n.key === toKey);
    if (fromNode && toNode && !fromNode.isSimulated && !toNode.isSimulated) {
      try {
        await invoke('linkStudioIssues', { sourceKey: fromKey, targetKey: toKey });
        showToast(`Created Jira "Blocks" link: ${fromKey} → ${toKey}`);
      } catch (err) {
        showToast(`Wired on canvas (Jira link skipped: ${err?.message || 'error'})`);
      }
    } else {
      showToast(`Wired dependency: ${fromKey} → ${toKey}`);
    }
  };

  const handleAddSandboxNode = () => {
    const idx = nodes.length + 1;
    const key = `SIM-${idx}`;
    const newNode = {
      key,
      summary: `Simulated Downstream Service #${idx}`,
      status: 'To Do',
      type: 'Sandbox',
      assignee: 'Unassigned',
      risk: 'MEDIUM',
      isSimulated: true,
      x: 80 + ((idx * 65) % 420),
      y: 120 + ((idx * 55) % 240),
    };
    setNodes((prev) => [...prev, newNode]);
    if (selectedKey) {
      setEdges((prev) => [...prev, { from: selectedKey, to: key }]);
    }
    setSelectedKey(key);
  };

  const handleAttachTrace = async (issueKey, traceText) => {
    setSaving(true);
    try {
      await invoke('saveSimulationTrace', { issueKey, traceText });
      showToast(`Attached reproduction trace to ${issueKey} in Jira!`);
    } catch (err) {
      showToast(`Failed to attach trace: ${err?.message || 'error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCastVote = (issueKey, vote) => {
    setVotes((prev) => ({
      ...prev,
      [issueKey]: [...(prev[issueKey] || []), vote],
    }));
    showToast(`Recorded ${vote.points} pts (${vote.risk}) for ${issueKey}`);
  };

  const handleLockConsensus = async (issueKey, points, riskTier, note) => {
    setSaving(true);
    try {
      await invoke('saveCalibrationConsensus', { issueKey, points, riskTier, note });
      showToast(`Locked ${points} pts (${riskTier} risk) onto ${issueKey} in Jira!`);
    } catch (err) {
      showToast(`Failed to lock consensus: ${err?.message || 'error'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="brand">
          <span className="brand-badge">BLASTLAB</span>
          <span className="brand-title">Interactive Context Studio — {projectKey}</span>
        </div>

        <div className="mode-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="top-actions">
          <button className="btn" onClick={handleAddSandboxNode}>
            + Sandbox Node
          </button>
          <button className="btn btn-primary" onClick={loadStudio}>
            {loading ? 'Loading…' : 'Sync Jira'}
          </button>
        </div>
      </header>

      {toast ? (
        <div
          style={{
            background: '#0ea5e9',
            color: '#0f172a',
            padding: '6px 16px',
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          {toast}
        </div>
      ) : null}

      <div className="studio-main">
        <main className="workspace-area">
          {activeTab === 'ripple' ? (
            <RippleCanvas
              nodes={nodes}
              edges={edges}
              selectedKey={selectedKey}
              onSelectNode={setSelectedKey}
              onMoveNode={handleMoveNode}
              onCreateEdge={handleCreateEdge}
              simOriginKey={simOriginKey}
              impactedKeys={impactedKeys}
              onTriggerRipple={(k) => setSimOriginKey(k)}
              onClearRipple={() => setSimOriginKey(null)}
            />
          ) : activeTab === 'flow' ? (
            <FlowSimulator
              selectedNode={selectedNode}
              onAttachTrace={handleAttachTrace}
              saving={saving}
            />
          ) : (
            <CalibrationRoom
              selectedNode={selectedNode}
              benchmarks={benchmarks}
              votes={votes}
              onCastVote={handleCastVote}
              onLockConsensus={handleLockConsensus}
              saving={saving}
            />
          )}
        </main>

        <aside className="inspector-sidebar">
          <strong style={{ fontSize: 13 }}>Context Inspector</strong>
          {selectedNode ? (
            <div className="card-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="node-key">{selectedNode.key}</span>
              <strong style={{ fontSize: 13 }}>{selectedNode.summary}</strong>
              <div className="stat-row">
                <span>Status</span>
                <strong>{selectedNode.status}</strong>
              </div>
              <div className="stat-row">
                <span>Owner</span>
                <strong>{selectedNode.assignee || 'Unassigned'}</strong>
              </div>
              <div className="stat-row">
                <span>Type</span>
                <strong>{selectedNode.type}</strong>
              </div>
              <div className="stat-row" style={{ borderBottom: 'none' }}>
                <span>Risk</span>
                <strong>{selectedNode.risk}</strong>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: '#94a3b8' }}>Select any node to inspect.</div>
          )}

          {simOriginKey ? (
            <div className="card-panel" style={{ borderColor: '#f59e0b' }}>
              <strong style={{ fontSize: 12, color: '#fcd34d' }}>
                Blast Radius from {simOriginKey}
              </strong>
              <div style={{ fontSize: 12, marginTop: 6 }}>
                Impacted downstream nodes: <strong>{impactedKeys.length}</strong>
              </div>
              {impactedKeys.length > 0 ? (
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  {impactedKeys.join(' → ')}
                </div>
              ) : (
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  No downstream dependencies wired yet. Use "Wire Dependency" to connect nodes!
                </div>
              )}
            </div>
          ) : null}

          <div className="card-panel">
            <strong style={{ fontSize: 12 }}>Teamwork Graph</strong>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
              Status: <span style={{ color: '#38bdf8' }}>{benchmarks.twgStatus}</span>
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
              Switch tabs above to simulate failure paths or calibrate estimates for{' '}
              <strong>{selectedNode?.key || 'this issue'}</strong>.
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
