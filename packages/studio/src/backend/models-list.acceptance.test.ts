import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { agentMarkdown, lineYaml } from "./collection-view.fixtures.js";
import { isExecutable } from "./host-cli.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio } from "./studio.fixtures.js";

const NEWLINE = String.fromCharCode(10);
const scratches: string[] = [];

afterEach(async () => {
  await closeStartedStudios();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function createRepoWithCommit(): { repo: string; sha: string } {
  const repo = mkdtempSync(join(tmpdir(), "studio-models-repo-"));

  scratches.push(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "--allow-empty", "-m", "seed"], { cwd: repo });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();

  return { repo, sha };
}

const MODELS_RESULT = z.object({
  type: z.literal("result"),
  result: z.object({
    clis: z.array(z.object({ name: z.enum(["claude", "codex", "gemini"]), found: z.boolean() })),
    models: z.array(
      z.object({
        model: z.string(),
        vendor: z.string(),
        sources: z.array(z.enum(["cli", "agent", "prices", "experiment"])),
        price: z.object({ inputPerMillion: z.number(), outputPerMillion: z.number() }).optional(),
        efforts: z.array(z.enum(["low", "medium", "high"])),
        unavailable: z.string().optional(),
      }),
    ),
  }),
});

function writeJsonExperiment(dir: string, id: string, body: Record<string, unknown>): void {
  const folder = join(dir, "experiments", id);

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "experiment.json"), JSON.stringify({ id, ...body }, null, 2));
}

async function listModelsWith(dir: string, executables: Record<string, string>) {
  const studio = await startedStudio({ dir, origins: [], runEnv: isolatedCliEnv(executables) });
  const client = await openClient(studio.url, { token: studio.token });

  await client.next();
  client.send({ id: "m1", type: "models.list" });

  return MODELS_RESULT.parse(await client.nextOfType("result")).result;
}

function isolatedCliEnv(executables: Record<string, string>): Record<string, string> {
  const scratch = mkdtempSync(join(tmpdir(), "studio-models-cli-"));
  const bin = join(scratch, "bin");
  const directories = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const hostGit = directories.map((directory) => join(directory, "git")).find(isExecutable);
  const cleanDirectories = directories.filter((directory) => !["claude", "codex", "gemini"].some((cli) => isExecutable(join(directory, cli))));

  scratches.push(scratch);
  mkdirSync(bin);
  if (hostGit) symlinkSync(hostGit, join(bin, "git"));
  for (const [name, script] of Object.entries(executables)) writeFileSync(join(bin, name), script, { mode: 0o755 });

  return { PATH: [bin, ...cleanDirectories].join(delimiter) };
}

