// The steps of the replicas that start and serve. Each replay takes the ones its start can reach and builds its own start, from the facts its check file has.
import { dropSpares } from "./replica.js";
import { StartingReplay, type Given } from "./starting-replay.js";

export function startingTable() {
  let replay: StartingReplay | undefined;

  const now = () => replay!;

  const open = async (given: Partial<Given> & Pick<Given, "healthReplica" | "healthConfig">) => {
    await replay?.close();
    replay = await StartingReplay.open({ healthDatabase: [true], healthSchema: [0], healthBadMigration: [], healthOutageLeft: [], ...given });
  };

  return {
    open,
    read: () => now().read(),
    close: async () => {
      await replay?.close();
      await dropSpares();
    },
    ...startSteps(now),
    ...serveSteps(now),
  };
}

/** The steps of a replica that starts, and of its database. */
function startSteps(now: () => StartingReplay) {
  return {
    startReplica: (replica: string) => now().start(replica),
    finishMigrating: (replica: string) => now().finishMigrating(replica),
    takeLock: (replica: string) => now().takeLock(replica),
    dropDatabase: () => now().dropDatabase(),
    loseDatabase: (replica: string) => now().loseDatabase(replica),
    returnDatabase: () => now().returnDatabase(),
  };
}

/** The requests of a replica that serves. */
function serveSteps(now: () => StartingReplay) {
  return {
    fillPool: (replica: string) => now().fillPool(replica),
    endRequests: (replica: string) => now().endRequests(replica),
    askReadyz: (replica: string) => now().askReadyz(replica),
  };
}
