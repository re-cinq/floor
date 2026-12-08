import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHarness } from "../backend/mock-harness.fixtures.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, TICKET_NEEDING_COLLECTION, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

function installedClaude(reply: string): { spool: string } {
  const scratch = mkdtempSync(join(tmpdir(), "floor-studio-floor-mock-"));
  const { bin, spool } = installHarness({ context: { runEnv: { PATH: join(scratch, "path") } } }, "claude", [reply]);

  vi.stubEnv("PATH", bin);

  return { spool };
}

describe("test.mock of a waiting visit on the embedded floor", () => {
  it("refuses test.mock with the station reports no outcome sideways when the builder reports only success and failed", async () => {
    const { client } = await embeddedPage(TICKET_NEEDING_COLLECTION);
    const { run, visit } = await waitingRun(client);

    installedClaude("{}");
    client.send({ id: "m1", type: "test.mock", run, visit, outcome: "sideways" });

    expect(await answerOf(client, "m1")).toEqual("refused: the station reports no outcome sideways");
  }, TEST_TIMEOUT_MS);

  it("answers the success outcome with the reply's produced when the claude replies for the builder visit of ticket T-1", async () => {
    const { client } = await embeddedPage(TICKET_NEEDING_COLLECTION);
    const { run, visit } = await waitingRun(client);
    const { spool } = installedClaude("{}");

    client.send({ id: "m1", type: "test.mock", run, visit, outcome: "success" });

    const answer = await answerOf(client, "m1");

    expect({ answer, promptMentionsTicket: readFileSync(join(spool, "argv-1"), "utf8").includes("T-1") }).toEqual({
      answer: { outcome: "success", produced: {}, files: {} },
      promptMentionsTicket: true,
    });
  }, TEST_TIMEOUT_MS);
});
