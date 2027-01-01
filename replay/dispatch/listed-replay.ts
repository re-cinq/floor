// One replay of an agent's result: its pod posts the result and its exit to the sink route, and the floor's loop walks the report.
import type { StationBody } from "@floor/store";
import type { FloorEvent } from "../../packages/store/src/events.js";
import { visitHeaders, type FloorBackend } from "../blobs/floor.js";
import { WalkedRun, type ModelVisit } from "../walked-run.js";
import { approvedAfterChanges, isSilent } from "./listed-facts.js";
import { runEventsOf } from "./run-events.js";
import { stopFacts } from "./stop-facts.js";

const DISPATCH = "station_run.dispatch";
const AGENT_EXITED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };

export interface Given {
  visit: ModelVisit;
  listed: boolean;
  required: boolean;
}

export class ListedReplay {
  private constructor(
    private readonly walked: WalkedRun,
    private readonly given: Given,
  ) {}

  static async open(backend: FloorBackend, given: Given): Promise<ListedReplay> {
    const walked = await WalkedRun.open(backend, { line: "replayed", station: "replayed", stationBody: stationOf(given) });
    const { events } = walked.floor.deps;
    const [dispatch] = await events.claim({ names: [DISPATCH], tags: ["kind:agent"], limit: 1, claimedBy: "cluster-agent" });

    await events.ack(dispatch!.id);

    return new ListedReplay(walked, given);
  }

  async agentEnds(text: string): Promise<void> {
    await this.post({ type: "result", result: text, total_cost_usd: 1.5, num_turns: 3 });
    await this.post(AGENT_EXITED);
    await this.walked.walk();
  }

  cancelRun(): Promise<void> {
    return this.walked.cancel();
  }

  async read() {
    const { visit, listed, required } = this.given;
    const [dispatches, posted, result] = await Promise.all([this.walked.eventsNamed(DISPATCH), this.posted(), this.agentResult()]);

    const walked = await this.walked.facts(visit);

    return {
      ...walked,
      ...lateFacts(visit, walked),
      ...listedStopFacts(walked.run),
      visitDispatch: dispatches.map((event) => [visit, event.ackedAt === null ? "queued" : "acked"]),
      ...eventFacts(visit, posted),
      ...resultFacts(visit, result),
      listsChangesRequested: listed ? ["replayed"] : [],
      resultRequired: required ? ["replayed"] : [],
    };
  }

  private async posted() {
    const { runs, events } = this.walked.floor.deps;
    const visit = await runs.visit(this.walked.visitId);

    return events.listByRun(visit!.runId);
  }

  /** The text of the agent's result as the floor recorded it; none where no agent ended. */
  private async agentResult(): Promise<string | undefined> {
    const record = await this.walked.floor.deps.records.latest(this.walked.visitId, "llm_call");

    return (record?.body as { text: string } | undefined)?.text;
  }

  private async post(body: object): Promise<void> {
    const { visitId, floor } = this.walked;

    await floor.server.inject({ method: "POST", url: `/station-runs/${visitId}/sink`, headers: visitHeaders(visitId), payload: body });
  }
}

/** The one late report of the model is a success on the cancelled run, which a cancel itself writes none of. */
function lateFacts(visit: ModelVisit, { run, visit: visits }: Awaited<ReturnType<WalkedRun["facts"]>>) {
  const [, , state] = run[0]!;
  const [, standing] = visits[0]!;
  const arrived = typeof state === "object" && state.settled === "cancelled" && standing !== "open";

  return { reportedOnSettled: arrived ? [[visit, "cancelled"]] : [], settledReportLeft: arrived ? [] : ["one"] };
}

/** No node of this world can be refused, so a person's cancel is the one stop. */
function listedStopFacts([[, , state]]: Awaited<ReturnType<WalkedRun["facts"]>>["run"]) {
  return stopFacts("one", { outcome: typeof state === "object" ? state.settled : null, reason: null });
}

function eventFacts(visit: ModelVisit, posted: FloorEvent[]) {
  return {
    routingClaimedOpen: posted.filter((event) => event.name === DISPATCH && event.claimedBy !== null).map(() => visit),
    visitAbort: posted.filter((event) => event.name === "station_run.abort").map(() => visit),
    runEvent: runEventsOf(posted),
  };
}

function resultFacts(visit: ModelVisit, result = "") {
  return { agentSilent: isSilent(result) ? [visit] : [], approvedLast: approvedAfterChanges(result) ? [visit] : [] };
}

function stationOf({ listed, required }: Given): StationBody {
  const outcomes = listed ? ["success", "changes_requested"] : ["success"];

  return { kind: "agent", agentDefinition: "drafter", outcomes, resultRequired: required, needs: [], produces: [] };
}
