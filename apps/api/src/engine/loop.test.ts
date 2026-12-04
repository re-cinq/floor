import { describe, expect, it } from "vitest";
import { acquireLease, type Lease } from "@floor/store";
import { outcomeOnceSettled, setupTestServer } from "../test-server.js";
import { MARKER_LINE } from "./lines.fixtures.js";
import { FloorLoop } from "./loop.js";

const { deps, loop, pool } = setupTestServer();

const CONTENDED_KEY = 0x636f6e74n;
const POLL_MS = 20;

async function startMarkers(): Promise<string> {
  await deps().definitions.put("line", "markers", MARKER_LINE);
  const { run } = await deps().runs.start({ lineId: "markers", repo: "r", startItems: {} });

  return run.id;
}

function loopRecording(calls: string[], acquireLease: () => Promise<Lease | null>): FloorLoop {
  return new FloorLoop({
    acquireLease,
    dispatcher: { tick: async () => calls.push("tick") && 0 },
    sweeper: { sweep: async () => calls.push("sweep") },
    now: deps().now,
    pollMs: POLL_MS,
    sweepMs: 0,
  });
}

function contender(calls: string[]): FloorLoop {
  return loopRecording(calls, () => acquireLease(pool(), CONTENDED_KEY));
}

describe("FloorLoop.pass", () => {
  it("walks a started run to its end in one pass", async () => {
    const runId = await startMarkers();

    await loop().pass();
    const run = await deps().runs.get(runId);

    expect(run!.outcome).toBe("success");
  });

  it("does no work while another instance holds the lease", async () => {
    const holderCalls: string[] = [];
    const idleCalls: string[] = [];
    const holder = contender(holderCalls);

    await holder.pass();
    await contender(idleCalls).pass();
    await holder.stop();

    expect({ holderCalls, idleCalls }).toEqual({ holderCalls: ["tick", "sweep"], idleCalls: [] });
  });

  it("does no work when its lease source answers no lease", async () => {
    const calls: string[] = [];
    const leaseless = loopRecording(calls, async () => null);

    await leaseless.pass();

    expect(calls).toEqual([]);
  });

  it("takes over once the holder stops", async () => {
    const calls: string[] = [];
    const holder = contender([]);
    const successor = contender(calls);

    await holder.pass();
    await holder.stop();
    await successor.pass();
    await successor.stop();

    expect(calls).toEqual(["tick", "sweep"]);
  });

  it("asks the lease source again when its lease is no longer held", async () => {
    const calls: string[] = [];
    const leases: Lease[] = [
      { isHeld: async () => false, release: async () => {} },
      { isHeld: async () => true, release: async () => {} },
    ];
    let asked = 0;
    const losing = loopRecording(calls, async () => leases[asked++] ?? null);

    await losing.pass();
    await losing.pass();

    expect({ asked, calls }).toEqual({ asked: 2, calls: ["tick", "sweep", "tick", "sweep"] });
  });

  it("does no work once its lease is lost and the lease source answers no lease", async () => {
    const calls: string[] = [];
    const leases: Lease[] = [{ isHeld: async () => false, release: async () => {} }];
    let asked = 0;
    const evicted = loopRecording(calls, async () => leases[asked++] ?? null);

    await evicted.pass();
    await evicted.pass();

    expect({ asked, calls, holdsLease: evicted.holdsLease() }).toEqual({ asked: 2, calls: ["tick", "sweep"], holdsLease: false });
  });
});

describe("FloorLoop.pass: the reaper", () => {
  const OLD = new Date("2025-12-01T00:00:00Z");

  async function storedLongAgo(contents: string): Promise<string> {
    const { hash } = await deps().blobs.put(Buffer.from(contents));

    await pool().query("update blobs set created_at = $2 where hash = $1", [hash, OLD]);

    return hash;
  }

  it("deletes a blob nothing names, once it is more than a day old", async () => {
    const orphan = await storedLongAgo("orphan");

    await loop().pass();

    expect(await deps().blobs.get(orphan)).toBeNull();
  });

  it("leaves a blob stored today, which a visit still running may yet name", async () => {
    const { hash } = await deps().blobs.put(Buffer.from("fresh"));

    await loop().pass();

    expect(await deps().blobs.get(hash)).not.toBeNull();
  });
});

describe("FloorLoop.pass: the event retention", () => {
  const SETTLED_LONG_AGO = new Date("2025-01-01T00:00:00Z");
  const SETTLED_YESTERDAY = new Date("2025-12-31T00:00:00Z");

  async function settledRunWithEvents(finishedAt: Date): Promise<string> {
    const runId = await startMarkers();

    await loop().pass();
    await deps().events.enqueue({ name: "github.pull_request.opened", payload: {}, runId, dedupeKey: `late:${runId}` });
    await pool().query("update assembly_runs set finished_at = $2 where id = $1", [runId, finishedAt]);

    return runId;
  }

  async function namesOfRun(runId: string): Promise<string[]> {
    const events = await deps().events.listByRun(runId);

    return events.map((event) => event.name).sort();
  }

  it("deletes the events of a run settled over 30 days ago, and keeps its internal ones", async () => {
    const runId = await settledRunWithEvents(SETTLED_LONG_AGO);

    await loop().pass();

    expect(await namesOfRun(runId)).toEqual(["internal.run.settled", "internal.run.started"]);
  });

  it("keeps every event of a run that settled yesterday", async () => {
    const runId = await settledRunWithEvents(SETTLED_YESTERDAY);
    const before = await namesOfRun(runId);

    await loop().pass();

    expect(await namesOfRun(runId)).toEqual(before);
  });
});

describe("FloorLoop.start", () => {
  it("settles a run started while it is running, with nobody calling pass", async () => {
    loop().start();
    const runId = await startMarkers();

    const outcome = await outcomeOnceSettled(deps(), runId);

    await loop().stop();

    expect(outcome).toBe("success");
  });

  it("keeps going after a pass that throws", async () => {
    const calls: string[] = [];
    const flaky = new FloorLoop({
      acquireLease: () => acquireLease(pool(), CONTENDED_KEY),
      dispatcher: { tick: async () => (calls.push("tick") === 1 ? Promise.reject(new Error("database blinked")) : 0) },
      sweeper: { sweep: async () => 0 },
      now: deps().now,
      pollMs: 1,
      sweepMs: 0,
    });

    flaky.start();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await flaky.stop();

    expect(calls.length).toBeGreaterThan(1);
  });

  it("does no work and reports each pass when its lease source throws", async () => {
    const calls: string[] = [];
    const errors: string[] = [];
    const blind = new FloorLoop({
      acquireLease: async () => {
        throw new Error("database gone");
      },
      dispatcher: { tick: async () => calls.push("tick") && 0 },
      sweeper: { sweep: async () => calls.push("sweep") },
      now: deps().now,
      pollMs: 1,
      sweepMs: 0,
      onError: (error) => errors.push((error as Error).message),
    });

    blind.start();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await blind.stop();

    expect({ calls, errors: errors.slice(0, 2) }).toEqual({ calls: [], errors: ["database gone", "database gone"] });
  });
});
