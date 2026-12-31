import { describe, expect, it } from "vitest";
import { readAgentVerdict, requiredVerdict, UNSPOKEN_RESULT } from "./agent-verdict.js";

const OUTCOMES = ["success", "changes_requested", "needs_human"];

describe("readAgentVerdict", () => {
  it("defaults to success when the agent printed no marker", () => {
    expect(readAgentVerdict("All done.", OUTCOMES)).toEqual({ outcome: "success", produced: {}, spoke: "nothing" });
  });

  it("defaults to success for no output at all", () => {
    expect(readAgentVerdict(undefined, OUTCOMES)).toEqual({ outcome: "success", produced: {}, spoke: "nothing" });
  });

  it("reads a bare-word marker", () => {
    expect(readAgentVerdict("LORE_NODE_RESULT: changes_requested", OUTCOMES).outcome).toBe("changes_requested");
  });

  it("reads an outcome only this station declares", () => {
    expect(readAgentVerdict("LORE_NODE_RESULT: needs_human", OUTCOMES).outcome).toBe("needs_human");
  });

  it("reads failed though the station does not declare it", () => {
    expect(readAgentVerdict("LORE_NODE_RESULT: failed", OUTCOMES).outcome).toBe("failed");
  });

  it("reads a JSON marker with what it produced", () => {
    const output = 'LORE_NODE_RESULT: {"outcome":"success","produced":{"review_verdict":"approved"}}';

    expect(readAgentVerdict(output, OUTCOMES)).toEqual({ outcome: "success", produced: { review_verdict: "approved" }, spoke: "marker" });
  });

  it("reads lore's extras as what was produced", () => {
    const output = 'LORE_NODE_RESULT: {"outcome":"success","extras":{"Lore-Pr-Url":"https://pr/1"}}';

    expect(readAgentVerdict(output, OUTCOMES).produced).toEqual({ "Lore-Pr-Url": "https://pr/1" });
  });

  it("drops a produced value that is not text", () => {
    const output = 'LORE_NODE_RESULT: {"outcome":"success","produced":{"count":3,"name":"x"}}';

    expect(readAgentVerdict(output, OUTCOMES).produced).toEqual({ name: "x" });
  });

  it.each([
    ["hands over count 3 as nonText beside the text name x", '{"count":3,"name":"x"}', { outcome: "success", produced: { name: "x" }, nonText: { count: 3 }, spoke: "marker" }],
    ["leaves nonText off when only the text name x was produced", '{"name":"x"}', { outcome: "success", produced: { name: "x" }, spoke: "marker" }],
  ])("%s", (title, produced, verdict) => {
    expect(readAgentVerdict(`LORE_NODE_RESULT: {"outcome":"success","produced":${produced}}`, OUTCOMES)).toEqual(verdict);
  });

  it("takes the last marker when the agent printed several", () => {
    const output = "LORE_NODE_RESULT: success\nOn reflection:\nLORE_NODE_RESULT: changes_requested";

    expect(readAgentVerdict(output, OUTCOMES).outcome).toBe("changes_requested");
  });

  it("reads a JSON marker the agent wrapped in backticks", () => {
    const output = 'The sketch is in the plan.\n\n`LORE_NODE_RESULT: {"outcome":"success"}`';

    expect(readAgentVerdict(output, OUTCOMES)).toEqual({ outcome: "success", produced: {}, spoke: "marker" });
  });

  it("reads a bare-word marker the agent wrapped in backticks", () => {
    expect(readAgentVerdict("`LORE_NODE_RESULT: changes_requested`", OUTCOMES).outcome).toBe("changes_requested");
  });

  it("ignores a marker quoted mid-sentence", () => {
    expect(readAgentVerdict("I will print LORE_NODE_RESULT: failed when done.", OUTCOMES).outcome).toBe("success");
  });

  it("fails on an outcome the station does not declare, quoting the line", () => {
    expect(readAgentVerdict("LORE_NODE_RESULT: approved", OUTCOMES)).toEqual({
      outcome: "failed",
      produced: {},
      error: "unparseable LORE_NODE_RESULT line: LORE_NODE_RESULT: approved",
      spoke: "marker",
    });
  });

  it("fails on a marker holding broken JSON", () => {
    expect(readAgentVerdict('LORE_NODE_RESULT: {"outcome":', OUTCOMES).outcome).toBe("failed");
  });

  it("caps the error it quotes at 300 characters", () => {
    const verdict = readAgentVerdict(`LORE_NODE_RESULT: ${"x".repeat(500)}`, OUTCOMES);

    expect(verdict.error).toHaveLength(300);
  });

  it("falls back to REVIEW_RESULT when there is no marker", () => {
    expect(readAgentVerdict("REVIEW_RESULT: CHANGES_REQUESTED", OUTCOMES).outcome).toBe("changes_requested");
  });

  it("fails REVIEW_RESULT: CHANGES_REQUESTED, naming it and the listed success and needs_human, when changes_requested is not listed", () => {
    expect(readAgentVerdict("REVIEW_RESULT: CHANGES_REQUESTED", ["success", "needs_human"])).toMatchObject({
      outcome: "failed",
      error: expect.stringMatching(/changes_requested\b.*\bsuccess, needs_human\b/),
    });
  });

  it("fails REVIEW_RESULT: APPROVED, naming success and the listed approved, when success is not listed", () => {
    expect(readAgentVerdict("REVIEW_RESULT: APPROVED", ["approved"])).toMatchObject({
      outcome: "failed",
      error: expect.stringMatching(/success\b.*\bapproved\b/),
    });
  });

  it("reads success from silence on a station that lists only approved", () => {
    expect(readAgentVerdict("Looks fine to me.", ["approved"]).outcome).toBe("success");
  });

  it.each([
    { said: "CHANGES_REQUESTED then, on a later line, APPROVED", output: "REVIEW_RESULT: CHANGES_REQUESTED\nAfter the fix:\nREVIEW_RESULT: APPROVED", outcome: "success" },
    { said: "CHANGES_REQUESTED then a lowercase approved", output: "REVIEW_RESULT: CHANGES_REQUESTED\nreview_result: approved", outcome: "success" },
    { said: "CHANGES_REQUESTED then APPROVED on one line", output: "Was REVIEW_RESULT: CHANGES_REQUESTED, now REVIEW_RESULT: APPROVED", outcome: "success" },
    { said: "APPROVED then, on a later line, CHANGES_REQUESTED", output: "REVIEW_RESULT: APPROVED\nOn reflection:\nREVIEW_RESULT: CHANGES_REQUESTED", outcome: "changes_requested" },
    { said: "APPROVED then CHANGES_REQUESTED on one line", output: "Was REVIEW_RESULT: APPROVED, now REVIEW_RESULT: CHANGES_REQUESTED", outcome: "changes_requested" },
    { said: "a LORE_NODE_RESULT of needs_human before both verdicts", output: "LORE_NODE_RESULT: needs_human\nREVIEW_RESULT: CHANGES_REQUESTED\nREVIEW_RESULT: APPROVED", outcome: "needs_human" },
  ])("reads $outcome from $said", ({ output, outcome }) => {
    expect(readAgentVerdict(output, OUTCOMES).outcome).toBe(outcome);
  });

  it("reads REVIEW_RESULT: APPROVED as success", () => {
    expect(readAgentVerdict("REVIEW_RESULT: APPROVED", OUTCOMES).outcome).toBe("success");
  });

  it("prefers the marker over REVIEW_RESULT", () => {
    const output = "REVIEW_RESULT: CHANGES_REQUESTED\nLORE_NODE_RESULT: success";

    expect(readAgentVerdict(output, OUTCOMES).outcome).toBe("success");
  });

  it("says whether the agent spoke a marker at all, so silence is not mistaken for a chosen success", () => {
    expect([readAgentVerdict("done, nothing to add", ["success"]).spoke, readAgentVerdict("LORE_NODE_RESULT: success", ["success"]).spoke]).toEqual(["nothing", "marker"]);
  });

  it("says the agent spoke a review verdict when it printed REVIEW_RESULT: APPROVED and no marker", () => {
    expect(readAgentVerdict("REVIEW_RESULT: APPROVED", OUTCOMES)).toEqual({ outcome: "success", produced: {}, spoke: "review" });
  });

  it("says the agent spoke a review verdict for REVIEW_RESULT: CHANGES_REQUESTED", () => {
    expect(readAgentVerdict("Two findings.\nREVIEW_RESULT: CHANGES_REQUESTED", OUTCOMES).spoke).toBe("review");
  });

  it("says the agent spoke nothing when its output stops at REVIEW_RESULT: with no verdict after it", () => {
    expect(readAgentVerdict('{"findings": [\nREVIEW_RESULT:', OUTCOMES).spoke).toBe("nothing");
  });

  it("says the agent spoke a marker when it printed both a marker and REVIEW_RESULT", () => {
    expect(readAgentVerdict("REVIEW_RESULT: CHANGES_REQUESTED\nLORE_NODE_RESULT: success", OUTCOMES).spoke).toBe("marker");
  });

  it("fails a verdict the agent never spoke when its station requires a result", () => {
    expect(requiredVerdict(readAgentVerdict("All done.", OUTCOMES), { resultRequired: true })).toEqual({ outcome: "failed", produced: {}, spoke: "nothing", error: UNSPOKEN_RESULT });
  });

  it("keeps a verdict the agent never spoke when its station does not require a result", () => {
    const verdict = readAgentVerdict("All done.", OUTCOMES);

    expect(requiredVerdict(verdict, {})).toBe(verdict);
  });
});
