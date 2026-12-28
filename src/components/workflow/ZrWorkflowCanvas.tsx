import { useId, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";

export interface CanvasWorkflowStatus {
  id: string;
  name: string;
  category: string;
  color: string;
  sort_order: number;
  is_initial: boolean;
  retired: boolean;
}

export interface CanvasWorkflowTransition {
  id: string;
  from_status_id: string | null;
  to_status_id: string;
}

interface ZrWorkflowCanvasProps {
  statuses: CanvasWorkflowStatus[];
  transitions: CanvasWorkflowTransition[];
  selectedStatusId: string | null;
  onSelectStatus: (id: string) => void;
}

const NODE_W = 164;
const NODE_H = 76;
const COLS = 3;
const START_X = 36;
const COL_STEP = 236;
const START_Y = 74;
const ROW_STEP = 178;

function getStageSubtitle(status: CanvasWorkflowStatus, index: number, total: number): string {
  if (status.retired) return "Retired stage";
  if (status.is_initial || index === 0) return "Entry stage";
  if (status.category === "done" || index === total - 1) return "Completion stage";
  return "Transition stage";
}

function getDotClass(status: CanvasWorkflowStatus): string {
  if (status.category === "done") return "zr-flow-dot end";
  if (status.category === "in_progress") return "zr-flow-dot active";
  return "zr-flow-dot";
}

export function ZrWorkflowCanvas({
  statuses,
  transitions,
  selectedStatusId,
  onSelectStatus,
}: ZrWorkflowCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const uid = useId().replace(/:/g, "");
  const arrowId = `zr-wf-arrow-${uid}`;
  const orangeArrowId = `zr-wf-arrow-orange-${uid}`;

  // Snake layout (3 nodes per row, matching Ziel_One_Admin_Redesign.html workflowPage())
  const layout = useMemo(() => {
    const coords = statuses.map((_, i) => {
      const row = Math.floor(i / COLS);
      const colInRow = i % COLS;
      const isReversed = row % 2 === 1;
      const col = isReversed ? COLS - 1 - colInRow : colInRow;
      return {
        x: START_X + col * COL_STEP,
        y: START_Y + row * ROW_STEP,
        row,
        col,
      };
    });

    const rows = Math.max(1, Math.ceil(statuses.length / COLS));
    const width = Math.max(760, START_X * 2 + (COLS - 1) * COL_STEP + NODE_W + 24);
    const height = Math.max(390, START_Y + (rows - 1) * ROW_STEP + NODE_H + 84);

    return { coords, width, height };
  }, [statuses]);

  // Build SVG edges from real workflow_transitions
  const renderedEdges = useMemo(() => {
    const idxById = new Map(statuses.map((s, i) => [s.id, i]));
    const seen = new Set<string>();
    const edges: Array<{
      key: string;
      d: string;
      isRework: boolean;
      label?: { x: number; y: number; text: string; anchor?: "start" | "middle" | "end" };
    }> = [];

    let reworkOffset = 0;

    for (const tr of transitions) {
      if (!tr.from_status_id) continue;
      const fromIdx = idxById.get(tr.from_status_id);
      const toIdx = idxById.get(tr.to_status_id);
      if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) {
        continue;
      }
      const pairKey = `${fromIdx}->${toIdx}`;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);

      const from = layout.coords[fromIdx];
      const to = layout.coords[toIdx];
      const isRework = toIdx < fromIdx;

      if (!isRework && toIdx === fromIdx + 1) {
        // Adjacent forward transition (matches HTML Move / Review / Approve connectors)
        if (from.y === to.y && to.x > from.x) {
          edges.push({
            key: pairKey,
            d: `M ${from.x + NODE_W} ${from.y + NODE_H / 2} H ${to.x}`,
            isRework: false,
            label: {
              x: from.x + NODE_W + (to.x - (from.x + NODE_W)) / 2,
              y: from.y + NODE_H / 2 - 9,
              text: "Move",
              anchor: "middle",
            },
          });
        } else if (from.y === to.y && to.x < from.x) {
          edges.push({
            key: pairKey,
            d: `M ${from.x} ${from.y + NODE_H / 2} H ${to.x + NODE_W}`,
            isRework: false,
            label: {
              x: to.x + NODE_W + (from.x - (to.x + NODE_W)) / 2,
              y: from.y + NODE_H / 2 - 9,
              text: "Approve",
              anchor: "middle",
            },
          });
        } else {
          // Row turn-down
          edges.push({
            key: pairKey,
            d: `M ${from.x + NODE_W / 2} ${from.y + NODE_H} V ${to.y}`,
            isRework: false,
            label: {
              x: from.x + NODE_W / 2 + 10,
              y: from.y + NODE_H + (to.y - (from.y + NODE_H)) / 2 + 3,
              text: "Review",
              anchor: "start",
            },
          });
        }
      } else if (isRework) {
        // Backward rework curve in dashed brand orange
        const offset = reworkOffset * 16;
        reworkOffset += 1;

        if (from.row !== to.row && from.col === to.col) {
          const sx = from.x + NODE_W - 14;
          const sy = from.y;
          const tx = to.x + NODE_W - 14;
          const ty = to.y + NODE_H;
          const cx = Math.max(sx, tx) + 56 + offset;
          edges.push({
            key: pairKey,
            d: `M ${sx} ${sy} C ${cx} ${sy - 32} ${cx} ${ty + 32} ${tx} ${ty}`,
            isRework: true,
            label:
              reworkOffset === 1
                ? {
                    x: cx - 4,
                    y: (sy + ty) / 2 + 4,
                    text: "Rework",
                    anchor: "end",
                  }
                : undefined,
          });
        } else {
          const sx = from.x + NODE_W / 2;
          const sy = from.y + NODE_H;
          const tx = to.x + NODE_W / 2;
          const ty = to.y + NODE_H;
          const arcY = Math.max(sy, ty) + 34 + offset;
          edges.push({
            key: pairKey,
            d: `M ${sx} ${sy} Q ${(sx + tx) / 2} ${arcY} ${tx} ${ty}`,
            isRework: true,
            label:
              reworkOffset === 1
                ? {
                    x: (sx + tx) / 2,
                    y: arcY - 6,
                    text: "Rework",
                    anchor: "middle",
                  }
                : undefined,
          });
        }
      } else {
        // Forward skip transition (arched cleanly above)
        const sx = from.x + NODE_W / 2;
        const sy = from.y;
        const tx = to.x + NODE_W / 2;
        const ty = to.y;
        const arcY = Math.min(sy, ty) - 42;
        edges.push({
          key: pairKey,
          d: `M ${sx} ${sy} Q ${(sx + tx) / 2} ${arcY} ${tx} ${ty}`,
          isRework: false,
        });
      }
    }

    return edges;
  }, [statuses, transitions, layout]);

  const handleZoom = (delta: number) => {
    setZoom((prev) =>
      Math.round(Math.max(0.5, Math.min(1.4, prev + delta)) * 10) / 10
    );
  };

  const handleFit = () => {
    const w = containerRef.current?.clientWidth || layout.width;
    const next = Math.min(1, Math.max(0.55, Math.floor((w / layout.width) * 100) / 100));
    setZoom(next);
  };

  if (statuses.length === 0) {
    return (
      <div className="zr-flow-canvas flex items-center justify-center p-8 text-center">
        <div>
          <p className="text-[13px] font-semibold text-[#222225]">
            No stages configured yet
          </p>
          <p className="text-[12px] text-[#737579] mt-1">
            Click &ldquo;Add stage&rdquo; above to place your first stage on the canvas.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <div ref={containerRef} className="zr-flow-canvas">
        <div
          className="zr-flow-inner"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `scale(${zoom})`,
          }}
        >
          <svg
            className="zr-flow-svg"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={layout.width}
            height={layout.height}
            aria-hidden="true"
          >
            <defs>
              <marker
                id={arrowId}
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path d="M0 0L8 4L0 8z" fill="#a6a6ad" />
              </marker>
              <marker
                id={orangeArrowId}
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path d="M0 0L8 4L0 8z" fill="#ec581f" />
              </marker>
            </defs>

            {renderedEdges.map((edge) => (
              <g key={edge.key}>
                <path
                  d={edge.d}
                  fill="none"
                  stroke={edge.isRework ? "#ec581f" : "#a6a6ad"}
                  strokeWidth={edge.isRework ? 1.6 : 1.7}
                  strokeDasharray={edge.isRework ? "5 4" : undefined}
                  markerEnd={`url(#${edge.isRework ? orangeArrowId : arrowId})`}
                />
                {edge.label && (
                  <text
                    x={edge.label.x}
                    y={edge.label.y}
                    fontSize="10"
                    fill={edge.isRework ? "#ad4e25" : "#777a84"}
                    textAnchor={edge.label.anchor || "start"}
                  >
                    {edge.label.text}
                  </text>
                )}
              </g>
            ))}
          </svg>

          {statuses.map((status, index) => {
            const pos = layout.coords[index];
            const isSelected = status.id === selectedStatusId;
            return (
              <button
                key={status.id}
                type="button"
                className={`zr-flow-node ${isSelected ? "selected" : ""} ${
                  status.retired ? "retired" : ""
                }`}
                style={{ left: pos.x, top: pos.y }}
                onClick={() => onSelectStatus(status.id)}
              >
                <span className="zr-flow-port" />
                <span className="zr-flow-port right" />
                <div className="flex items-center gap-2 min-w-0">
                  <span className={getDotClass(status)} />
                  <strong
                    className={`zr-flow-node-title truncate ${
                      status.retired ? "line-through" : ""
                    }`}
                    title={status.name}
                  >
                    {status.name}
                  </strong>
                </div>
                <span className="zr-flow-node-sub truncate">
                  {getStageSubtitle(status, index, statuses.length)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-right Zoom & Fit Tools — Exact HTML .flow-tools */}
      <div className="zr-flow-tools-abs">
        <button
          type="button"
          className="zr-icon-btn"
          style={{ width: 28, height: 28 }}
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => handleZoom(-0.1)}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="text-[11px] font-medium text-[#5c5f66] px-1.5 tabular-nums select-none">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="zr-icon-btn"
          style={{ width: 28, height: 28 }}
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => handleZoom(0.1)}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className="zr-icon-btn"
          style={{ width: 28, height: 28 }}
          title="Fit to screen"
          aria-label="Fit to screen"
          onClick={handleFit}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
