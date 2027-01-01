// What the floor and the cluster hold of the one visit, said as the facts of the model.
import type { FloorEvent, Visit } from "@floor/store";
import { modelOutcome } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { repositorySecretName } from "../../apps/api/src/repository-secret.js";
import { KEY } from "./secrets-floor.js";
import { CLUSTER, REPOS, type VisitsWorld } from "./visits-world.js";

const MODEL_VISIT = { stationRun: ["two", "first", 1] };
const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

const repoName = (repo: string | null): string => Object.keys(REPOS).find((name) => REPOS[name] === repo) ?? "none";

const refusedByAgent = (events: FloorEvent[]): boolean => events.some((event) => event.name === "station_run.dispatch" && event.deadAt !== null && /ai-agent-subsystem/.test(event.lastError ?? ""));

const stateOf = ({ report }: Visit): string => (report ? VISIT_STATES[report.outcome]! : "open");

const holdsKey = (world: VisitsWorld, repo: string): boolean => KEY in world.kube.secret(repositorySecretName(REPOS[repo]!));

export async function visitFacts(world: VisitsWorld) {
  const { runs, events } = world.floor;
  const [run, visits, queued] = await Promise.all([runs.get(world.runId), runs.visits(world.runId), events.listByRun(world.runId)]);
  const { data: versions } = world.kube.find("configmaps", "agent-subsystem-versions")!;

  return {
    run: [["two", run!.lineId, run!.outcome === null ? "open" : { settled: modelOutcome(run!.outcome) }]],
    runRepo: [["two", repoName(run!.repo)]],
    visit: visits.map((visit) => [MODEL_VISIT, stateOf(visit)]),
    secretKeyIn: Object.keys(REPOS)
      .filter((repo) => holdsKey(world, repo))
      .map((repo) => [CLUSTER, repo]),
    secretsPod: world.pods.map(({ repo }) => [MODEL_VISIT, CLUSTER, repo]),
    subsystemTooOld: versions!.version === "v0.22.0" ? [CLUSTER] : [],
    secretsRefused: refusedByAgent(queued) ? [MODEL_VISIT] : [],
    producedItem: visits.filter(({ report }) => "draft" in (report?.produced ?? {})).map(() => [MODEL_VISIT, "draft"]),
    ...refusedFacts("two", run!),
  };
}

