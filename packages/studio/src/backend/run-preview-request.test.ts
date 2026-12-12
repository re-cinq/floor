import { rmSync } from "node:fs";
import { LOCAL_CLI_LAUNCHER_NAME } from "@floor/agent-runner";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentMarkdown, lineYaml, WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { collectionView } from "./collection-view.js";
import { readCollectionView } from "./read-collection-view.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { previewOf, runPreviewHandler } from "./run-preview-request.js";
import { collectionOnDisk } from "./studio.fixtures.js";

describe("previewOf", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses to preview flow/ghost with 'line flow has no node ghost' when the handed collection has only work", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    try {
      const view = await readCollectionView(dir, []);

      await expect(previewOf(view, { line: "flow", node: "ghost", fixture: {}, folder: "/tmp/run-1", permission: "acceptEdits" })).rejects.toThrow(new Refusal("line flow has no node ghost"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("has no blockers for the folder ~/run-1 when home is /home/ada", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    try {
      vi.stubEnv("HOME", "/home/ada");
      const view = await readCollectionView(dir, []);

      await expect(previewOf(view, { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "~/run-1", permission: "acceptEdits" })).resolves.toMatchObject({ preview: { blockers: [] } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders 'Rework ENG-1 from the snapshot.' for flow/work with ticket ENG-1 when the handed collection's worker prompt says so", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION.map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Rework {ticket} from the snapshot.") } : file)));

    try {
      const view = await readCollectionView(dir, []);

      await expect(previewOf(view, { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits" })).resolves.toMatchObject({ preview: { prompt: "Rework ENG-1 from the snapshot.", blockers: [] } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("previewOf agent without a file", () => {
  it("previews flow/work with an empty prompt and no blockers when its agent_definition names ghost and the collection has no ghost.md", async () => {
    const view = collectionView([{ path: "flow/assembly-line.yaml", text: lineYaml("flow", "ghost") }], { hostKeys: [], groups: [] });

    await expect(previewOf(view, { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits" })).resolves.toMatchObject({ preview: { prompt: "", env: {}, blockers: [] } });
  });
});

describe("runPreviewHandler", () => {
  it("blocks with 'opencode/qwen3 runs through opencode on a test box; use Test locally to run it' when the context registers that launcher for an opencode/qwen3 node", async () => {
    const opencodeView = collectionView(WORKER_COLLECTION.map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Work {ticket}.", "model: opencode/qwen3\n") } : file)), { hostKeys: [], groups: [] });
    const context = { ...IDLE_CONTEXT, readCollection: async () => opencodeView, launcherNameFor: () => "opencode on a test box" };

    await expect(runPreviewHandler.handle(context, { id: "1", type: "run.preview", line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits" })).resolves.toMatchObject({
      blockers: ["opencode/qwen3 runs through opencode on a test box; use Test locally to run it"],
    });
  });

  it("blocks with 'the studio runs claude, codex and gemini agents; opencode/qwen3 is an opencode model' when the context names the local CLI launcher for an opencode/qwen3 node", async () => {
    const opencodeView = collectionView(WORKER_COLLECTION.map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Work {ticket}.", "model: opencode/qwen3\n") } : file)), { hostKeys: [], groups: [] });
    const context = { ...IDLE_CONTEXT, readCollection: async () => opencodeView, launcherNameFor: () => LOCAL_CLI_LAUNCHER_NAME };

    await expect(runPreviewHandler.handle(context, { id: "1", type: "run.preview", line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits" })).resolves.toMatchObject({
      blockers: ["the studio runs claude, codex and gemini agents; opencode/qwen3 is an opencode model"],
    });
  });
});

describe("previewOf station", () => {
  const RESULT_REQUIRED_COLLECTION = WORKER_COLLECTION.map((file) => (file.path === "flow/assembly-line.yaml" ? { ...file, text: file.text.replace("    kind: agent\n", "    kind: agent\n    result_required: true\n") } : file));

  it.each([
    { stationFile: "says result_required: true", files: RESULT_REQUIRED_COLLECTION, resultRequired: true },
    { stationFile: "says nothing of a result", files: WORKER_COLLECTION, resultRequired: undefined },
  ])("previews flow/work with resultRequired $resultRequired when its station $stationFile", async ({ files, resultRequired }) => {
    const { station } = await previewOf(collectionView(files, { hostKeys: [], groups: [] }), { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits" });

    expect({ kind: station.kind, resultRequired: station.resultRequired }).toEqual({ kind: "agent", resultRequired });
  });
});

describe("previewOf model and effort override", () => {
  const SONNET_VIEW = collectionView(
    WORKER_COLLECTION.map((file) => (file.path === "flow/agents/worker.md" ? { ...file, text: agentMarkdown("Work {ticket}.", "model: claude-sonnet-5-5\n") } : file)),
    { hostKeys: [], groups: [] },
  );

  it("uses a non-empty request model and effort over the agent file model and falls back when model is empty", async () => {
    const overridden = await previewOf(SONNET_VIEW, { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits", model: "claude-haiku-5-5", effort: "high" });
    const fallback = await previewOf(SONNET_VIEW, { line: "flow", node: "work", fixture: { ticket: "ENG-1" }, folder: "/tmp/run-1", permission: "acceptEdits", model: "" });

    expect({ overriddenModel: overridden.model, overriddenEffort: overridden.effort, fallbackModel: fallback.model, fallbackEffort: fallback.effort }).toEqual({
      overriddenModel: "claude-haiku-5-5",
      overriddenEffort: "high",
      fallbackModel: "claude-sonnet-5-5",
      fallbackEffort: undefined,
    });
  });
});
