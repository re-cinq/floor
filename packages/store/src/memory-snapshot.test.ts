import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REVIEWER_AGENT_DEFINITION, REVIEW_LINE, REVIEW_STATION, startItems } from "./assembly-run-store.fixtures.js";
import { createMemoryStores, type MemoryState, type MemoryStores } from "./memory-stores.js";
import { loadSnapshot, saveSnapshot, stopRunningAgents } from "./memory-snapshot.js";
import type { LineBody, StationBody } from "./types.js";

const NOW = new Date("2026-12-05T08:00:00.000Z");
const SUBSYSTEM = { version: "0.19.0", clis: { claude: "2.1.311", codex: "0.167.1", gemini: "0.62.0", opencode: "1.2.0" } };

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "memory-snapshot-"));
  file = path.join(folder, "floor-state.json");
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

function emptyState(): MemoryState {
  return createMemoryStores({ now: () => NOW }).state;
}

async function seededStores() {
  const stores = createMemoryStores({ now: () => NOW });
  const definitions = stores.definitions();
  await definitions.put("line", "code-review", REVIEW_LINE);
  await definitions.put("station", "review", REVIEW_STATION);
  await definitions.put("agent_definition", "reviewer", REVIEWER_AGENT_DEFINITION);
  const { hash } = await stores.blobs().put(Buffer.from("hello bytes"), "text/plain");
  const { run } = await stores.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
  const { visit } = await stores.runs().openVisit(run.id, "review", 1);
  await stores.records().append(visit.id, [{ kind: "log", body: { line: "hi" }, occurredAt: NOW }]);
  await stores.clusters().register("east", ["kind:agent"], { build: "abc123", subsystem: SUBSYSTEM });

  return { stores, hash, runId: run.id, visitId: visit.id };
}

const MIXED_LINE: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [{ id: "work", station: "worker" }, { id: "approve", station: "approver" }, { id: "ingest", station: "intake" }, { id: "audit", station: "worker" }, { id: "done" }],
  edges: [{ from: "work", to: "done", on: "success" }],
};
const MIXED_STATIONS: Record<string, StationBody> = {
  worker: { kind: "agent", agentDefinition: "reviewer", outcomes: ["success", "failed"], needs: [], produces: [] },
  approver: { kind: "human", outcomes: ["success"], needs: [], produces: [] },
  intake: { kind: "service", outcomes: ["success"], needs: [], produces: [] },
};

async function mixedStores() {
  const stores = createMemoryStores({ now: () => NOW });
  const definitions = stores.definitions();
  await definitions.put("line", "mixed", MIXED_LINE);
  await definitions.put("agent_definition", "reviewer", REVIEWER_AGENT_DEFINITION);
  await Promise.all(Object.entries(MIXED_STATIONS).map(([id, body]) => definitions.put("station", id, body)));
  const { run } = await stores.runs().start({ lineId: "mixed", repo: null, startItems: {} });
  const open = async (nodeId: string) => (await stores.runs().openVisit(run.id, nodeId, 1)).visit.id;

  return { stores, open, runId: run.id };
}

describe("stopRunningAgents", () => {
  it("answers nothing to do when no runs exist", async () => {
    expect(await stopRunningAgents(createMemoryStores({ now: () => NOW }))).toEqual([]);
  });

  it.each([
    { kind: "human", nodeId: "approve" },
    { kind: "service", nodeId: "ingest" },
  ])("leaves an open $kind visit open", async ({ nodeId }) => {
    const { stores, open } = await mixedStores();
    const visitId = await open(nodeId);

    const stopped = await stopRunningAgents(stores);

    expect({ stopped, report: (await stores.runs().visit(visitId))?.report }).toEqual({ stopped: [], report: null });
  });

  it.each([
    {
      name: "an already reported agent visit as reported",
      leave: (stores: MemoryStores, { visitId }: { visitId: string; runId: string }) => stores.runs().report(visitId, { outcome: "success" }),
      report: { outcome: "success" },
    },
    {
      name: "an open agent visit of a cancelled run as cancel left it",
      leave: (stores: MemoryStores, { runId }: { visitId: string; runId: string }) => stores.runs().cancel(runId, "no longer needed"),
      report: null,
    },
  ])("leaves $name", async ({ leave, report }) => {
    const { stores, open, runId } = await mixedStores();
    const visitId = await open("work");
    await leave(stores, { visitId, runId });

    const stopped = await stopRunningAgents(stores);

    expect({ stopped, report: (await stores.runs().visit(visitId))?.report }).toEqual({ stopped: [], report });
  });

  it("reports both open agent visits failed and settles the run when failed has no route", async () => {
    const { stores, open, runId } = await mixedStores();
    const visitIds = [await open("work"), await open("audit")];

    const stopped = await stopRunningAgents(stores);

    const reports = await Promise.all(visitIds.map(async (id) => (await stores.runs().visit(id))?.report));
    expect({ stopped, reports, isRunFinished: (await stores.runs().get(runId))?.finishedAt !== null }).toEqual({
      stopped: visitIds,
      reports: [
        { outcome: "failed", error: "Studio stopped" },
        { outcome: "failed", error: "Studio stopped" },
      ],
      isRunFinished: true,
    });
  });

  it("reports an open agent visit failed with Studio stopped", async () => {
    const { stores, open } = await mixedStores();
    const visitId = await open("work");

    const stopped = await stopRunningAgents(stores);

    expect({ stopped, report: (await stores.runs().visit(visitId))?.report }).toEqual({
      stopped: [visitId],
      report: { outcome: "failed", error: "Studio stopped" },
    });
  });
});

