import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHarness, type HarnessName, type Reply } from "../backend/mock-harness.fixtures.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, TICKET_NEEDING_COLLECTION, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const CLAUDE_TIMEOUT_MS = 120_000;
const GOOD_REPLY = JSON.stringify({ produced: { review_mode: "whole_diff", undeclared: "dropped" }, files: { evidence: '{"ok":true}' } });
const BAD_MODE_REPLY = JSON.stringify({ produced: { review_mode: "per_file" }, files: { evidence: '{"ok":true}' } });
const MOCKED_SUCCESS = { outcome: "success", produced: { review_mode: "whole_diff" }, files: { evidence: '{"ok":true}' } };

const MOCKABLE_COLLECTION = TICKET_NEEDING_COLLECTION.map((file) => ({
  ...file,
  text: file.text.replace("    produces: []\n", "    produces:\n      - name: review_mode\n        kind: value\n        enum: [links_only, whole_diff]\n      - name: evidence\n        kind: file\n        path: evidence.json\n"),
}));

afterEach(async () => {
  vi.useRealTimers();
  await closeStarted([]);
  vi.unstubAllEnvs();
});

function scratchFolder(): string {
  return mkdtempSync(join(tmpdir(), "floor-studio-floor-mock-"));
}

function installedClaude(reply: Reply): { spool: string } {
  return installedHarness("claude", [reply]);
}

function installedHarness(name: HarnessName, replies: Reply[]): { spool: string } {
  const { bin, spool } = installHarness({ context: { runEnv: { PATH: join(scratchFolder(), "path") } } }, name, replies);

  vi.stubEnv("PATH", bin);

  return { spool };
}

function onlyOnPath(name: string, script: string): void {
  const bin = join(scratchFolder(), "bin");

  mkdirSync(bin);
  writeFileSync(join(bin, name), script, { mode: 0o755 });
  vi.stubEnv("PATH", bin);
}

async function waitingBuilder(files = MOCKABLE_COLLECTION) {
  const { client } = await embeddedPage(files);
  const { run, visit } = await waitingRun(client);

  return { client, run, visit };
}

type WaitingBuilder = Awaited<ReturnType<typeof waitingBuilder>>;

function mockOutcome({ client, run, visit }: WaitingBuilder, outcome = "success"): Promise<unknown> {
  client.send({ id: "m1", type: "test.mock", run, visit, outcome });

  return answerOf(client, "m1");
}

async function mockedWith(replies: Reply[], name: HarnessName = "claude") {
  const builder = await waitingBuilder();
  const { spool } = installedHarness(name, replies);

  return { answer: await mockOutcome(builder), spool };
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

    expect({ answer, promptMentionsTicket: readFileSync(join(spool, "stdin-1"), "utf8").includes("T-1") }).toEqual({
      answer: { outcome: "success", produced: {}, files: {} },
      promptMentionsTicket: true,
    });
  }, TEST_TIMEOUT_MS);

  it("is refused with no claude or codex on PATH", async () => {
    const builder = await waitingBuilder();

    vi.stubEnv("PATH", join(scratchFolder(), "empty"));

    expect(await mockOutcome(builder)).toEqual("refused: no claude or codex on PATH");
  }, TEST_TIMEOUT_MS);

  it("answers the second reply when claude first replies with text that is not JSON", async () => {
    const { answer } = await mockedWith(["I cannot say.", GOOD_REPLY]);

    expect(answer).toEqual(MOCKED_SUCCESS);
  }, TEST_TIMEOUT_MS);

  it("is refused naming review_mode when both replies put per_file in it", async () => {
    const { answer } = await mockedWith([BAD_MODE_REPLY]);

    expect(answer).toEqual("refused: review_mode cannot be per_file: allowed links_only, whole_diff");
  }, TEST_TIMEOUT_MS);

  it("asks the second time with the first refusal in the prompt", async () => {
    const { spool } = await mockedWith([BAD_MODE_REPLY, GOOD_REPLY]);

    expect(readFileSync(join(spool, "stdin-2"), "utf8")).toContain("review_mode cannot be per_file: allowed links_only, whole_diff");
  }, TEST_TIMEOUT_MS);

  it("removes the scratch folder claude ran in after a good reply", async () => {
    const { spool } = await mockedWith([GOOD_REPLY]);

    expect(existsSync(readFileSync(join(spool, "pwd-1"), "utf8").trim())).toBe(false);
  }, TEST_TIMEOUT_MS);

  it("removes the scratch folder claude ran in after two bad replies", async () => {
    const { spool } = await mockedWith([BAD_MODE_REPLY]);

    expect(existsSync(readFileSync(join(spool, "pwd-2"), "utf8").trim())).toBe(false);
  }, TEST_TIMEOUT_MS);

  it("answers codex's reply with the undeclared field dropped", async () => {
    const { answer } = await mockedWith([GOOD_REPLY], "codex");

    expect(answer).toEqual(MOCKED_SUCCESS);
  }, TEST_TIMEOUT_MS);

  it("is refused with the exit code and stderr when claude exits 1 printing not logged in, without a retry", async () => {
    const { answer, spool } = await mockedWith([{ exitCode: 1, stderr: "not logged in" }]);

    expect({ answer, retried: existsSync(join(spool, "argv-2")) }).toEqual({ answer: "refused: claude ended with exit code 1: not logged in", retried: false });
  }, TEST_TIMEOUT_MS);

  it("is refused with codex wrote no reply when codex exits 0 without a reply file, without a retry", async () => {
    const { answer, spool } = await mockedWith([{ exitCode: 0, stderr: "" }], "codex");

    expect({ answer, retried: existsSync(join(spool, "argv-2")) }).toEqual({ answer: "refused: codex wrote no reply", retried: false });
  }, TEST_TIMEOUT_MS);

  it("is refused with claude gave no reply when claude exits 0 printing no result line, without a retry", async () => {
    const { answer, spool } = await mockedWith([{ exitCode: 0, stderr: "" }]);

    expect({ answer, retried: existsSync(join(spool, "argv-2")) }).toEqual({ answer: "refused: claude gave no reply", retried: false });
  }, TEST_TIMEOUT_MS);

  it("is refused with could not start claude when the claude file on PATH has a missing interpreter", async () => {
    const builder = await waitingBuilder();

    onlyOnPath("claude", "#!/nonexistent\n");

    expect(await mockOutcome(builder)).toEqual("refused: could not start claude: spawn claude ENOENT");
  }, TEST_TIMEOUT_MS);

  it("is refused with claude did not answer within 120 s when claude sleeps past the timeout", async () => {
    const builder = await waitingBuilder();
    const started = join(scratchFolder(), "started");

    onlyOnPath("claude", `#!/bin/sh\n/bin/touch ${started}\nexec /bin/sleep 600\n`);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    builder.client.send({ id: "m1", type: "test.mock", run: builder.run, visit: builder.visit, outcome: "success" });

    await vi.waitFor(() => {
      if (!existsSync(started)) throw new Error("claude has not started yet");
    }, { timeout: 10_000, interval: 20 });
    await vi.advanceTimersByTimeAsync(CLAUDE_TIMEOUT_MS);
    vi.useRealTimers();

    expect(await answerOf(builder.client, "m1")).toEqual("refused: claude did not answer within 120 s");
  }, TEST_TIMEOUT_MS);
});
