import { describe, expect, it } from "vitest";
import { DIFF_CHAR_LIMIT, judgePromptOf, type JudgePromptInput } from "./judge-prompt.js";

const ARM_MODEL = "claude-haiku-5-5";

function inputOf(extra: Partial<JudgePromptInput> = {}): JudgePromptInput {
  return {
    description: "Works a task.",
    needs: [
      { name: "ticket", kind: "file", text: "# Task t-1" },
      { name: "note", kind: "value", text: "normal" },
      { name: "repo", kind: "git" },
    ],
    outcome: "success",
    answer: "Agent finished cleanly.",
    produced: [{ name: "draft", text: "Draft text produced by agent." }],
    agentDiff: "+agent-edit-marker",
    ...extra,
  };
}

describe("judgePromptOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge-prompt
  it("holds the station, needs, outcome, answer, produces and diff, names a git need without its files, asks for one JSON object and has no reference section without a reference diff", () => {
    const prompt = judgePromptOf(inputOf());

    expect({
      held: ["Works a task.", "# Task t-1", "normal", "repo", "success", "Agent finished cleanly.", "Draft text produced by agent.", "+agent-edit-marker"].filter((part) => !prompt.includes(part)),
      asksOneObject: /one JSON object/i.test(prompt),
      mentionsReference: /closeness|reference/i.test(prompt),
      namesArm: prompt.includes(ARM_MODEL),
    }).toEqual({ held: [], asksOneObject: true, mentionsReference: false, namesArm: false });
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge-prompt
  it("asks for closeness and holds the reference diff when there is one, and cuts a diff over 100 000 characters with a line saying so", () => {
    const prompt = judgePromptOf(inputOf({ referenceDiff: "+reference-edit-marker", agentDiff: "x".repeat(DIFF_CHAR_LIMIT + 5) }));

    expect({
      reference: prompt.includes("+reference-edit-marker"),
      closeness: prompt.includes("closeness"),
      keepsLimit: prompt.includes("x".repeat(DIFF_CHAR_LIMIT)),
      keepsMore: prompt.includes("x".repeat(DIFF_CHAR_LIMIT + 1)),
      says: /cut to 100000 characters/.test(prompt),
    }).toEqual({ reference: true, closeness: true, keepsLimit: true, keepsMore: false, says: true });
  });

  it("cuts a reference diff over 100 000 characters with a line saying so, and never gives a git need's files", () => {
    const prompt = judgePromptOf(inputOf({ referenceDiff: "r".repeat(DIFF_CHAR_LIMIT + 5) }));

    expect({
      keepsLimit: prompt.includes("r".repeat(DIFF_CHAR_LIMIT)),
      keepsMore: prompt.includes("r".repeat(DIFF_CHAR_LIMIT + 1)),
      says: prompt.includes(`## Reference diff\n${"r".repeat(DIFF_CHAR_LIMIT)}\n[the diff was cut to ${DIFF_CHAR_LIMIT} characters]`),
      gitNeed: /### repo\n\(a git repository; not given here\)/.test(prompt),
    }).toEqual({ keepsLimit: true, keepsMore: false, says: true, gitNeed: true });
  });
});
