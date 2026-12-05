import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { afterEach, describe, expect, it } from "vitest";
import { collectionOnDisk, openClient } from "../backend/studio.fixtures.js";
import { collected, printedExport, recordingClient, resultOf, running, startedStudio } from "./studio-command.fixtures.js";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SETTLE_MS = 10000;
const TEST_TIMEOUT_MS = 20000;
const workers: ChildProcess[] = [];

afterEach(async () => {
  workers.splice(0).forEach((worker) => worker.kill());
  await Promise.all(running.splice(0).map((studio) => studio.close()));
});

const tutorialLine = (): string => {
  const tutorial = readFileSync(join(REPO_ROOT, "website/src/content/docs/tutorials/custom-station.md"), "utf8");

  return /```yaml\n([\s\S]*?)```/.exec(tutorial)?.[1] ?? "";
};

const startedShoutRun = async () => {
  const { shell } = collected();
  const collectionDir = collectionOnDisk([{ path: "shout-line/assembly-line.yaml", text: tutorialLine() }]);
  const { fragment, origin } = await startedStudio([collectionDir, "--no-open"], shell);
  const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));
  const workspace = mkdtempSync(join(tmpdir(), "floor-studio-workspace-"));

  client.send({ id: "start", type: "test.start", line: "shout-line", workspace, entered: { text: "hello floor" }, permission: "acceptEdits" });
  const { run } = (await resultOf(client, "start")) as { run: string };

  return { client, run, floorUrl: printedExport(collectionDir, "FLOOR_API_URL") ?? "missing", floorToken: printedExport(collectionDir, "FLOOR_SERVICE_TOKEN") ?? "missing" };
};

describe("studioCommand with the custom-station tutorial's shout-line", () => {
  it("settles shout-line with shouted HELLO FLOOR when the tutorial's worker answers", async () => {
    const { client, run, floorUrl, floorToken } = await startedShoutRun();

    workers.push(spawn("node", ["examples/code/station/worker.ts"], { cwd: REPO_ROOT, stdio: "ignore", env: { ...process.env, FLOOR_API_URL: floorUrl, FLOOR_SERVICE_TOKEN: floorToken } }));

    const settledRun = async () => {
      let { state } = await client.nextOfType("test.changed");

      while (state.status !== "settled") ({ state } = await client.nextOfType("test.changed"));

      return state;
    };

    const settled = await Promise.race([settledRun().catch(() => undefined), new Promise<undefined>((giveUp) => setTimeout(giveUp, SETTLE_MS))]);
    client.send({ id: "read-run", type: "test.read", run });
    const { folder, visits, bag } = (await resultOf(client, "read-run")) as { folder: string; visits: { id: string }[]; bag?: { name: string; ref: string }[] };
    const record = JSON.parse(readFileSync(join(folder, "visits", visits[0].id, "visit.json"), "utf8")) as { mode?: string; worker?: string };

    expect({ status: settled?.status, shouted: bag?.find(({ name }) => name === "shouted")?.ref, mode: record.mode, worker: record.worker }).toEqual({
      status: "settled",
      shouted: "HELLO FLOOR",
      mode: "worker",
      worker: "station:shout",
    });
  }, TEST_TIMEOUT_MS);

  it("hands the tutorial's worker an abort when a person answers shout first", async () => {
    const { client, run, floorUrl, floorToken } = await startedShoutRun();
    client.send({ id: "read-run", type: "test.read", run });
    const { visits } = (await resultOf(client, "read-run")) as { visits: { id: string }[] };
    client.send({ id: "person", type: "test.report", run, visit: visits[0].id, outcome: "success", produced: { shouted: "HELLO FLOOR" } });
    await resultOf(client, "person");

    const claimed = await createFloorClient({ url: floorUrl, token: serviceToken(floorToken) }).events.claim({ tags: ["station:shout"], limit: 10 });

    expect(claimed.map(({ name }) => name)).toEqual(["station_run.abort"]);
  });
});
