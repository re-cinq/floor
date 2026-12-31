import { Refusal, enforce, gitArgNames, isTerminalNode, startEventName } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog } from "./definitions.js";
import { announceSettled, nextTransitionOf, settleInputFor, type AdvancePorts } from "./run-advance.js";
import { aboutRun } from "./run-args.js";
import type { RunStart, StartRunInput } from "./run-shapes.js";
import type { Item, LineArgSpec, LineBody, LineNode, Run } from "./types.js";

/** A run's own schedule, else the schedule of the run that started it; none when neither names one (an unknown starting run included). */
export async function scheduleOfNewRun(input: StartRunInput, startOf: (runId: string) => Promise<RunStart | null>): Promise<string | undefined> {
  if (input.schedule !== undefined) return input.schedule;
  if (!input.startedByRun) return undefined;

  const parentStart = await startOf(input.startedByRun);

  return parentStart?.kind === "schedule" ? parentStart.name : undefined;
}

export interface StartPorts extends AdvancePorts {
  definitions: DefinitionCatalog;
  now: Date;
}

/** Answers the run as the start leaves it: a start at a node that ends the run opens nothing, so the run is settled here, by what the walk says of no visits. */
export async function announceStart(ports: StartPorts, run: Run, { line, entry }: { line: LineBody; entry: LineNode }): Promise<Run> {
  await ports.events.enqueue({ name: "internal.run.started", payload: aboutRun(run), runId: run.id });

  if (!isTerminalNode(line, entry.id)) {
    await ports.events.enqueue({ name: startEventName(entry), payload: { runId: run.id, nodeId: entry.id, iteration: 1 }, runId: run.id });

    return run;
  }

  const transition = await nextTransitionOf(ports.definitions, { run, line, visits: [] });
  const settled = await ports.settle(settleInputFor(run.id, transition, ports.now));

  await announceSettled(ports.events, settled);

  return settled;
}

/** A refusal that carries every problem, so the caller fixes them in one go. */
export class InvalidStart extends Refusal {
  constructor(readonly problems: string[]) {
    super(`invalid start request: ${problems.join("; ")}`);
  }
}

interface StartGiven {
  lineId: string;
  repo: string | null;
  startItems: Record<string, Item>;
}

export function enforceStartArgs(args: Record<string, LineArgSpec>, given: StartGiven): void {
  enforce(given.repo !== null || gitArgNames(args).length === 0, `line "${given.lineId}" has a git argument, so a start must name its repo`);
  const problems = startArgProblems(args, given.startItems);

  if (problems.length > 0) throw new InvalidStart(problems);
}

/** Every way a start falls short of the line's `args`: a declared arg missing, or present as another kind. A start item the line does not declare is not a problem. */
export function startArgProblems(args: Record<string, LineArgSpec>, startItems: Record<string, Item>): string[] {
  return Object.entries(args).flatMap(([name, spec]) => problemsOfArg(name, spec, startItems));
}

function problemsOfArg(name: string, spec: LineArgSpec, startItems: Record<string, Item>): string[] {
  const given = (startItems as Partial<Record<string, Item>>)[name];

  if (!given) return [`startItems.${name}: required by the line, as kind "${spec.kind}"`];
  if (given.kind !== spec.kind) return [`startItems.${name}: the line wants kind "${spec.kind}", got "${given.kind}"`];

  return [];
}
