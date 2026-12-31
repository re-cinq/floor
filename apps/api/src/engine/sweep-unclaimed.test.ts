import { beforeEach, describe, expect, it } from "vitest";
import type { AgentDefinitionBody, FloorEvent, StationBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { SERVICE_STATION, WORK_LINE } from "../test-fixtures.js";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const DISPATCH = "station_run.dispatch";

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "worker", outcomes: ["success"], needs: [], produces: [] };
const LONG_AGENT_DEFINITION: AgentDefinitionBody = { settings: { prompt: "Work.", image: "img:1", timeoutMinutes: 120 } };

let opened = new Date("2026-01-01T00:00:00Z").getTime();
let clock = opened;

const { server, deps, loop } = setupTestServer({}, () => new Date(clock));

beforeEach(() => {
  opened += MS_PER_DAY;
  clock = opened;
});

async function passAt(minutes: number, extraMs = 0): Promise<void> {
  clock = opened + minutes * MS_PER_MINUTE + extraMs;
  await loop().pass();
}

async function dispatchOf(runId: string): Promise<FloorEvent> {
  return (await deps().events.listByRun(runId)).find((event) => event.name === DISPATCH)!;
}

async function queuedRun(station: StationBody = SERVICE_STATION): Promise<string> {
  await deps().definitions.put("agent_definition", "worker", LONG_AGENT_DEFINITION);
  await deps().definitions.put("station", "work", station);
  await deps().definitions.put("line", "line", WORK_LINE);
  const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });

  await passAt(0);

  return run.id;
}

async function claim(tags: string[]): Promise<string[]> {
  const { result } = await injectJson<FloorEvent[] | null>(server(), { method: "POST", url: "/events/claim", headers: { ...authHeaders(), "x-worker-id": "worker-1" }, payload: { tags, limit: 1 } });

  return (result ?? []).map((event) => event.id);
}

async function failBack(eventId: string, error: string): Promise<void> {
  await server().inject({ method: "POST", url: `/events/${eventId}/fail`, headers: { ...authHeaders(), "x-worker-id": "worker-1" }, payload: { error, permanent: false } });
}

async function standingOf(runId: string) {
  const [visit] = await deps().runs.visits(runId);
  const { attempts, lastError, deadAt } = await dispatchOf(runId);

  return { report: visit!.report, attempts, lastError, dead: deadAt !== null };
}

const WAITING = { report: null, attempts: 0, lastError: null, dead: false };

function failedUnclaimed(tags: string) {
  const error = `unclaimed: no worker offers ${tags}`;

  return { report: { outcome: "failed", error }, attempts: 1, lastError: error, dead: true };
}

describe("Sweeper in the loop: a dispatch at minute 31", () => {
  it("fails it as unclaimed when no worker ever claimed it", async () => {
    const runId = await queuedRun();

    await passAt(31);

    expect(await standingOf(runId)).toEqual(failedUnclaimed("station:work"));
  });

  it.each([
    { claim: "made at minute 30", minute: 30 },
    { claim: "made at minute 1 and gone stale", minute: 1 },
  ])("leaves it when its claim was $claim", async ({ minute }) => {
    const runId = await queuedRun();

    await passAt(minute);
    await claim(["station:work"]);
    await passAt(31);

    expect(await standingOf(runId)).toEqual(WAITING);
  });

  it("leaves it with its launch error and 1 attempt when a worker failed it back at minute 29, and hands it out again", async () => {
    const runId = await queuedRun();
    const { id } = await dispatchOf(runId);

    await passAt(29);
    await claim(["station:work"]);
    await failBack(id, "image pull failed");
    await passAt(31);
    const standing = await standingOf(runId);
    const reclaimed = await claim(["station:work"]);

    expect({ ...standing, reclaimed }).toEqual({ report: null, attempts: 1, lastError: "image pull failed", dead: false, reclaimed: [id] });
  });
});

async function heldRun(): Promise<string> {
  const runIds = [await queuedRun(AGENT_STATION), await queuedRun(AGENT_STATION)];

  await passAt(29);
  const [claimed] = await claim(["kind:agent"]);
  const dispatches = await Promise.all(runIds.map(dispatchOf));
  const takenIndex = dispatches.findIndex((dispatch) => dispatch.id === claimed);
  const { visitId } = dispatches[takenIndex]!.payload as { visitId: string };

  await deps().runs.report(visitId, { outcome: "failed", error: "Your credit balance is too low" });

  return runIds[1 - takenIndex]!;
}

describe("Sweeper in the loop: a dispatch held out of credit until minute 34", () => {
  it.each([
    { when: "at minute 31, during the hold", minute: 31 },
    { when: "at minute 64, 30 minutes after the hold", minute: 64 },
  ])("leaves it $when", async ({ minute }) => {
    const runId = await heldRun();

    await passAt(minute);

    expect(await standingOf(runId)).toEqual(WAITING);
  });

  it("fails it as unclaimed 1 ms past minute 64", async () => {
    const runId = await heldRun();

    await passAt(64, 1);

    expect(await standingOf(runId)).toEqual(failedUnclaimed("kind:agent"));
  });
});
