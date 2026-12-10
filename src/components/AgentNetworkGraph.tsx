import React from 'react';
import type { AgentRole, SafetyVerdict } from '../types/domain.ts';

interface AgentNetworkGraphProps {
  thinkingRole: AgentRole | null;
  completedRoles: Set<AgentRole>;
  safetyVerdict?: SafetyVerdict;
  hasConflictLoop?: boolean;
}

const NODES: { role: AgentRole; num: string; label: string; x: number; color: string }[] = [
  { role: 'HAZARD', num: '01', label: 'Hazard', x: 38, color: '#e8554e' },
  { role: 'INVENTORY', num: '02', label: 'Stock', x: 112, color: '#e6b835' },
  { role: 'ROUTE', num: '03', label: 'Route', x: 186, color: '#0b2cf2' },
  { role: 'COORDINATOR', num: '04', label: 'Coord', x: 260, color: '#2f8f53' },
];

/**
 * Grand Prize Differentiator: Live Animated 4-Agent Network Graph.
 * Strictly renders the 4 specialised AI agents with live pulsing directional links
 * and conflict-resolution loop indicator when rerouting or Safety Governor flags a check.
 */
export const AgentNetworkGraph: React.FC<AgentNetworkGraphProps> = React.memo(
  ({ thinkingRole, completedRoles, safetyVerdict, hasConflictLoop }) => {
    const activeIdx = thinkingRole ? NODES.findIndex((n) => n.role === thinkingRole) : -1;

    return (
      <div className="px-3 py-1 border-b border-black/6 bg-white/50 shrink-0">
        <div className="flex items-center justify-between text-[8.5px] font-mono-num text-[#5c636a] mb-0.5">
          <span>4-AGENT MESH TOPOLOGY</span>
          <span
            className={`px-1.5 py-0.5 rounded-full font-semibold ${
              safetyVerdict === 'BLOCKED'
                ? 'bg-red-100 text-red-700'
                : safetyVerdict === 'REQUIRES_FIELD_CONFIRMATION' || safetyVerdict === 'PASS_WITH_WARNINGS'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {thinkingRole
              ? `ACTIVE: ${thinkingRole}`
              : safetyVerdict
                ? `GUARD: ${safetyVerdict.replace(/_/g, ' ')}`
                : 'GUARD READY'}
          </span>
        </div>

        <svg
          viewBox="0 0 298 48"
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-[40px] overflow-hidden"
          role="img"
          aria-label="Live 4-agent coordination network graph"
        >
          {/* Optional conflict-resolution feedback loop arc (Route -> Inventory) */}
          {hasConflictLoop && (
            <path
              d="M 186 10 Q 149 -2 112 10"
              fill="none"
              stroke="#e8554e"
              strokeWidth="1.4"
              strokeDasharray="3 3"
            />
          )}

          {/* Directional Edges between the 4 Agents */}
          {[0, 1, 2].map((i) => {
            const x1 = NODES[i].x + 14;
            const x2 = NODES[i + 1].x - 14;
            const isFlowing = activeIdx === i || activeIdx === i + 1;
            const isDone = completedRoles.has(NODES[i].role);
            return (
              <g key={`edge-${i}`}>
                <line
                  x1={x1}
                  y1={19}
                  x2={x2}
                  y2={19}
                  stroke={isFlowing ? '#0b2cf2' : isDone ? '#42b862' : 'rgba(20,22,25,0.18)'}
                  strokeWidth={isFlowing ? '2.4' : '1.6'}
                  strokeDasharray={isFlowing ? '4 3' : undefined}
                />
                {isFlowing && (
                  <circle r="3" cy="19" fill="#0b2cf2">
                    <animate
                      attributeName="cx"
                      from={x1}
                      to={x2}
                      dur="0.75s"
                      repeatCount="indefinite"
                    />
                  </circle>
                )}
              </g>
            );
          })}

          {/* 4 Agent Nodes */}
          {NODES.map((node) => {
            const isThinking = thinkingRole === node.role;
            const isDone = completedRoles.has(node.role);
            return (
              <g key={node.role} transform={`translate(${node.x}, 19)`}>
                {isThinking && (
                  <circle r="16" fill="none" stroke={node.color} strokeWidth="2" opacity="0.45">
                    <animate attributeName="r" values="12;17;12" dur="1.1s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.7;0.1;0.7" dur="1.1s" repeatCount="indefinite" />
                  </circle>
                )}
                <circle
                  r="12"
                  fill={isThinking ? node.color : isDone ? '#141618' : '#ffffff'}
                  stroke={node.color}
                  strokeWidth="2"
                />
                <text
                  y="3"
                  textAnchor="middle"
                  fill={isThinking || isDone ? '#ffffff' : '#141619'}
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {node.num}
                </text>
                <text
                  y="23"
                  textAnchor="middle"
                  fill="#4b5258"
                  fontSize="8"
                  fontWeight="600"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  },
);

AgentNetworkGraph.displayName = 'AgentNetworkGraph';
