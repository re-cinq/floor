import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { judgeOf } from "./judge-run.js";

const scratches: string[] = [];

afterEach(() => {
  scratches.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

function fakeClaudeEnv(replies: string[]): NodeJS.ProcessEnv {
  const bin = mkdtempSync(join(tmpdir(), "judge-run-"));
  const counter = join(bin, "count");

  scratches.push(bin);
  writeFileSync(counter, "0");
  writeFileSync(
    join(bin, "claude"),
    [
      "#!/usr/bin/env node",
      'const fs = require("node:fs");',
      `const replies = ${JSON.stringify(replies)};`,
      `const index = Number(fs.readFileSync(${JSON.stringify(counter)}, "utf8"));`,
      `fs.writeFileSync(${JSON.stringify(counter)}, String(index + 1));`,
      'fs.readFileSync(0, "utf8");',
      'process.stdout.write(JSON.stringify({ type: "result", result: replies[index], total_cost_usd: 0.02 }) + "\\n");',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "claude"), 0o755);

  return { PATH: `${bin}:${process.env.PATH ?? ""}` };
}

describe("judgeOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge-retry
  it("asks once more after a reply that is not JSON and writes the good one with both tries' cost", async () => {
    const good = "```json\n" + JSON.stringify({ correctness: 4, completeness: 5, closeness: 3, rationale: "Fine." }) + "\n```";
    const judge = await judgeOf({ model: "claude-opus-5-5", prompt: "grade", reference: true, env: fakeClaudeEnv(["not json", good]) });

    expect(judge).toEqual({ model: "claude-opus-5-5", correctness: 4, completeness: 5, closeness: 3, rationale: "Fine.", cost_usd: 0.04 });
  });
});
