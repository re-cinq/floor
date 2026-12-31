// One replay of an agent's result: its pod posts the result and its exit to the sink route, and the floor's loop walks the report.
import type { StationBody } from "@floor/store";
import { visitHeaders, type FloorBackend } from "../blobs/floor.js";
import { WalkedRun, type ModelVisit } from "../walked-run.js";
import { isSilent } from "./listed-facts.js";

const HTTP_REFUSED_FROM = 300;
const DISPATCH = "station_run.dispatch";
const AGENT_EXITED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };

export interface Given {
  visit: ModelVisit;
  listed: boolean;
  required: boolean;
}

export class ListedReplay {
  private silent = false;
  private approvedLast = false;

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
    if (await this.post(AGENT_EXITED)) this.silent = isSilent(text);
    await this.walked.walk();
  }

  async approvesLast(text: string): Promise<void> {
    await this.agentEnds(text);
    this.approvedLast = true;
  }

  cancelRun(): Promise<void> {
    return this.walked.cancel();
  }

  async read() {
    const { visit, listed, required } = this.given;
    const dispatches = await this.walked.eventsNamed(DISPATCH);

    return {
      ...(await this.walked.facts(visit)),
      visitDispatch: dispatches.map((event) => [visit, event.ackedAt === null ? "queued" : "acked"]),
      agentSilent: this.silent ? [visit] : [],
      approvedLast: this.approvedLast ? [visit] : [],
      listsChangesRequested: listed ? ["replayed"] : [],
      resultRequired: required ? ["replayed"] : [],
    };
  }

  private async post(body: object): Promise<boolean> {
    const { visitId, floor } = this.walked;
    const { statusCode } = await floor.server.inject({ method: "POST", url: `/station-runs/${visitId}/sink`, headers: visitHeaders(visitId), payload: body });

    return statusCode < HTTP_REFUSED_FROM;
  }
}

function stationOf({ listed, required }: Given): StationBody {
  const outcomes = listed ? ["success", "changes_requested"] : ["success"];

  return { kind: "agent", agentDefinition: "drafter", outcomes, resultRequired: required, needs: [], produces: [] };
}
