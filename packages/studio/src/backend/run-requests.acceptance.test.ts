import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { agentMarkdown, WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { closeStartedStudios, collectionOnDisk, connectedTo, fakeClaudeScratch, openClient, runIdOf, startedStudio } from "./studio.fixtures.js";

const WORKER_WITH_MODEL = WORKER_COLLECTION.map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Work {ticket}.", ["model: claude-sonnet-5-5", ""].join("\n")) } : file));

const BASE_PREVIEW = {
  type: "run.preview",
  line: "flow",
  node: "work",
  fixture: { ticket: "ENG-1" },
  folder: "/tmp/run-1",
  permission: "acceptEdits",
} as const;

const commandResultSchema = z.object({ type: z.literal("result"), result: z.object({ command: z.array(z.string()) }) });
const runRecordSchema = z.looseObject({ model: z.string().optional(), effort: z.string().optional() });

afterEach(closeStartedStudios);

async function previewWith(extra: Record<string, unknown>) {
  const { dir, client } = await connectedTo(WORKER_WITH_MODEL);

  try {
    await client.next();
    client.send({ id: "p1", ...BASE_PREVIEW, ...extra });

    return await client.next();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function commandOf(answer: unknown): string[] {
  const { result } = commandResultSchema.parse(answer);

  return result.command;
}

describe("single-station run model and effort override", () => {
  it("overrides the agent file model with claude-haiku-5-5 on run.preview", async () => {
    const command = commandOf(await previewWith({ model: "claude-haiku-5-5" })).join(" ");

    expect({ hasHaiku: command.includes("--model claude-haiku-5-5"), hasSonnet: command.includes("claude-sonnet-5-5") }).toEqual({
      hasHaiku: true,
      hasSonnet: false,
    });
  });

  it("switches vendor and command to codex exec when overridden to gpt-6", async () => {
    const command = commandOf(await previewWith({ model: "gpt-6" }));

    expect({ head: command.slice(0, 2), joined: command.join(" ") }).toEqual({
      head: ["codex", "exec"],
      joined: expect.stringContaining("--model gpt-6"),
    });
  });

  it("adds --effort high right after --model claude-haiku-5-5 for claude", async () => {
    const command = commandOf(await previewWith({ model: "claude-haiku-5-5", effort: "high" })).join(" ");

    expect(command).toContain("--model claude-haiku-5-5 --effort high");
  });

  it("adds -c model_reasoning_effort=low right after --model gpt-6 for codex", async () => {
    const command = commandOf(await previewWith({ model: "gpt-6", effort: "low" })).join(" ");

    expect(command).toContain("--model gpt-6 -c model_reasoning_effort=low");
  });

  it("blocks gemini with effort on run.preview and refuses run.start with the same text", async () => {
    const { dir, client } = await connectedTo(WORKER_WITH_MODEL);

    try {
      await client.next();
      client.send({ id: "p1", ...BASE_PREVIEW, model: "gemini-2.5-pro", effort: "medium" });
      const preview = await client.next();

      client.send({ id: "s1", ...BASE_PREVIEW, type: "run.start", model: "gemini-2.5-pro", effort: "medium" });
      const start = await client.next();

      expect({ preview, start }).toMatchObject({
        preview: { type: "result", result: { blockers: expect.arrayContaining(["gemini takes no effort; clear Effort to run gemini-2.5-pro"]) } },
        start: { id: "s1", type: "refused", reason: expect.stringContaining("gemini takes no effort; clear Effort to run gemini-2.5-pro") },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks unsupported model opencode-x on run.preview", async () => {
    const answer = await previewWith({ model: "opencode-x" });

    expect(answer).toMatchObject({
      type: "result",
      result: { blockers: expect.arrayContaining(["the studio runs claude, codex and gemini agents; opencode-x is an opencode model"]) },
    });
  });

  it("falls back to the agent file model claude-sonnet-5-5 when model is empty", async () => {
    const { dir, client } = await connectedTo(WORKER_WITH_MODEL);

    try {
      await client.next();
      client.send({ id: "p1", ...BASE_PREVIEW });
      const baseCommand = commandOf(await client.next());

      client.send({ id: "p2", ...BASE_PREVIEW, model: "" });
      const emptyCommand = commandOf(await client.next());

      expect({ emptyCommand, joined: emptyCommand.join(" ") }).toEqual({
        emptyCommand: baseCommand,
        joined: expect.stringContaining("--model claude-sonnet-5-5"),
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes model and effort to runs/<run>.json without modifying the agent file", async () => {
    const dir = collectionOnDisk(WORKER_WITH_MODEL);
    const resultLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join("\n") });
    const { scratch, runEnv } = fakeClaudeScratch("floor-run-override-", ["#!/bin/sh", `printf '%s\\n' '${resultLine}'`, ""].join("\n"));
    const agentPath = join(dir, "flow/agents/worker.md");
    const agentBefore = readFileSync(agentPath);

    try {
      const studio = await startedStudio({ dir, runEnv });
      const client = await openClient(studio.url, { token: studio.token });

      await client.next();
      client.send({ id: "s1", type: "run.start", line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: join(scratch, "run-override"), permission: "acceptEdits", model: "claude-haiku-5-5", effort: "high" });
      const overrideRun = runIdOf(await client.nextOfType("result"));

      await client.nextOfType("run.ended");

      client.send({ id: "s2", type: "run.start", line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: join(scratch, "run-default"), permission: "acceptEdits" });
      const defaultRun = runIdOf(await client.nextOfType("result"));

      await client.nextOfType("run.ended");

      const overrideRecord = runRecordSchema.parse(JSON.parse(readFileSync(join(dir, ".floor-studio", "runs", `${overrideRun}.json`), "utf8")));
      const defaultRecord = runRecordSchema.parse(JSON.parse(readFileSync(join(dir, ".floor-studio", "runs", `${defaultRun}.json`), "utf8")));
      const agentAfter = readFileSync(agentPath);

      expect({
        overrideModel: overrideRecord.model,
        overrideEffort: overrideRecord.effort,
        defaultModel: defaultRecord.model,
        defaultHasEffort: "effort" in defaultRecord,
        agentUnchanged: agentAfter.equals(agentBefore),
      }).toEqual({
        overrideModel: "claude-haiku-5-5",
        overrideEffort: "high",
        defaultModel: "claude-sonnet-5-5",
        defaultHasEffort: false,
        agentUnchanged: true,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
