import React, { useState, useEffect } from 'react';

const FAULT_TYPES = ['Network Drop', 'Timeout (504)', 'Duplicate Event', 'Auth Expired'];

function buildInitialSteps(node) {
  const text = (node?.summary || '').toLowerCase();
  if (text.includes('payment') || text.includes('checkout')) {
    return [
      { id: 's1', name: 'Cart Validate', state: 'idle', fault: null },
      { id: 's2', name: 'Payment Intent', state: 'idle', fault: null },
      { id: 's3', name: 'Webhook Callback', state: 'idle', fault: null },
      { id: 's4', name: 'Order Commit', state: 'idle', fault: null },
    ];
  }
  return [
    { id: 's1', name: 'Request Ingress', state: 'idle', fault: null },
    { id: 's2', name: 'Context & Auth', state: 'idle', fault: null },
    { id: 's3', name: 'Core Mutation', state: 'idle', fault: null },
    { id: 's4', name: 'Notify & Persist', state: 'idle', fault: null },
  ];
}

/**
 * Interactive state-machine & fault-injection sandbox for reproducing edge cases
 * and attaching concrete reproduction traces back to Jira.
 */
export default function FlowSimulator({ selectedNode, onAttachTrace, saving }) {
  const [steps, setSteps] = useState(() => buildInitialSteps(selectedNode));
  const [cursor, setCursor] = useState(0);
  const [newStepName, setNewStepName] = useState('');
  const [faultType, setFaultType] = useState(FAULT_TYPES[0]);
  const [traceLog, setTraceLog] = useState([]);

  useEffect(() => {
    setSteps(buildInitialSteps(selectedNode));
    setCursor(0);
    setTraceLog([`[INIT] Loaded state machine for ${selectedNode?.key || 'issue'}`]);
  }, [selectedNode?.key]);

  const stepForward = () => {
    if (cursor >= steps.length) return;
    const current = steps[cursor];
    const next = steps.map((s, idx) =>
      idx === cursor ? { ...s, state: 'passed', fault: null } : s
    );
    setSteps(next);
    setTraceLog((prev) => [...prev, `[PASS] Step ${cursor + 1}: ${current.name} -> OK`]);
    setCursor(cursor + 1);
  };

  const injectFault = (idx) => {
    const target = steps[idx];
    const next = steps.map((s, i) => {
      if (i < idx) return { ...s, state: 'passed' };
      if (i === idx) return { ...s, state: 'failed', fault: faultType };
      return { ...s, state: 'idle', fault: null };
    });
    setSteps(next);
    setCursor(idx);
    setTraceLog((prev) => [
      ...prev,
      `[FAULT] Injected "${faultType}" at "${target.name}" -> Downstream steps halted!`,
      `[ACTION] Guard needed: idempotency / retry / compensating rollback after "${target.name}".`,
    ]);
  };

  const resetFlow = () => {
    setSteps((prev) => prev.map((s) => ({ ...s, state: 'idle', fault: null })));
    setCursor(0);
    setTraceLog([`[RESET] Ready to simulate ${selectedNode?.key || 'flow'}`]);
  };

  const addStep = () => {
    const trimmed = newStepName.trim();
    if (!trimmed) return;
    setSteps((prev) => [
      ...prev,
      { id: `s-${Date.now()}`, name: trimmed, state: 'idle', fault: null },
    ]);
    setNewStepName('');
  };

  const failedStep = steps.find((s) => s.state === 'failed');

  return (
    <div className="flow-grid">
      <div className="card-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: 14 }}>
            Flow & Fault Simulator — {selectedNode?.key || 'Select a node'}
          </strong>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>
            {selectedNode?.summary || 'Step through the execution path and inject a fault to capture a reproduction trace.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            className="input-dark"
            style={{ width: 155 }}
            value={faultType}
            onChange={(e) => setFaultType(e.target.value)}
          >
            {FAULT_TYPES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" onClick={stepForward} disabled={cursor >= steps.length}>
            Step Forward
          </button>
          <button className="btn" onClick={resetFlow}>
            Reset
          </button>
          <button
            className="btn btn-ok"
            disabled={saving || !selectedNode || selectedNode.isSimulated}
            onClick={() => onAttachTrace(selectedNode.key, traceLog.join('\n'))}
            title={selectedNode?.isSimulated ? 'Select a real Jira issue to attach trace' : ''}
          >
            {saving ? 'Saving…' : 'Attach Trace to Jira'}
          </button>
        </div>
      </div>

      <div className="flow-pipeline">
        {steps.map((step, idx) => (
          <React.Fragment key={step.id}>
            <div
              className={`flow-step ${
                step.state === 'failed'
                  ? 'failed'
                  : step.state === 'passed'
                  ? 'passed'
                  : idx === cursor
                  ? 'active'
                  : ''
              }`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>Step {idx + 1}</span>
                <span
                  className={`pill ${
                    step.state === 'failed'
                      ? 'pill-danger'
                      : step.state === 'passed'
                      ? 'pill-ok'
                      : 'pill-warn'
                  }`}
                >
                  {step.state.toUpperCase()}
                </span>
              </div>
              <strong style={{ fontSize: 13 }}>{step.name}</strong>
              {step.fault ? (
                <span style={{ fontSize: 11, color: '#fda4af' }}>Fault: {step.fault}</span>
              ) : null}
              <button className="btn btn-danger" onClick={() => injectFault(idx)}>
                Inject Fault
              </button>
            </div>
            {idx < steps.length - 1 ? <span className="flow-arrow">→</span> : null}
          </React.Fragment>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="input-dark"
          style={{ maxWidth: 260 }}
          placeholder="Add custom pipeline step (e.g. Refund)…"
          value={newStepName}
          onChange={(e) => setNewStepName(e.target.value)}
        />
        <button className="btn" onClick={addStep}>
          + Add Step
        </button>
      </div>

      <div className="card-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <strong style={{ fontSize: 13 }}>Execution & Reproduction Trace</strong>
          {failedStep ? (
            <span className="pill pill-danger">
              Failed at {failedStep.name} ({failedStep.fault})
            </span>
          ) : null}
        </div>
        <div className="trace-box">{traceLog.join('\n')}</div>
      </div>
    </div>
  );
}
