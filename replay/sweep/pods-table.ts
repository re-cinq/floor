// From each rule of pods.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { podFacts } from "./pods-facts.js";
import { PodsWorld } from "./pods-world.js";

const holds = (fact: unknown[] = []): boolean => fact.length > 0;

export function podsTable(backend: FloorBackend) {
  let world: PodsWorld | undefined;

  const start = async (visit: [unknown, string][], sweepRestartLeft?: unknown[], settledReportLeft?: string[], sweepAgentEnded?: unknown[]) => {
    await world?.stop();
    world = await PodsWorld.open(backend, { restartLeft: holds(sweepRestartLeft), settledReportLeft: settledReportLeft ?? [] });
    if (visit[0]![1] === "succeeded") await world.report("success", { draft: "text" });
    if (holds(sweepAgentEnded)) world.endPod();
  };

  return {
    read: () => podFacts(world!),
    close: async () => world?.stop(),
    table: { start, ...podSteps(() => world!), ...runSteps(() => world!) },
  };
}

function podSteps(world: () => PodsWorld) {
  const checks = () => world().checkEnded();
  const ends = async () => world().endPod();
  const removes = () => world().removeAbandoned();
  const restarts = () => world().restart();

  return {
    "sweep-agent-ends-without-report": ends,
    "sweep-cluster-agent-fails-ended-visit": checks,
    "sweep-ended-post-is-refused": checks,
    "sweep-cluster-agent-removes-day-old-agent": removes,
    "sweep-cluster-agent-restarts": restarts,
  };
}

function runSteps(world: () => PodsWorld) {
  const tick = async () => world().passTime();
  const succeeds = () => world().report("success", { draft: "text" });
  const fails = () => world().report("failed");
  const cancels = () => world().cancel();

  return {
    "time-passes": tick,
    "first-reports-success": succeeds,
    "first-fails-and-is-tried-again": fails,
    "report-arrives-on-settled-run": succeeds,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
  };
}
