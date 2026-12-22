import React, { useState, useRef } from 'react';

/**
 * Interactive SVG + HTML5 node-and-wire graph with drag, dependency wiring,
 * and animated blast-radius ripple simulation.
 */
export default function RippleCanvas({
  nodes,
  edges,
  selectedKey,
  onSelectNode,
  onMoveNode,
  onCreateEdge,
  simOriginKey,
  impactedKeys,
  onTriggerRipple,
  onClearRipple,
}) {
  const [wireSource, setWireSource] = useState(null);
  const draggingRef = useRef(null);
  const wrapRef = useRef(null);

  const handleMouseDown = (e, node) => {
    if (wireSource) {
      if (wireSource !== node.key) {
        onCreateEdge(wireSource, node.key);
      }
      setWireSource(null);
      return;
    }
    onSelectNode(node.key);
    const rect = wrapRef.current?.getBoundingClientRect();
    draggingRef.current = {
      key: node.key,
      offsetX: e.clientX - (rect?.left || 0) - node.x,
      offsetY: e.clientY - (rect?.top || 0) - node.y,
    };
  };

  const handleMouseMove = (e) => {
    if (!draggingRef.current || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const x = Math.max(12, Math.min(rect.width - 224, e.clientX - rect.left - draggingRef.current.offsetX));
    const y = Math.max(48, Math.min(rect.height - 110, e.clientY - rect.top - draggingRef.current.offsetY));
    onMoveNode(draggingRef.current.key, x, y);
  };

  const handleMouseUp = () => {
    draggingRef.current = null;
  };

  const nodeMap = Object.fromEntries(nodes.map((n) => [n.key, n]));

  return (
    <div
      ref={wrapRef}
      className="canvas-wrap"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <div
        style={{
          position: 'absolute',
          top: 10,
          left: 12,
          right: 12,
          zIndex: 5,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 8, pointerEvents: 'auto' }}>
          <button
            className={`btn ${wireSource ? 'btn-primary' : ''}`}
            onClick={() => setWireSource(wireSource ? null : selectedKey)}
            disabled={!selectedKey}
          >
            {wireSource
              ? `Click target node to link from ${wireSource}… (Cancel)`
              : `Wire Dependency from ${selectedKey || 'Node'}`}
          </button>
          {selectedKey ? (
            <button className="btn btn-danger" onClick={() => onTriggerRipple(selectedKey)}>
              Simulate Failure Ripple ({selectedKey})
            </button>
          ) : null}
          {simOriginKey ? (
            <button className="btn" onClick={onClearRipple}>
              Clear Ripple
            </button>
          ) : null}
        </div>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>
          Drag nodes to arrange · Click to inspect
        </span>
      </div>

      <svg className="canvas-svg">
        <defs>
          <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill="#64748b" />
          </marker>
          <marker id="arrow-hot" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill="#f59e0b" />
          </marker>
        </defs>
        {edges.map((edge, idx) => {
          const from = nodeMap[edge.from];
          const to = nodeMap[edge.to];
          if (!from || !to) return null;
          const x1 = from.x + 105;
          const y1 = from.y + 46;
          const x2 = to.x + 105;
          const y2 = to.y + 46;
          const isHot =
            simOriginKey &&
            (edge.from === simOriginKey || impactedKeys.includes(edge.from)) &&
            impactedKeys.includes(edge.to);
          return (
            <g key={`${edge.from}-${edge.to}-${idx}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isHot ? '#f59e0b' : '#475569'}
                strokeWidth={isHot ? 3 : 2}
                strokeDasharray={isHot ? '6 4' : undefined}
                markerEnd={isHot ? 'url(#arrow-hot)' : 'url(#arrow)'}
              />
            </g>
          );
        })}
      </svg>

      {nodes.map((node) => {
        const isOrigin = simOriginKey === node.key;
        const isHit = impactedKeys.includes(node.key);
        const isSelected = selectedKey === node.key;
        const pillClass =
          node.risk === 'HIGH'
            ? 'pill-danger'
            : node.risk === 'MEDIUM'
            ? 'pill-warn'
            : 'pill-ok';

        return (
          <div
            key={node.key}
            className={`graph-node ${isSelected ? 'selected' : ''} ${
              isOrigin ? 'ripple-origin' : isHit ? 'ripple-hit' : ''
            }`}
            style={{ left: node.x, top: node.y }}
            onMouseDown={(e) => handleMouseDown(e, node)}
          >
            <div className="node-header">
              <span className="node-key">{node.key}</span>
              <span className={`pill ${pillClass}`}>{node.status}</span>
            </div>
            <div className="node-title">{node.summary}</div>
            <div className="node-meta">
              {node.assignee || 'Unassigned'} · {node.type}
              {node.isSimulated ? ' · Sandbox' : ''}
            </div>
          </div>
        );
      })}
    </div>
  );
}
