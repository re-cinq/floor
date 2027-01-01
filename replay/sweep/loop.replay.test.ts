import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { loopFacts } from "./loop-facts.js";
import { LoopWorld } from "./loop-world.js";

describe.each(floorBackends)("two replicas of the loop, on $name", (backend) => {
  let world: LoopWorld | undefined;

  const start = async (sweepReapPass?: unknown[]) => {
    await world?.stop();
    world = await LoopWorld.open(backend);
    await (sweepReapPass?.length ? world.leaderPasses() : world.takeLease("leader"));
  };

  const reaps = (replica: string) => world!.pass(replica);
  const tick = async () => world!.passTime();
  const failsReap = (replica: string) => world!.failReap(replica);
  const stops = (replica: string) => world!.stopReplica(replica);
  const takesLease = (replica: string) => world!.takeLease(replica);
  const table = {
    start,
    "time-passes": tick,
    "sweep-loop-reaps": reaps,
    "sweep-loop-reaps-on-first-pass": reaps,
    "sweep-reap-fails": failsReap,
    "sweep-first-reap-fails": failsReap,
    "sweep-replica-stops": stops,
    "sweep-replica-takes-lease": takesLease,
  };

  afterAll(async () => {
    await world?.stop();
    await backend.close();
  });
  testModel({ checkFile: new URL("loop.maude", import.meta.url), module: "SWEEP-LOOP-REPLAY" }, table, () => loopFacts(world!));
});
