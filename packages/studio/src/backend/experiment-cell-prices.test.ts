import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import type { CellResult } from "../protocol.js";
import { agentMarkdown } from "./collection-view.fixtures.js";
import { collectionView } from "./collection-view.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, isolatedCellEnv, NEWLINE, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { experimentRunCellHandler } from "./experiment-run-cell-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

const CODEX_COUNTING_TOKENS = [
  "#!/bin/sh",
  'if [ "$1" = "--version" ]; then echo "codex-cli 0.1"; exit 0; fi',
  `printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"LORE_NODE_RESULT: success"}}'`,
  `printf '%s\\n' '{"type":"turn.completed","usage":{"input_tokens":45382,"output_tokens":251}}'`,
  "",
].join(NEWLINE);

const PRICED_WORKER = ["model: gpt-6.1-sol", "prices:", "  gpt-6.1-sol:", "    input_per_million: 2", "    output_per_million: 8", ""].join(NEWLINE);

async function codexCellWith(frontmatter: string): Promise<CellResult> {
  const env = isolatedCellEnv([], "");
  const home = join(env.scratch, "codex");
  mkdirSync(home);
  writeFileSync(join(home, "auth.json"), "login");
  writeFileSync(join(env.scratch, "bin", "codex"), CODEX_COUNTING_TOKENS, { mode: 0o755 });
  vi.stubEnv("CODEX_HOME", home);
  const collectionDir = mkdtempSync(join(tmpdir(), "experiment-cell-prices-"));
  const { repo, startSha } = createSubjectRepo([]);
  const view = collectionView(filesWithWorker(frontmatter), { hostKeys: [], groups: [] });

  writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha, { arms: [{ model: "gpt-6.1-sol" }] }));
  const cells: CellResult[] = [];

  const broadcast = (message: { type: string; cell?: CellResult }) => {
    if (message.type === "experiment.cell" && message.cell) cells.push(message.cell);
  };

  await experimentRunCellHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => view, collectionDir, runEnv: env.runEnv, broadcast }, { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "gpt-6.1-sol", replicate: 1, permission: "acceptEdits" });
  await vi.waitUntil(() => cells.length === 1);

  return cells[0] as CellResult;
}

describe("experiment.run_cell of a codex cell that counts tokens and states no cost", () => {
  it("stores 0.092772 from the prices of 2 and 8 per million for 45382 input and 251 output tokens", async () => {
    const { cost_usd: costUsd, cost_source: costSource } = await codexCellWith(PRICED_WORKER);

    expect({ costUsd, costSource }).toEqual({ costUsd: 0.092772, costSource: "prices" });
  });

  it("stores no cost when the prices name another model", async () => {
    const other = PRICED_WORKER.replace("  gpt-6.1-sol:", "  gpt-other:");
    const cell = await codexCellWith(other);

    expect(cell).not.toHaveProperty("cost_usd");
  });
});

function filesWithWorker(frontmatter: string): CollectionFile[] {
  return cellCollectionFiles().map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Work {ticket} in {repo} with {note}.", frontmatter) } : file));
}
