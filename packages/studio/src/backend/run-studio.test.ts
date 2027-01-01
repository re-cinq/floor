import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { recordingLauncher } from "@floor/agent-runner/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VisitView } from "@re-cinq/floor-contracts";
import { closeServer } from "../shell/loopback-server.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import { canListenOn, floorEnvPathIn } from "../shell/studio-command-embedded-floor.fixtures.js";
import { heldPort, serversClosedTo, settledServerCount } from "../shell/studio-command.fixtures.js";
import { call, startAgentRun } from "./embedded-floor.fixtures.js";
import { localAgentTimingsOf, runStudio, type RunningStudio, type RunStudioOptions } from "./run-studio.js";
import { collectionOnDisk, openClient } from "./studio.fixtures.js";
import { agentMarkdown, WORKER_COLLECTION, WRITE_REVIEW_COLLECTION } from "./collection-view.fixtures.js";

const [{ text: writeReviewLine }] = WRITE_REVIEW_COLLECTION;
const reviewedByChecker = writeReviewLine.replace(/(review:[\s\S]*?agent_definition: )worker/, "$1checker");

let running: RunningStudio | undefined;
const holders: Server[] = [];

afterEach(async () => {
  await running?.close();
  running = undefined;
  await Promise.all(holders.splice(0).map(closeServer));
});

describe("runStudio", () => {
  it("launches the visit on the gemini launcher when launchers holds gemini and the agent station's model is gemini-2.5-pro", async () => {
    const geminiLauncher = recordingLauncher("recording gemini");
    const { launched } = geminiLauncher;

    running = await runStudio({ dir: collectionOnDisk(WORKER_COLLECTION), port: 0, floorPort: await vacantPort(), hostKeys: [], origins: [], launchers: { gemini: geminiLauncher }, agentTimings: { idleMs: 200, maxIdleMs: 200 } });
    const { floor } = running;
    const runId = await startAgentRun(floor, floor.token, undefined, "gemini-2.5-pro");

    await vi.waitUntil(() => launched.length > 0);
    const { items: visits } = (await (await call(floor, `/station-runs?run=${runId}`, {}, floor.token)).json()) as { items: VisitView[] };

    expect(launched).toEqual(visits.map(({ id }) => id));
  });

  it("rests the local agents 250 ms after an empty claim when no timings are given, and 40 ms when idleMs is 40", () => {
    expect([localAgentTimingsOf(undefined), localAgentTimingsOf({ idleMs: 40, maxIdleMs: 40 })]).toEqual([
      { idleMs: 250, maxIdleMs: 250 },
      { idleMs: 40, maxIdleMs: 40 },
    ]);
  });

  it("launches the visit within 1500 ms of the run's start when agentTimings is left out", async () => {
    const geminiLauncher = recordingLauncher("recording gemini");
    const { launched } = geminiLauncher;

    running = await runStudio({ dir: collectionOnDisk(WORKER_COLLECTION), port: 0, floorPort: await vacantPort(), hostKeys: [], origins: [], launchers: { gemini: geminiLauncher } });
    const { floor } = running;

    await startAgentRun(floor, floor.token, undefined, "gemini-2.5-pro");
    const launchedInTime = await vi.waitUntil(() => launched.length > 0, { timeout: 1500 }).catch(() => false);

    expect(launchedInTime).toBe(true);
  });

  it("answers gemini on a test box for the gemini-2.5-pro station and on this machine for the station with no model in test.preview when launchers holds gemini", async () => {
    const geminiLauncher = recordingLauncher("gemini on a test box");
    const dir = collectionOnDisk([
      { path: "flow/assembly-line.yaml", text: reviewedByChecker },
      { path: "flow/agents/worker.md", text: agentMarkdown("Write it.", "model: gemini-2.5-pro\n") },
      { path: "flow/agents/checker.md", text: agentMarkdown("Review it.") },
    ]);

    running = await runStudio({ dir, port: 0, floorPort: await vacantPort(), hostKeys: [], origins: [], launchers: { gemini: geminiLauncher }, agentTimings: { idleMs: 200, maxIdleMs: 200 } });
    const client = await openClient(running.url, { token: running.token });

    client.send({ id: "p1", type: "test.preview", line: "flow", entered: {} });
    const { result } = await client.nextOfType("result");

    expect((result as { whoAnswers: unknown }).whoAnswers).toEqual([
      { nodeId: "write", stationId: "write", answeredBy: { kind: "agent", vendor: "gemini", model: "gemini-2.5-pro", launcher: "gemini on a test box" } },
      { nodeId: "review", stationId: "review", answeredBy: { kind: "agent", vendor: "claude", launcher: "on this machine" } },
    ]);
  });

  it("rejects naming the vendors, frees the floor port, closes the studio and writes no floor.env when launchers holds llama", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const floorPort = await vacantPort();
    const serversBefore = await settledServerCount();

    const refusal = await runStudio({ dir, port: 0, floorPort, hostKeys: [], origins: [], launchers: { llama: recordingLauncher("recorder") } as unknown as RunStudioOptions["launchers"], agentTimings: { idleMs: 200, maxIdleMs: 200 } }).then(
      (started) => {
        running = started;

        return "started";
      },
      (cause: Error) => cause.message,
    );

    expect({ refusal, left: [existsSync(floorEnvPathIn(dir))], portFree: await canListenOn(floorPort), serversClosed: await serversClosedTo(serversBefore) }).toEqual({
      refusal: "no vendor llama: vendors are claude, codex, exec, gemini, opencode",
      left: [false],
      portFree: true,
      serversClosed: true,
    });
  });

  it("rejects naming the port, closes the studio and writes no floor.env when floorPort is held by another server", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const floorPort = await heldPort(holders);
    const serversBefore = await settledServerCount();

    const refusal = await runStudio({ dir, port: 0, floorPort, hostKeys: [], origins: [] }).then(
      (started) => {
        running = started;

        return "started";
      },
      (cause: Error) => cause.message,
    );

    expect({ refusal, left: [existsSync(floorEnvPathIn(dir))], serversClosed: await serversClosedTo(serversBefore) }).toEqual({
      refusal: `the floor port ${floorPort} is already in use`,
      left: [false],
      serversClosed: true,
    });
  });

  it("rejects naming the path and listens nowhere when dir is a file", async () => {
    const dir = join(collectionOnDisk(WORKER_COLLECTION), "flow", "assembly-line.yaml");
    const serversBefore = await settledServerCount();

    const refusal = await runStudio({ dir, port: 0, floorPort: await vacantPort(), hostKeys: [], origins: [] }).then(
      (started) => {
        running = started;

        return "started";
      },
      (cause: Error) => cause.message,
    );

    expect({ refusal, serversClosed: await serversClosedTo(serversBefore) }).toEqual({ refusal: `${dir} is not a directory`, serversClosed: true });
  });
});
