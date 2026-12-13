export const DIFF_CHAR_LIMIT = 100_000;

export interface JudgePromptInput {
  description: string;
  /** A git need is named and not given. */
  needs: { name: string; kind: "file" | "value" | "git"; text?: string }[];
  outcome: string;
  answer?: string;
  produced: { name: string; text: string }[];
  agentDiff: string;
  referenceDiff?: string;
}

/** The text the judge is given: what was asked, what the agent did, and the shape of the one JSON object it must answer with. Never tells the arm's model. */
export function judgePromptOf(input: JudgePromptInput): string {
  const { referenceDiff } = input;
  const needs = input.needs.map(({ name, kind, text }) => (kind === "git" ? `### ${name}\n(a git repository; not given here)` : `### ${name}\n${text ?? ""}`));
  const produced = input.produced.map(({ name, text }) => `### ${name}\n${text}`);
  const grades = ["correctness", "completeness", ...(referenceDiff === undefined ? [] : ["closeness"])];
  const shape = `{ ${[...grades.map((grade) => `"${grade}": <1-5>`), '"rationale": "<why>"'].join(", ")} }`;
  const closeness = referenceDiff === undefined ? "" : " closeness is how near the agent's change is to the reference diff.";

  return [
    "You grade the work of an agent. Grade each of these from 1 (worst) to 5 (best): correctness and completeness of the work against the task" + (referenceDiff === undefined ? "." : `, and closeness.${closeness}`),
    `## Station\n${input.description}`,
    `## Needs\n${needs.join("\n\n")}`,
    `## Outcome\n${input.outcome}`,
    `## Final answer\n${input.answer ?? ""}`,
    `## Files produced\n${produced.join("\n\n")}`,
    diffSectionOf("Agent diff", input.agentDiff),
    ...(referenceDiff === undefined ? [] : [diffSectionOf("Reference diff", referenceDiff)]),
    `Answer with one JSON object and nothing else, shaped ${shape}.`,
  ].join("\n\n");
}

function diffSectionOf(title: string, diff: string): string {
  const cut = diff.length > DIFF_CHAR_LIMIT;
  const shown = cut ? `${diff.slice(0, DIFF_CHAR_LIMIT)}\n[the diff was cut to ${DIFF_CHAR_LIMIT} characters]` : diff;

  return `## ${title}\n${shown}`;
}
