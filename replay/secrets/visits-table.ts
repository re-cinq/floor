// From each rule of visits.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { visitFacts } from "./visits-facts.js";
import { VisitsWorld } from "./visits-world.js";

type Pair = [string, string];

export function visitsTable(backend: FloorBackend) {
  let world: VisitsWorld | undefined;

  const start = async (runRepo: Pair[], secretKeyIn: Pair[], subsystemTooOld?: string[]) => {
    await world?.stop();
    world = await VisitsWorld.open(backend, { repo: runRepo[0]![1], keysIn: secretKeyIn.map(([, repo]) => repo), olderSubsystem: (subsystemTooOld?.length ?? 0) > 0 });
  };

  // One call of the cluster agent does all three: what differs is what it finds.
  const claims = () => world!.claim();
  const sweeps = () => world!.sweep();
  const cancels = () => world!.cancel();

  return {
    read: () => visitFacts(world!),
    close: async () => world?.stop(),
    table: {
      start,
      "secrets-pod-starts-with-its-key": claims,
      "secrets-pod-cannot-start-without-its-key": claims,
      "secrets-agent-refuses-visit": claims,
      "secrets-refused-visit-is-failed": sweeps,
      "person-cancels-run": cancels,
    },
  };
}
