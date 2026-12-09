import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "../shell/studio-command.fixtures.js";
import { answerOf, emptyWorkspace, foldersIn } from "../shell/studio-command-floor-test-start.fixtures.js";
import { startedEmbedded } from "../shell/studio-command-embedded-floor.fixtures.js";
import { recordingClient } from "../shell/studio-command.fixtures.js";
import { settledReviewLoopRun } from "./past-run.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient } from "./studio.fixtures.js";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";

afterEach(async () => {
  await closeStarted([]);
  await closeStartedStudios();
  vi.unstubAllEnvs();
});

describe("test.replay of a past run on a Studio that serves the embedded floor", () => {
  it("refuses test.replay of a settled review-loop run from before the embedded floor with start line review-loop again and makes no folder", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "floor-last-tests-")));
    const collectionDir = collectionOnDisk(REVIEW_LOOP_COLLECTION);
    const workspace = emptyWorkspace();
    const pastRun = await settledReviewLoopRun({ collectionDir, workspace });
    const foldersBefore = foldersIn(workspace);
    const { fragment, origin } = await startedEmbedded(collectionDir);
    const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));

    await client.next();
    client.send({ id: "r1", type: "test.replay", run: pastRun, visit: "002-review-1", permission: "acceptEdits" });

    expect({ refusal: await answerOf(client, "r1"), folders: foldersIn(workspace) }).toEqual({
      refusal: `refused: run ${pastRun} predates the embedded floor: start line review-loop again`,
      folders: foldersBefore,
    });
  }, 15000);
});
