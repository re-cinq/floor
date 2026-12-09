import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "../shell/studio-command.fixtures.js";
import { answerOf, embeddedPage } from "../shell/studio-command-floor-test-start.fixtures.js";
import { PINNED_REVIEWER_COLLECTION, REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";

const TEST_TIMEOUT_MS = 15000;

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.preview", () => {
  const definitions = ["review-loop/agents/draft-writer.md", "review-loop/assembly-line.yaml"];
  const topicAsked = [{ name: "topic", kind: "value" }];
  const writeAnswer = { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude", model: "claude-sonnet-5-5" } };
  const reviewAnswer = { nodeId: "review", stationId: "reviewer", answeredBy: { kind: "person" } };

  it.each([
    {
      summary: "topic missing and no blockers",
      files: REVIEW_LOOP_COLLECTION,
      entered: {},
      expected: { asked: topicAsked, missing: ["topic"], blockers: [], startItems: {}, definitions, whoAnswers: [writeAnswer, reviewAnswer] },
    },
    {
      summary: "the reviewer@abc123 pin as its blocker and topic tides as its start item",
      files: PINNED_REVIEWER_COLLECTION,
      entered: { topic: "tides" },
      expected: {
        asked: topicAsked,
        missing: [],
        blockers: ["node review pins station reviewer@abc123, and a local test run only has the station its file defines: remove the pin to test it"],
        startItems: { topic: { kind: "value", ref: "tides", by: "start" } },
        definitions,
        whoAnswers: [writeAnswer],
      },
    },
  ])("answers test.preview of review-loop with $summary", async ({ files, entered, expected }) => {
    const { client } = await embeddedPage(files);

    client.send({ id: "p1", type: "test.preview", line: "review-loop", entered });

    expect(await answerOf(client, "p1")).toEqual(expected);
  }, TEST_TIMEOUT_MS);

  it("answers test.preview of review-loop with claude-sonnet-5-5 for write and a person for review", async () => {
    const { client } = await embeddedPage(REVIEW_LOOP_COLLECTION);

    client.send({ id: "p2", type: "test.preview", line: "review-loop", entered: {} });

    expect(await answerOf(client, "p2")).toMatchObject({ whoAnswers: [writeAnswer, reviewAnswer] });
  }, TEST_TIMEOUT_MS);
});

describe("a test run the studio does not have", () => {
  it.each([
    { id: "q1", type: "test.report", run: "no-such-run", visit: "002-review-1", outcome: "approved", produced: {} },
    { id: "q1", type: "test.cancel", run: "no-such-run" },
    { id: "q1", type: "test.read", run: "no-such-run" },
    { id: "q1", type: "test.event", run: "no-such-run", event: "review.answered", payload: { decision: "approved" } },
  ])("refuses $type for run no-such-run with 'there is no test run no-such-run'", async (request) => {
    const { client } = await embeddedPage();

    client.send(request);

    expect(await answerOf(client, "q1")).toEqual("refused: there is no test run no-such-run");
  }, TEST_TIMEOUT_MS);
});
