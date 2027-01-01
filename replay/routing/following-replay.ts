// One replay of a run that other lines follow once it settles, and what the store holds of it said as facts.
import type { LineBody, Run } from "../../packages/store/src/types.js";
import { stopFacts } from "../dispatch/stop-facts.js";
import { queueFacts } from "../ending/queue-facts.js";
import { REPO, RUN, openVisitAt, putLines, reportOnOpenRun, runLoop, walkFacts, type Harness } from "../ending/world.js";

type Call = { stationRun: [string, string, number] };

export class FollowingReplay {
  private readonly claimedOpen: Call[] = [];

  private constructor(private readonly harness: Harness, private readonly runId: string) {}

  static async open(harness: Harness, lines: Record<string, LineBody>): Promise<FollowingReplay> {
    await harness.reset();
    await putLines(harness, lines);
    const { run } = await harness.runs().start({ lineId: "sample", repo: REPO, startItems: {} });

    await runLoop(harness);
    await reportOnOpenRun(harness, run.id, "first", "success");

    return new FollowingReplay(harness, run.id);
  }

  async reportSecond(outcome: string): Promise<void> {
    const [run, visit] = await Promise.all([this.harness.runs().get(this.runId), openVisitAt(this.harness, this.runId, "second")]);

    if (run!.finishedAt || !visit) return;
    await this.harness.runs().report(visit.id, { outcome });
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "by hand");
  }

  async follow(lineId: string, line: LineBody): Promise<void> {
    await this.harness.definitions().put("line", lineId, line);
    await runLoop(this.harness);
  }

  async claimDispatch(call: Call): Promise<void> {
    const [, nodeId] = call.stationRun;
    const [visits, events] = await Promise.all([this.harness.runs().visits(this.runId), this.harness.events().listByRun(this.runId)]);
    const visit = visits.find((candidate) => candidate.nodeId === nodeId)!;
    const waiting = events.find((event) => event.name === "station_run.dispatch" && (event.payload as { visitId: string }).visitId === visit.id);

    if (!waiting || waiting.claimedAt !== null) return;
    const taken = await this.harness.events().claim({ names: [waiting.name], tags: waiting.tags, limit: 1, claimedBy: "the-worker" });

    if (taken.length > 0 && visit.report === null) this.claimedOpen.push(call);
  }

  async read() {
    const { harness, runId } = this;
    const [walk, queue, run, followers, alerts] = await Promise.all([walkFacts(harness, runId), queueFacts(harness, runId), harness.runs().get(runId), this.startsOf("follower"), this.startsOf("alert")]);
    const claimed = queue.visitDispatch.filter(([, standing]) => standing === "claimed");

    return {
      ...walk,
      ...queue,
      ...stopFacts(RUN, run!),
      routingClaimedOpen: this.claimedOpen,
      routingExtraLeft: claimed.length + followers.length + alerts.length === 0 ? [true] : [],
      routingFollowerStarted: followers.map(({ about, settledAs }) => [about, settledAs]),
      routingAlertStarted: alerts.map(({ about }) => about),
    };
  }

  private async startsOf(lineId: string) {
    const { items: listed } = await this.harness.runs().list({ lineId }, { limit: 10 });

    return listed.map((run) => this.startOf(run));
  }

  private startOf({ startItems }: Run) {
    const { about, settledAs } = startItems;

    return { about: about!.ref === this.runId ? RUN : "unexpected", settledAs: settledAs!.ref };
  }
}
