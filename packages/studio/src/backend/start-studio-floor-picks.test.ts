import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkoutIn } from "./checkout.fixtures.js";
import { startFloorIn } from "./embedded-floor.fixtures.js";
import { gitLineCollection } from "./floor-run-start.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio } from "./studio.fixtures.js";
import { recordingClient, resultOf } from "../shell/studio-command.fixtures.js";
import { answerOf, KEYED_SERVICE_COLLECTION, stateWithStatusOf, waitingVisitOf } from "../shell/studio-command-floor-test-start.fixtures.js";
import { SERVICE_TOKEN } from "./embedded-floor.fixtures.js";
import type { EmbeddedFloor } from "./embedded-floor.js";

const floors: EmbeddedFloor[] = [];

afterEach(async () => {
  await closeStartedStudios();
  await Promise.all(floors.splice(0).map((floor) => floor.stop()));
});

async function startedFlow(choices: { permission: "acceptEdits" | "bypass"; gitAndGh?: boolean }) {
  const studio = await embeddedStudio(gitLineCollection(["app"]));
  const client = await openClient(studio.url, { token: studio.token });
  const workspace = workspaceDir();
  const checkout = appCheckout();

  await client.next();
  client.send({ id: "s1", type: "test.start", line: "flow", workspace, entered: { app: checkout }, ...choices });
  const { run, folder } = (await resultOf(client, "s1")) as { run: string; folder: string };

  return { picks: studio.picksOfRun(run), folder, checkout };
}

async function replayedFromSettled(collection: Parameters<typeof collectionOnDisk>[0], start: { line: string; entered: Record<string, string>; gitAndGh?: boolean }) {
  const studio = await embeddedStudio(collection);
  const client = recordingClient(await openClient(studio.url, { token: studio.token }));

  await client.next();
  client.send({ id: "s1", type: "test.start", workspace: workspaceDir(), permission: "acceptEdits", ...start });
  const { run } = (await answerOf(client, "s1")) as { run: string };
  const visit = await waitingVisitOf(client, run);

  client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {} });
  await answerOf(client, "r1");
  await stateWithStatusOf(client, "settled", run);
  client.send({ id: "p1", type: "test.replay", run, visit, permission: "acceptEdits" });
  const replay = (await answerOf(client, "p1")) as { run: string };

  return studio.picksOfRun(replay.run);
}

async function embeddedStudio(collection: Parameters<typeof collectionOnDisk>[0]) {
  const floor = await startFloorIn(mkdtempSync(join(tmpdir(), "floor-picks-state-")));
  floors.push(floor);
  const studio = await startedStudio({ dir: collectionOnDisk(collection) });

  await studio.serveFloor({ url: floor.url, token: SERVICE_TOKEN, embedded: true, onWarning: () => undefined });

  return studio;
}

function workspaceDir(): string {
  return mkdtempSync(join(tmpdir(), "floor-picks-workspace-"));
}

function appCheckout(): string {
  return realpathSync(checkoutIn(mkdtempSync(join(tmpdir(), "floor-picks-checkout-")), "app", "https://github.com/acme/app"));
}

describe("studio.picksOfRun", () => {
  it("holds the run folder, the permission and the checkout of its repository under the floor's run id when flow starts with a git argument", async () => {
    const { picks, folder, checkout } = await startedFlow({ permission: "bypass" });

    expect({ root: picks?.root, permission: picks?.permission, gitAndGh: picks?.gitAndGh, checkout: picks?.checkoutOf("https://github.com/acme/app"), other: picks?.checkoutOf("https://github.com/acme/other") }).toEqual({
      root: folder,
      permission: "bypass",
      gitAndGh: false,
      checkout,
      other: undefined,
    });
  });

  it("holds gitAndGh true for a run started with gitAndGh true", async () => {
    const { picks } = await startedFlow({ permission: "acceptEdits", gitAndGh: true });

    expect(picks?.gitAndGh).toBe(true);
  });

  it("holds gitAndGh true for a run replayed from a settled run started with gitAndGh true", async () => {
    const picks = await replayedFromSettled(KEYED_SERVICE_COLLECTION, { line: "service-line", entered: { ticket: "T-1" }, gitAndGh: true });

    expect(picks?.gitAndGh).toBe(true);
  }, 15000);

  it("holds the source run's checkout of its repository for a run replayed from a settled run started with a git argument", async () => {
    const serviceGitLine = gitLineCollection(["app"]).map((file) => ({ ...file, text: file.text.replace("kind: agent\n    agent_definition: worker", "kind: service") }));
    const checkout = appCheckout();
    const picks = await replayedFromSettled(serviceGitLine, { line: "flow", entered: { app: checkout } });

    expect(picks?.checkoutOf("https://github.com/acme/app")).toBe(checkout);
  }, 15000);
});
