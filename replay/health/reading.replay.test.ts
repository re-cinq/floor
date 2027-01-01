import { afterAll, describe, vi } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { ReadingReplay } from "./reading-replay.js";

const NOT_HERE = "./serving.replay.test.ts compares it on the process of apps/api";
const NO_PROCESS = "this replay builds the server on memory stores and starts no process";

describe("the scrapes of a replica that reads its numbers from a database that may stop answering", () => {
  let replay: ReadingReplay | undefined;
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);

  afterAll(async () => {
    await replay?.close();
    quiet.mockRestore();
  });

  const passTime = () => replay!.passTime();
  const drop = () => replay!.drop();
  const restore = () => replay!.returnDatabase();
  const scrape = () => replay!.scrape();
  const endRead = () => replay!.endRead();

  const start = async () => {
    await replay?.close();
    replay = await ReadingReplay.open();
  };

  testModel(
    {
      checkFile: new URL("reading.maude", import.meta.url),
      module: "HEALTH-READING-REPLAY",
      leftOut: {
        facts: {
          healthReplica: `${NO_PROCESS}; ./starting.replay.test.ts compares how a replica stands`,
          healthSchema: "memory stores have no schema; ./starting.replay.test.ts compares it",
          healthPoolBusy: `memory stores have no request pool; ${NOT_HERE}`,
          healthProbed: `GET /readyz is not asked here; ${NOT_HERE}`,
        },
        rules: {
          "health-requests-fill-pool": `memory stores have no request pool; ${NOT_HERE}`,
          "health-requests-end": `memory stores have no request pool; ${NOT_HERE}`,
          "health-readyz-asked": `GET /readyz asks a database, and memory stores have none; ${NOT_HERE}`,
        },
        forbiddenCalls: { "time-passes": "the model's clock stops at its horizon to bound the walk, and a clock goes on" },
      },
    },
    { start, "time-passes": passTime, "health-database-drops": drop, "health-database-returns": restore, "health-metrics-scraped": scrape, "health-background-read-ends": endRead },
    () => replay!.read(),
  );
});
