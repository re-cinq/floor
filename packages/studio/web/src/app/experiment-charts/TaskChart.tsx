import type { CellResult } from "@protocol";

const SQUARE = 56;
const GAP = 6;
const MARGIN = { left: 90, top: 28, right: 12, bottom: 12 };
const HALF = 2;
const SHARE_DROP = 4;
const ERROR_DROP = 16;
const FLOOR_OPACITY = 0.15;

/** A grid of task by arm; each square reads `working/cells` and is coloured by that share, with its error cells counted under it. */
export default function TaskChart({ arms, cells, colours }: { arms: readonly string[]; cells: readonly CellResult[]; colours: Record<string, string> }) {
  const tasks = [...new Set(cells.map((cell) => cell.task))];
  const step = SQUARE + GAP;
  const width = MARGIN.left + arms.length * step + MARGIN.right;
  const height = MARGIN.top + tasks.length * step + MARGIN.bottom;

  return (
    <section>
      <h3>Results per task</h3>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label="Results per task: for each task and arm, how many cells worked out of all its cells, coloured by that share">
        {arms.map((arm, column) => (
          <text key={arm} x={MARGIN.left + column * step + SQUARE / HALF} y={MARGIN.top - GAP} textAnchor="middle" fontSize="10" fill="currentColor">{arm}</text>
        ))}
        {tasks.map((task, row) => (
          <g key={task}>
            <text x={MARGIN.left - GAP} y={MARGIN.top + row * step + SQUARE / HALF} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="currentColor">{task}</text>
            {arms.map((arm, column) => (
              <Square key={arm} task={task} arm={arm} cells={cells} colour={colours[arm] ?? "currentColor"} corner={{ left: MARGIN.left + column * step, top: MARGIN.top + row * step }} />
            ))}
          </g>
        ))}
      </svg>
    </section>
  );
}

function Square({ task, arm, cells, colour, corner }: { task: string; arm: string; cells: readonly CellResult[]; colour: string; corner: { left: number; top: number } }) {
  const own = cells.filter((cell) => cell.task === task && cell.arm === arm);
  const working = own.filter((cell) => cell.state === "done" && cell.outcome_matches !== false).length;
  const errors = own.filter((cell) => cell.state === "error").length;
  const share = own.length === 0 ? 0 : working / own.length;
  const centre = corner.left + SQUARE / HALF;
  const middle = corner.top + SQUARE / HALF;

  return (
    <g>
      <rect x={corner.left} y={corner.top} width={SQUARE} height={SQUARE} rx={4} fill={colour} fillOpacity={FLOOR_OPACITY + (1 - FLOOR_OPACITY) * share}>
        <title>{`${task}, ${arm}: ${working}/${own.length} working`}</title>
      </rect>
      <text x={centre} y={middle + SHARE_DROP} textAnchor="middle" fontSize="12" fill="currentColor">{`${working}/${own.length}`}</text>
      {errors > 0 && <text x={centre} y={middle + ERROR_DROP + SHARE_DROP} textAnchor="middle" fontSize="9" fill="currentColor">{`${errors} ${errors === 1 ? "error" : "errors"}`}</text>}
    </g>
  );
}