describe("loadSnapshot", () => {
  it("loads an empty state with no warning when no file exists", async () => {
    expect(await loadSnapshot(file)).toEqual({ state: emptyState(), warning: null });
  });

  it.each([
    { shape: "not JSON", content: "{not json" },
    { shape: "an array", content: "[]" },
    { shape: "a runs value that is a number", content: '{"runs": 3}' },
    { shape: "the seven keys each an empty object", content: '{"events":{},"blobs":{},"records":{},"definitions":{},"runs":{},"journal":{},"clusters":{}}' },
  ])("loads an empty state with a warning naming the file when the JSON is $shape", async ({ content }) => {
    await writeFile(file, content);
    const { state, warning } = await loadSnapshot(file);

    expect({ state, warning: warning?.includes(file) }).toEqual({ state: emptyState(), warning: true });
  });

  it("rejects with EISDIR when the path is a directory", async () => {
    await expect(loadSnapshot(folder)).rejects.toMatchObject({ code: "EISDIR" });
  });
});

describe("loadSnapshot of a blob section with no uploads", () => {
  it("loads hello bytes with no warning and records an upload of note.md afterwards", async () => {
    const { stores, hash, visitId } = await seededStores();
    delete (stores.state.blobs as { uploads?: unknown }).uploads;
    await saveSnapshot(file, stores.state);

    const { state, warning } = await loadSnapshot(file);
    const blobs = createMemoryStores({ now: () => NOW, state }).blobs();
    const note = await blobs.putForVisit(visitId, Buffer.from("note.md"));

    expect({
      warning,
      held: (await blobs.get(hash))?.bytes.toString(),
      uploaded: await blobs.wasUploadedBy(visitId, note.hash),
    }).toEqual({ warning: null, held: "hello bytes", uploaded: true });
  });
});

describe("loadSnapshot of a visit's upload", () => {
  it("still knows the visit uploaded note.md after a save and load", async () => {
    const { stores, visitId } = await seededStores();
    const { hash } = await stores.blobs().putForVisit(visitId, Buffer.from("note.md"));
    await saveSnapshot(file, stores.state);

    const { state, warning } = await loadSnapshot(file);
    const restored = createMemoryStores({ now: () => NOW, state }).blobs();

    expect({ warning, uploaded: await restored.wasUploadedBy(visitId, hash) }).toEqual({ warning: null, uploaded: true });
  });
});

describe("loadSnapshot of claimed events", () => {
  const clockAt = (time: string) => () => new Date(`2026-12-05T${time}:00Z`);
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };

  async function claimedByA() {
    const stores = createMemoryStores({ now: () => NOW });
    const { id } = await stores.events(clockAt("08:00")).enqueue({ name: "station_run.dispatch", payload: {} });
    await stores.events(clockAt("08:00")).claim({ ...dispatch, claimedBy: "worker-a" });

    return { stores, id };
  }

  async function reloaded(state: MemoryState) {
    await saveSnapshot(file, state);
    const loaded = await loadSnapshot(file);
    const restored = createMemoryStores({ now: () => NOW, state: loaded.state });
    const claimByB = async (time: string) => (await restored.events(clockAt(time)).claim({ ...dispatch, claimedBy: "worker-b" })).map((event) => event.id);

    return { warning: loaded.warning, claimByB };
  }

  it("keeps a dispatch claimed at 08:00 and renewed at 08:04 from worker B at 08:06 after a save and load", async () => {
    const { stores, id } = await claimedByA();
    await stores.events(clockAt("08:04")).renew(id, "worker-a");

    const { warning, claimByB } = await reloaded(stores.state);

    expect({ warning, takenAt0806: await claimByB("08:06"), takenAt0810: await claimByB("08:10") }).toEqual({ warning: null, takenAt0806: [], takenAt0810: [id] });
  });

  it("gives worker B at 08:06 a dispatch claimed at 08:00 in a snapshot saved with no renewals", async () => {
    const { stores, id } = await claimedByA();
    const { events: eventState } = stores.state;
    delete eventState.renewals;

    const { warning, claimByB } = await reloaded(stores.state);

    expect({ warning, takenAt0806: await claimByB("08:06") }).toEqual({ warning: null, takenAt0806: [id] });
  });
});

