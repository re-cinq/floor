import { describe, expect, it } from "vitest";
import type { TestTurnFrame } from "@/socket/studio-connection";
import type { VisitAnswer } from "./use-visit-answer";
import { withTurn } from "./with-turn";

const heldLine = { stream: "stdout", text: "held" } as const;
const pushedEvent = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "pushed" }] } });
const pushedLine = { stream: "stdout", text: pushedEvent } as const;

const detailOf = (extra: object = {}): VisitAnswer => ({ visit: "v1", detail: { visit: "v1", given: [], answerActions: [], ...extra } });
const turnOf = (fields: Partial<TestTurnFrame> = {}): TestTurnFrame => ({ run: "r1", visit: "v1", seq: 5, line: pushedEvent, ...fields });
const heldAnswer = detailOf({ transcript: [heldLine], lastTurnSeq: 4 });

describe("withTurn", () => {
  it.each<[string, VisitAnswer | undefined, TestTurnFrame]>([
    ["the turn is of another visit", heldAnswer, turnOf({ visit: "v2" })],
    ["the turn is of another run", heldAnswer, turnOf({ run: "r2" })],
    ["the turn seq equals lastTurnSeq 4", heldAnswer, turnOf({ seq: 4 })],
    ["the turn seq 3 is lower than lastTurnSeq 4", heldAnswer, turnOf({ seq: 3 })],
    ["the answer holds a refusal", { visit: "v1", refusal: "gone" }, turnOf()],
    ["there is no answer yet", undefined, turnOf()],
  ])("returns the answer unchanged when %s", (caseName, answer, turn) => {
    expect(withTurn(answer, "r1", turn)).toBe(answer);
  });

  it("appends the turn and raises lastTurnSeq to 5 when seq 5 follows lastTurnSeq 4", () => {
    expect(withTurn(heldAnswer, "r1", turnOf())).toEqual(detailOf({ transcript: [heldLine, pushedLine], lastTurnSeq: 5 }));
  });

  it("creates the transcript with the first turn when the detail has no transcript and no lastTurnSeq", () => {
    expect(withTurn(detailOf(), "r1", turnOf({ seq: 1 }))).toEqual(detailOf({ transcript: [pushedLine], lastTurnSeq: 1 }));
  });
});
