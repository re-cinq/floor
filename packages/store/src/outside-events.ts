// Events from outside the walk (docs/assembly_run_storage.md, "Starting a run", "An event may answer for a person"): they start lines that declare them, and answer nodes that wait on them.
import type { RunStore } from "./assembly-run-store.js";
import type { EventQueue } from "./events.js";
import type { StartResult } from "./run-shapes.js";
import type { DefinitionRow, DefinitionCatalog } from "./definitions.js";
import { repoFrom, startItemsFrom } from "./event-match.js";
import { Refusal, answersOf, enforce, startsOn, type Payload } from "@re-cinq/floor-assembly-lines";
import { scheduleOfTick } from "./schedules.js";
import { versionOfRun } from "./line-of-run.js";
import type { LineBody, Run, Visit } from "./types.js";

export type RunRef = { runId: string } | { subjectKey: string; repo: string | null };

export interface OutsideEvent {
  /** The queued event's id, when it came off the queue: the visit it answers is written back onto it. */
  id?: string;
  name: string;
  payload: Payload;
}

export interface OutsideEventsDeps {
  runs: RunStore;
  definitions: DefinitionCatalog;
  events: EventQueue;
}

export class OutsideEvents {
  constructor(private readonly deps: OutsideEventsDeps) {}

  /** The run an event acts on: by id, or the open run holding that subject on that repo, or among the runs that have no repo when it is null. */
  async runFor(ref: RunRef): Promise<Run | null> {
    if ("runId" in ref) return this.deps.runs.get(ref.runId);

    return this.deps.runs.openRunBySubject(ref.repo, ref.subjectKey);
  }

  /** Starts every line declaring this event. A line that cannot start does not stop the others; what went wrong is thrown once they have all had their turn. */
  async startLines(event: OutsideEvent): Promise<StartResult[]> {
    const lines = await this.deps.definitions.linesStartedBy<LineBody>(event.name);
    const started: StartResult[] = [];
    const refused: string[] = [];

    for (const line of lines.filter((candidate) => isStartedBy(candidate, event))) {
      try {
        started.push(await this.startOne(line, event));
      } catch (error) {
        refused.push(refusalOf(line.id, error));
      }
    }

    if (refused.length > 0) throw new Refusal(refused.join("; "));

    return started;
  }

  private async startOne(line: DefinitionRow<LineBody>, event: OutsideEvent): Promise<StartResult> {
    const startItems = startItemsFrom(line.body, event.name, event.payload);

    return this.deps.runs.start({
      lineId: line.id,
      repo: repoFrom(startItems, event.payload),
      startItems,
      schedule: scheduleOfTick(event.name) ?? undefined,
      startedByRun: runOfInternal(event) ?? undefined,
    });
  }

  /** Writes the report on each waiting node this event answers for, in this run. */
  async answer(run: Run, event: OutsideEvent): Promise<Visit[]> {
    const line = await versionOfRun(this.deps.definitions, run);

    enforce(line, `line "${run.lineId}"@${run.lineHash} is gone`);
    const answers = answersOf(line.body, event.name, event.payload);
    const visits = await this.deps.runs.visits(run.id);
    const reported: Visit[] = [];

    for (const given of answers) {
      const openVisit = openVisitOf(visits, given.nodeId, reported);

      if (!openVisit) continue;
      reported.push(await this.deps.runs.report(openVisit.id, { outcome: given.outcome }, `event:${event.name}`));
      await this.noteAnswered(event, openVisit.id);
    }

    return reported;
  }

  private async noteAnswered(event: OutsideEvent, visitId: string): Promise<void> {
    if (event.id === undefined) return;

    await this.deps.events.noteAnswered(event.id, visitId);
  }
}

// The visits were read before any answer was written, so the ones this call already reported still look open in them.
function openVisitOf(visits: Visit[], nodeId: string, alreadyReported: Visit[]): Visit | undefined {
  const reportedIds = new Set(alreadyReported.map((visit) => visit.id));

  return visits.find((visit) => visit.nodeId === nodeId && visit.report === null && !reportedIds.has(visit.id));
}

// A line never starts on an internal event of its own runs: its own settling would start it again, forever.
function isStartedBy(line: DefinitionRow<LineBody>, event: OutsideEvent): boolean {
  const ownInternal = event.name.startsWith("internal.") && event.payload.lineId === line.id;

  return !ownInternal && startsOn(line.body, event.name, event.payload);
}

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The run an internal event is about is the run that starts whatever line starts on it. Only the floor writes an internal event, so the run it names is not a caller's to choose.
function runOfInternal(event: OutsideEvent): string | null {
  const runId = event.payload.runId;

  return event.name.startsWith("internal.") && typeof runId === "string" && RUN_ID.test(runId) ? runId : null;
}

function refusalOf(lineId: string, error: unknown): string {
  if (!(error instanceof Refusal)) throw error;

  return `line "${lineId}": ${error.message}`;
}
