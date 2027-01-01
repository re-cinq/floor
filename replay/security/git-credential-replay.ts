// One replay of a run whose first visit may ask for a git credential: each step is a request of the pod or a call of the run store followed by the floor's loop.
import type { Deps } from "../../apps/api/src/deps.js";
import { tickDispatcherUntilIdle } from "../../apps/api/src/test-fixtures.js";
import type { StationBody } from "../../packages/store/src/types.js";
import { visitHeaders, type ReplayedFloor } from "../blobs/floor.js";
import { LateReport } from "../agent-pods/walk-facts.js";
import { endingLines } from "../ending/lines.js";
import { REPO, RUN, callOf, openVisitAt, walkFacts } from "../ending/world.js";
import { refusedFacts } from "../dispatch/stop-facts.js";

export type Call = { stationRun: [string, string, number] };

const OUTCOMES = ["success", "failed"];
const HTTP_OK = 200;

const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes: OUTCOMES, needs: [{ name: "repo", kind: "git", access: "write" }], produces: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }] },
  second: { kind: "service", outcomes: OUTCOMES, needs: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }], produces: [] },
};

const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

async function startedRun(deps: Deps): Promise<string> {
  await deps.definitions.put("agent_definition", "drafter", AGENT);
  await Promise.all(Object.entries(STATIONS).map(([name, body]) => deps.definitions.put("station", name, body)));
  await deps.definitions.put("line", "sample", endingLines({ repo: { kind: "git" } }).sample!);
  const { run } = await deps.runs.start({ lineId: "sample", repo: REPO, startItems: { repo: { kind: "git", ref: `${REPO}@main`, by: "start" } } });

  await tickDispatcherUntilIdle(deps);

  return run.id;
}

export class GitCredentialReplay {
  private readonly credentialGiven = new Map<string, Call>();

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly runId: string,
    private readonly tokens: [Call, string][],
    private readonly late: LateReport<Call>,
  ) {}

  static async open(floor: ReplayedFloor, tokens: [Call, string][], settledReportLeft: string[]): Promise<GitCredentialReplay> {
    return new GitCredentialReplay(floor, await startedRun(floor.deps), tokens, new LateReport(settledReportLeft));
  }

  async trade(call: Call): Promise<void> {
    const visitId = await this.visitIdOf(call);
    const response = await this.floor.server.inject({ method: "POST", url: `/station-runs/${visitId}/git-credential`, headers: visitHeaders(visitId), payload: { repo: "re-cinq/floor" } });

    if (response.statusCode !== HTTP_OK) return;
    this.credentialGiven.set(JSON.stringify(call), call);
  }

  async cancel(): Promise<void> {
    const run = await this.floor.deps.runs.get(this.runId);

    if (run!.finishedAt) return;
    await this.floor.deps.runs.cancel(this.runId, "by hand");
    await tickDispatcherUntilIdle(this.floor.deps);
  }

  /** The open visit succeeds with what its node is to produce; on a cancelled run this is the late report. */
  async succeed(): Promise<void> {
    await this.reportOpen("success", PRODUCED);
  }

  /** The open visit fails; on a cancelled run this is the late report too. */
  async fail(): Promise<void> {
    await this.reportOpen("failed", {});
  }

  private async reportOpen(outcome: string, producedBy: typeof PRODUCED): Promise<void> {
    const run = (await this.floor.deps.runs.get(this.runId))!;
    const open = (await this.floor.deps.runs.visits(this.runId)).find((each) => each.report === null);

    if (!open) return;
    await this.report(open.nodeId, outcome, producedBy[open.nodeId]);
    this.late.note(run, { stationRun: [RUN, open.nodeId, open.iteration] });
  }

  async report(nodeId: string, outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const visit = await openVisitAt({ runs: () => this.floor.deps.runs }, this.runId, nodeId);

    if (!visit) return;
    await this.floor.deps.runs.report(visit.id, { outcome, produced });
    await tickDispatcherUntilIdle(this.floor.deps);
  }

  async read() {
    const { run, visit, producedItem } = await walkFacts({ runs: () => this.floor.deps.runs }, this.runId);

    const refused = refusedFacts(RUN, (await this.floor.deps.runs.get(this.runId))!);

    return { ...refused, run, visit, producedItem, visitToken: this.tokens, credentialGiven: [...this.credentialGiven.values()], ...this.late.facts() };
  }

  private async visitIdOf({ stationRun }: Call): Promise<string> {
    const [, nodeId, iteration] = stationRun;
    const visits = await this.floor.deps.runs.visits(this.runId);

    return visits.find((visit) => callOf(visit).stationRun.join() === [RUN, nodeId, iteration].join())!.id;
  }
}
