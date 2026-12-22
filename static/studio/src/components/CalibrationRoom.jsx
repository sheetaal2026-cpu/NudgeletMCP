import React, { useState } from 'react';

const FIB_POINTS = [1, 2, 3, 5, 8, 13];
const RISK_TIERS = ['Low', 'Medium', 'High', 'Critical'];

/**
 * Context-driven Planning Poker & Risk Calibration Room.
 * Surfaces historical project benchmarks alongside interactive team voting.
 */
export default function CalibrationRoom({
  selectedNode,
  benchmarks,
  votes,
  onCastVote,
  onLockConsensus,
  saving,
}) {
  const [pickedPoints, setPickedPoints] = useState(5);
  const [riskTier, setRiskTier] = useState('Medium');
  const [voterName, setVoterName] = useState('You');
  const [note, setNote] = useState('');
  const [revealed, setRevealed] = useState(true);

  const issueVotes = votes[selectedNode?.key] || [];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 16 }}>
      <div className="card-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <strong style={{ fontSize: 14 }}>
              Calibration Poker — {selectedNode?.key || 'Select a node'}
            </strong>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Vote on effort & blast-radius risk with live project benchmarks.
            </div>
          </div>
          <button className="btn" onClick={() => setRevealed(!revealed)}>
            {revealed ? 'Hide Votes' : 'Reveal Votes'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input-dark"
            style={{ maxWidth: 150 }}
            value={voterName}
            onChange={(e) => setVoterName(e.target.value)}
            placeholder="Your name"
          />
          <select
            className="input-dark"
            style={{ maxWidth: 140 }}
            value={riskTier}
            onChange={(e) => setRiskTier(e.target.value)}
          >
            {RISK_TIERS.map((r) => (
              <option key={r} value={r}>
                Risk: {r}
              </option>
            ))}
          </select>
        </div>

        <div className="poker-grid">
          {FIB_POINTS.map((pts) => (
            <button
              key={pts}
              className={`poker-card ${pickedPoints === pts ? 'picked' : ''}`}
              onClick={() => setPickedPoints(pts)}
            >
              {pts}
            </button>
          ))}
        </div>

        <input
          className="input-dark"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional calibration note (e.g., webhook retry edge cases)…"
        />

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-primary"
            disabled={!selectedNode}
            onClick={() => {
              onCastVote(selectedNode.key, {
                voter: voterName || 'Team',
                points: pickedPoints,
                risk: riskTier,
                note,
              });
              setNote('');
            }}
          >
            Cast Vote ({pickedPoints} pts · {riskTier})
          </button>
          <button
            className="btn btn-ok"
            disabled={saving || !selectedNode || selectedNode.isSimulated}
            onClick={() =>
              onLockConsensus(selectedNode.key, pickedPoints, riskTier, note)
            }
          >
            {saving ? 'Saving…' : 'Lock Consensus to Jira'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="card-panel">
          <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
            Historical Project Context
          </strong>
          <div className="stat-row">
            <span>Active Issues Scanned</span>
            <strong>{benchmarks.totalIssues}</strong>
          </div>
          <div className="stat-row">
            <span>Bugs / Incidents Ratio</span>
            <strong>{benchmarks.bugRatio}%</strong>
          </div>
          <div className="stat-row">
            <span>Unassigned Work Items</span>
            <strong>{benchmarks.unassignedCount}</strong>
          </div>
          <div className="stat-row" style={{ borderBottom: 'none' }}>
            <span>Teamwork Graph Status</span>
            <strong style={{ color: '#38bdf8' }}>{benchmarks.twgStatus}</strong>
          </div>
        </div>

        <div className="card-panel">
          <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
            Session Votes ({issueVotes.length})
          </strong>
          {issueVotes.length === 0 ? (
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              No votes cast yet for {selectedNode?.key}. Pick a Fibonacci card and cast your vote!
            </div>
          ) : (
            issueVotes.map((v, i) => (
              <div key={i} className="stat-row">
                <span>
                  {v.voter} {v.note ? `— ${v.note}` : ''}
                </span>
                <strong>
                  {revealed ? `${v.points} pts · ${v.risk}` : 'Hidden'}
                </strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