describe("models.list and experiment.plan model rules", () => {
  it("builds models.list from cli, agent, prices, and readable experiments, sorted by vendor and model with availability and efforts", async () => {
    const firstAgent = agentMarkdown(
      "Work {ticket}.",
      [
        "model: gpt-a",
        "model_fallback: gemini-x",
        "prices:",
        "  gpt-a:",
        "    input_per_million: 3",
        "    output_per_million: 15",
        "  opencode-x:",
        "    input_per_million: 1",
        "    output_per_million: 2",
        "  exec:",
        "    input_per_million: 0",
        "    output_per_million: 0",
        "",
      ].join(NEWLINE),
    );
    const secondAgent = agentMarkdown(
      "Check {ticket}.",
      ["prices:", "  gpt-a:", "    input_per_million: 9", "    output_per_million: 99", ""].join(NEWLINE),
    );
    const dir = collectionOnDisk([
      { path: "alpha-flow/assembly-line.yaml", text: lineYaml("alpha-flow", "a-worker") },
      { path: "alpha-flow/agents/a-worker.md", text: firstAgent },
      { path: "beta-flow/assembly-line.yaml", text: lineYaml("beta-flow", "b-worker") },
      { path: "beta-flow/agents/b-worker.md", text: secondAgent },
    ]);

    scratches.push(dir);
    const { repo, sha } = createRepoWithCommit();

    writeJsonExperiment(dir, "good", {
      line: "alpha-flow",
      station: "work",
      runs_on: "local",
      subject: { repo, checks: [] },
      tasks: [{ id: "t-1", start_sha: sha, needs: { ticket: { value: "hi" } } }],
      arms: [{ model: "claude-added" }],
      replicates: 1,
      parallel: 1,
      budget_usd: 10,
      judge: { model: "claude-opus-5-5" },
    });
    mkdirSync(join(dir, "experiments", "broken"), { recursive: true });
    writeFileSync(join(dir, "experiments", "broken", "experiment.json"), "{ not valid json");

    const workingCodex = [
      "#!/bin/sh",
      `if [ "$1" = "debug" ] && [ "$2" = "models" ]; then echo '{"models":[{"slug":"gpt-a","visibility":"list"},{"slug":"gpt-b","visibility":"hide"}]}'; exit 0; fi`,
      "exit 1",
      "",
    ].join(NEWLINE);
    const firstAnswer = await listModelsWith(dir, { claude: ["#!/bin/sh", "exit 0", ""].join(NEWLINE), codex: workingCodex });
    const secondAnswer = await listModelsWith(dir, { claude: ["#!/bin/sh", "exit 0", ""].join(NEWLINE), codex: ["#!/bin/sh", "exit 1", ""].join(NEWLINE) });
    const failingGptA = secondAnswer.models.find((row) => row.model === "gpt-a");

    expect({
      clis: firstAnswer.clis,
      hasHiddenSlug: firstAnswer.models.some((row) => row.model === "gpt-b"),
      order: firstAnswer.models.map((row) => `${row.vendor}:${row.model}`),
      gptA: firstAnswer.models.find((row) => row.model === "gpt-a"),
      claudeAdded: firstAnswer.models.find((row) => row.model === "claude-added"),
      geminiX: firstAnswer.models.find((row) => row.model === "gemini-x"),
      opencodeX: firstAnswer.models.find((row) => row.model === "opencode-x"),
      execRow: firstAnswer.models.find((row) => row.model === "exec"),
      gptAWhenCodexFails: failingGptA?.sources,
    }).toEqual({
      clis: expect.arrayContaining([
        { name: "claude", found: true },
        { name: "codex", found: true },
        { name: "gemini", found: false },
      ]),
      hasHiddenSlug: false,
      order: ["claude:claude-added", "codex:gpt-a", "exec:exec", "gemini:gemini-x", "opencode:opencode-x"],
      gptA: {
        model: "gpt-a",
        vendor: "codex",
        sources: ["cli", "agent", "prices"],
        price: { inputPerMillion: 3, outputPerMillion: 15 },
        efforts: ["low", "medium", "high"],
      },
      claudeAdded: {
        model: "claude-added",
        vendor: "claude",
        sources: ["experiment"],
        efforts: ["low", "medium", "high"],
      },
      geminiX: {
        model: "gemini-x",
        vendor: "gemini",
        sources: ["agent"],
        efforts: [],
        unavailable: "gemini is not on the PATH",
      },
      opencodeX: {
        model: "opencode-x",
        vendor: "opencode",
        sources: ["prices"],
        price: { inputPerMillion: 1, outputPerMillion: 2 },
        efforts: [],
        unavailable: "Studio cannot run opencode models",
      },
      execRow: {
        model: "exec",
        vendor: "exec",
        sources: ["prices"],
        price: { inputPerMillion: 0, outputPerMillion: 0 },
        efforts: [],
        unavailable: "Studio cannot run exec models",
      },
      gptAWhenCodexFails: ["agent", "prices"],
    });
  });

  it("refuses experiment.plan for empty or duplicate arms and lists missing-price arm models in Plan.estimate.unpriced", async () => {
    const pricedAgent = agentMarkdown(
      "Work {ticket}.",
      ["prices:", "  gpt-a:", "    input_per_million: 3", "    output_per_million: 15", ""].join(NEWLINE),
    );
    const dir = collectionOnDisk([
      { path: "flow/assembly-line.yaml", text: lineYaml("flow", "worker") },
      { path: "flow/agents/worker.md", text: pricedAgent },
    ]);

    scratches.push(dir);
    const { repo, sha } = createRepoWithCommit();
    const common = {
      line: "flow",
      station: "work",
      runs_on: "local",
      subject: { repo, checks: [] },
      tasks: [{ id: "t-1", start_sha: sha, needs: { ticket: { value: "hi" } } }],
      replicates: 1,
      parallel: 1,
      budget_usd: 10,
      judge: { model: "claude-opus-5-5" },
    };

    writeJsonExperiment(dir, "empty-arms", { ...common, arms: [] });
    writeJsonExperiment(dir, "dup-arms", { ...common, arms: [{ model: "gpt-a", effort: "high" }, { model: "gpt-a", effort: "high" }] });
    writeJsonExperiment(dir, "mixed-pricing", { ...common, arms: [{ model: "gpt-a" }, { model: "claude-unpriced" }] });

    const studio = await startedStudio({ dir, origins: [] });
    const client = await openClient(studio.url, { token: studio.token });

    await client.next();
    client.send({ id: "p-empty", type: "experiment.plan", experiment_id: "empty-arms" });
    const emptyPlan = await client.next();

    client.send({ id: "p-dup", type: "experiment.plan", experiment_id: "dup-arms" });
    const dupPlan = await client.next();

    client.send({ id: "p-mixed", type: "experiment.plan", experiment_id: "mixed-pricing" });
    const mixedPlan = await client.next();

    expect({ emptyPlan, dupPlan, mixedPlan }).toMatchObject({
      emptyPlan: { id: "p-empty", type: "refused", reason: expect.stringContaining("pick at least one model") },
      dupPlan: { id: "p-dup", type: "refused", reason: expect.stringContaining("gpt-a is picked twice") },
      mixedPlan: { id: "p-mixed", type: "result", result: { estimate: { waves: 2, maxCostUsd: 10, unpriced: ["claude-unpriced"] } } },
    });
  });
});
