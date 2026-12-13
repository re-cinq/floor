// Scores a finished cell with the acceptance tests of its task's `reference_sha`, which the agent never saw.
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { acceptanceSchema, type CellResult } from "../../protocol.js";
import { baselineOf, runOnCopyOf, type BaselineInput } from "./baseline.js";
import { cellCheckoutFolderOf } from "./cell-checkout.js";
import { baselineInputOf, type ExperimentPlace } from "./experiment-place.js";

type Acceptance = NonNullable<CellResult["acceptance"]>;
/** What the acceptance tests said, or why they could not run; neither for a cell with none, or while they run. */
export type AcceptanceScore = Pick<CellResult, "acceptance" | "acceptance_error">;

export interface CellPlace extends ExperimentPlace {
  version: string;
  /** The cell's results folder, where `cell.json` is. */
  resultFolder: string;
}

/** The scores being made, and those that failed, by results folder: each cell is tried once until Studio restarts. */
const tried = new Map<string, AcceptanceScore>();
let queue: Promise<unknown> = Promise.resolve();

/** Runs the cell's acceptance tests and writes `acceptance.json` beside `cell.json`. It never rejects: a failure comes back as `acceptance_error`. */
export async function acceptanceScoreOf(cell: CellResult, place: CellPlace): Promise<AcceptanceScore> {
  const input = inputOf(cell, place);

  tried.delete(place.resultFolder);
  if (input === undefined) return {};
  tried.set(place.resultFolder, {});

  try {
    const acceptance = await acceptanceOf(input, cell, place);

    tried.delete(place.resultFolder);

    return { acceptance };
  } catch (error) {
    const failed = { acceptance_error: (error as Error).message.trim() };

    tried.set(place.resultFolder, failed);

    return failed;
  }
}

/** The score on disk, or the failure this Studio met. */
export function storedAcceptanceScoreOf(resultFolder: string): AcceptanceScore {
  const acceptance = storedAcceptanceOf(resultFolder);

  return acceptance ? { acceptance } : (tried.get(resultFolder) ?? {});
}

/** Scores, one after the other, a done cell that Studio stopped before scoring, and hands over its score. A cell whose checkout is gone stays as it is. */
export function scoreLater(cell: CellResult, place: CellPlace, onScored: (score: AcceptanceScore) => void): void {
  const { resultFolder } = place;

  if (isTried(resultFolder) || !isScorable(cell, place)) return;
  tried.set(resultFolder, {});
  queue = queue.then(() => acceptanceScoreOf(cell, place)).then(onScored);
}

function isTried(resultFolder: string): boolean {
  return tried.has(resultFolder) || storedAcceptanceOf(resultFolder) !== undefined;
}

function isScorable(cell: CellResult, place: CellPlace): boolean {
  return inputOf(cell, place) !== undefined && existsSync(checkoutOf(cell, place));
}

function storedAcceptanceOf(folder: string): Acceptance | undefined {
  try {
    return acceptanceSchema.safeParse(JSON.parse(readFileSync(join(folder, "acceptance.json"), "utf8"))).data;
  } catch {
    return undefined;
  }
}

function inputOf(cell: CellResult, place: CellPlace): BaselineInput | undefined {
  const { tasks } = place.experiment;
  const task = tasks.find(({ id }) => id === cell.task);

  return cell.state === "done" && task ? baselineInputOf(place, task) : undefined;
}

function checkoutOf({ task, arm, replicate }: CellResult, { root, experiment, version }: CellPlace): string {
  return cellCheckoutFolderOf({ root, experiment: experiment.id, version, task, arm, replicate });
}

async function acceptanceOf(input: BaselineInput, cell: CellResult, place: CellPlace): Promise<Acceptance> {
  const { red } = await baselineOf(input);
  const checkout = checkoutOf(cell, place);
  const run = await runOnCopyOf(checkout, `${checkout}.score`, input);
  const acceptance: Acceptance = { red_on_base: red, green_after: run.passed, passed: red && run.passed, tail: run.tail, timed_out: run.timedOut };

  await writeFile(join(place.resultFolder, "acceptance.json"), `${JSON.stringify(acceptance, null, 2)}\n`);

  return acceptance;
}
