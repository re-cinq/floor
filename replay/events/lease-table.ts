// Two loops over one floor's stores: a pass takes the lease when it is free, and an instance that stops has lost it.
import { buildLoop, type FloorLoop } from "../../apps/api/src/engine/loop.js";
import type { FloorBackend } from "../floor.js";

export function leaseTable(backend: FloorBackend) {
  let loops = new Map<string, FloorLoop>();

  const stopLoops = async () => {
    await Promise.all([...loops.values()].map((loop) => loop.stop()));
  };

  const start = async (loopInstance: string[]) => {
    await stopLoops();
    const floor = await backend.empty(() => new Date("2026-01-01T00:00:00Z"));

    loops = new Map(loopInstance.map((instance) => [instance, buildLoop(floor, instance)]));
  };

  const pass = async (instance: string) => {
    await loops.get(instance)!.pass();
  };

  const lose = async (instance: string) => {
    await loops.get(instance)!.stop();
  };

  const read = async () => ({
    loopInstance: [...loops.keys()],
    leaseHeld: [...loops].filter(([, loop]) => loop.holdsLease()).map(([instance]) => instance),
  });

  const close = async () => {
    await stopLoops();
    await backend.close();
  };

  return { read, close, table: { start, "events-instance-takes-lease": pass, "events-lease-is-lost": lose } };
}
