import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkoutIn } from "./checkout.fixtures.js";
import { startFloorIn } from "./embedded-floor.fixtures.js";
import { gitLineCollection } from "./floor-run-start.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio } from "./studio.fixtures.js";
import { resultOf } from "../shell/studio-command.fixtures.js";
import { SERVICE_TOKEN } from "./embedded-floor.fixtures.js";
import type { EmbeddedFloor } from "./embedded-floor.js";

const floors: EmbeddedFloor[] = [];

afterEach(async () => {
  await closeStartedStudios();
  await Promise.all(floors.splice(0).map((floor) => floor.stop()));
});

describe("studio.picksOfRun", () => {
  it("holds the run folder, the permission and the checkout of its repository under the floor's run id when flow starts with a git argument", async () => {
    const floor = await startFloorIn(mkdtempSync(join(tmpdir(), "floor-picks-state-")));
    floors.push(floor);
    const studio = await startedStudio({ dir: collectionOnDisk(gitLineCollection(["app"])) });
    const client = await openClient(studio.url, { token: studio.token });
    const workspace = mkdtempSync(join(tmpdir(), "floor-picks-workspace-"));
    const checkout = realpathSync(checkoutIn(mkdtempSync(join(tmpdir(), "floor-picks-checkout-")), "app", "https://github.com/acme/app"));

    studio.serveFloor({ url: floor.url, token: SERVICE_TOKEN, embedded: true });
    await client.next();
    client.send({ id: "s1", type: "test.start", line: "flow", workspace, entered: { app: checkout }, permission: "bypass" });
    const { run, folder } = (await resultOf(client, "s1")) as { run: string; folder: string };
    const picks = studio.picksOfRun(run);

    expect({ root: picks?.root, permission: picks?.permission, gitAndGh: picks?.gitAndGh, checkout: picks?.checkoutOf("https://github.com/acme/app"), other: picks?.checkoutOf("https://github.com/acme/other") }).toEqual({
      root: folder,
      permission: "bypass",
      gitAndGh: false,
      checkout,
      other: undefined,
    });
  });
});
