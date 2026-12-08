import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, stateWithStatusOf, waitingVisitOf } from "./studio-command-floor-test-start.fixtures.js";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const TEST_TIMEOUT_MS = 20000;
const workers: ChildProcess[] = [];

afterEach(async () => {
  workers.splice(0).forEach((worker) => worker.kill());
  await closeStarted([]);
  vi.unstubAllEnvs();
});

const tutorialLine = (): string => {
  const tutorial = readFileSync(join(REPO_ROOT, "website/src/content/docs/tutorials/custom-station.md"), "utf8");

  return /```yaml\n([\s\S]*?)```/.exec(tutorial)?.[1] ?? "";
};

const startedShoutRun = async () => {
  const page = await embeddedPage([{ path: "shout-line/assembly-line.yaml", text: tutorialLine() }]);

  page.client.send({ id: "start", type: "test.start", line: "shout-line", workspace: emptyWorkspace(), entered: { text: "hello floor" }, permission: "acceptEdits" });
  const { run } = (await answerOf(page.client, "start")) as { run: string };

  return { ...page, run };
};

describe("studioCommand with the custom-station tutorial's shout-line", () => {
  it("settles shout-line with shouted HELLO FLOOR when the tutorial's worker answers", async () => {
    const { client, run, floor } = await startedShoutRun();

    workers.push(spawn("node", ["examples/code/station/worker.ts"], { cwd: REPO_ROOT, stdio: "ignore", env: { ...process.env, FLOOR_API_URL: floor.url, FLOOR_SERVICE_TOKEN: floor.token } }));
    const settled = await stateWithStatusOf(client, "settled", run);

    client.send({ id: "read-run", type: "test.read", run });
    const { bag } = (await answerOf(client, "read-run")) as { bag?: { name: string; ref: string }[] };

    expect({ settled, shouted: bag?.find(({ name }) => name === "shouted")?.ref }).toMatchObject({ settled: { status: "settled", ending: { outcome: "finished" } }, shouted: "HELLO FLOOR" });
  }, TEST_TIMEOUT_MS);

  it("hands the tutorial's worker an abort when a person answers shout after the worker claimed its dispatch", async () => {
    const { client, run, floor } = await startedShoutRun();
    const visit = await waitingVisitOf(client, run);
    const worker = createFloorClient({ url: floor.url, token: serviceToken(floor.token) });

    await worker.events.claim({ tags: ["station:shout"], limit: 10 });
    client.send({ id: "person", type: "test.report", run, visit, outcome: "success", produced: { shouted: "HELLO FLOOR" } });
    await answerOf(client, "person");
    await stateWithStatusOf(client, "settled", run);
    const claimed = await worker.events.claim({ tags: ["station:shout"], limit: 10 });

    expect(claimed.map(({ name }) => name)).toEqual(["station_run.abort"]);
  }, TEST_TIMEOUT_MS);
});