describe("saveSnapshot", () => {
  it("creates the folder when it does not exist", async () => {
    const nested = path.join(folder, "missing", ".floor-studio", "floor-state.json");
    await saveSnapshot(nested, emptyState());

    expect((await loadSnapshot(nested)).warning).toEqual(null);
  });

  it("leaves the old file whole when the next save cannot be serialised", async () => {
    const { stores } = await seededStores();
    await saveSnapshot(file, stores.state);
    const before = await readFile(file, "utf8");
    const unserialisable = { ...stores.state, events: { ...stores.state.events, broken: 1n } } as unknown as MemoryState;

    const outcome = await saveSnapshot(file, unserialisable).then(
      () => "saved",
      () => "rejected",
    );

    expect({ outcome, file: await readFile(file, "utf8") }).toEqual({ outcome: "rejected", file: before });
  });

  it("keeps the old file bytes when the temp file cannot be written", async () => {
    const { stores } = await seededStores();
    await saveSnapshot(file, stores.state);
    const before = await readFile(file);
    await mkdir(`${file}.tmp-${process.pid}`);

    const outcome = await saveSnapshot(file, emptyState()).then(
      () => "saved",
      () => "rejected",
    );

    expect({ outcome, file: await readFile(file) }).toEqual({ outcome: "rejected", file: before });
  });

  it("leaves no temp file behind when the rename fails", async () => {
    await mkdir(file);
    await writeFile(path.join(file, "occupant"), "x");

    const outcome = await saveSnapshot(file, emptyState()).then(
      () => "saved",
      () => "rejected",
    );

    expect({ outcome, tempFiles: (await readdir(folder)).filter((name) => name.includes(".tmp-")) }).toEqual({ outcome: "rejected", tempFiles: [] });
  });

  it("round trips user data shaped like a date, map or bytes tag as plain objects", async () => {
    const lookalikes = { when: { $date: "2026-01-01T00:00:00.000Z" }, pairs: { $map: [] }, raw: { $bytes: "aGk=" } };
    const { stores, visitId } = await seededStores();
    await stores.definitions().put("station", "lookalike", { ...REVIEW_STATION, settings: { nested: lookalikes } } as StationBody);
    await stores.records().append(visitId, [{ kind: "log", body: { lookalikes }, occurredAt: NOW }]);

    await saveSnapshot(file, stores.state);
    const restored = createMemoryStores({ now: () => NOW, state: (await loadSnapshot(file)).state });

    expect({
      definition: await restored.definitions().latest("station", "lookalike"),
      records: await restored.records().list(visitId, "log", { limit: 10 }),
    }).toEqual({
      definition: await stores.definitions().latest("station", "lookalike"),
      records: await stores.records().list(visitId, "log", { limit: 10 }),
    });
  });

  it("round trips an object that has $$ keys beside $ and plain keys", async () => {
    const mixed = { $$escaped: 1, $date: "2026-01-01T00:00:00.000Z", $$$deep: { $map: [] }, plain: 2 };
    const { stores, visitId } = await seededStores();
    await stores.records().append(visitId, [{ kind: "log", body: mixed, occurredAt: NOW }]);

    await saveSnapshot(file, stores.state);
    const restored = createMemoryStores({ now: () => NOW, state: (await loadSnapshot(file)).state });

    const { items: logRecords } = await restored.records().list(visitId, "log", { limit: 10 });

    expect(logRecords.map(({ body }) => body)).toContainEqual(mixed);
  });

  it("round trips every store: bytes, definitions, run visit dates, records and live clusters", async () => {
    const { stores, hash, visitId } = await seededStores();
    await saveSnapshot(file, stores.state);
    const { state } = await loadSnapshot(file);
    const restored = createMemoryStores({ now: () => NOW, state });

    expect({
      blob: await restored.blobs().get(hash),
      definition: await restored.definitions().latest("line", "code-review"),
      visit: await restored.runs().visit(visitId),
      records: await restored.records().list(visitId, "log", { limit: 10 }),
      clusters: await restored.clusters().liveVersions(),
    }).toEqual({
      blob: await stores.blobs().get(hash),
      definition: await stores.definitions().latest("line", "code-review"),
      visit: await stores.runs().visit(visitId),
      records: await stores.records().list(visitId, "log", { limit: 10 }),
      clusters: await stores.clusters().liveVersions(),
    });
  });
});

describe("a settling in a saved snapshot", () => {
  it("replays cancelled at 08:00 after the file is reloaded and the run reopened by hand", async () => {
    const { stores, runId } = await seededStores();
    await stores.runs().cancel(runId, "no longer wanted");
    await saveSnapshot(file, stores.state);
    const reloaded = createMemoryStores({ now: () => NOW, state: (await loadSnapshot(file)).state });
    await reloaded.runs().openVisitByHand(runId, "review", "ana");

    const page = await reloaded.journal().since(runId, 0, 100);

    expect(page!.items.find((entry) => entry.kind === "run_settled")).toMatchObject({ run: { outcome: "cancelled", reason: "no longer wanted", finishedAt: NOW } });
  });
});
