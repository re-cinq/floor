import { expect, it } from "vitest";
import { createMemoryRecordState, MemoryRecordTrail } from "./memory-records.js";
import type { RecordTrail, StationRunRecord } from "./records.js";

const visitId = "visit-1";
const occurredAt = "2026-12-04T10:00:00Z";

interface LogBody {
  line: string;
}

function createTrail(): RecordTrail {
  return new MemoryRecordTrail({ state: createMemoryRecordState(), onAppended: () => undefined });
}

function corrupt(body: unknown): void {
  (body as LogBody).line = "corrupted";
}

interface Context {
  trail: RecordTrail;
  given: LogBody;
  appended: StationRunRecord[];
}

it.each<{ handedOver: string; change: (context: Context) => Promise<void> }>([
  { handedOver: "the body given to append", change: async ({ given }) => corrupt(given) },
  { handedOver: "the body of a record returned by append", change: async ({ appended }) => corrupt(appended[0]!.body) },
  { handedOver: "the body of the record returned by latest", change: async ({ trail }) => corrupt((await trail.latest(visitId, "log"))!.body) },
  { handedOver: "the body of a record listed", change: async ({ trail }) => {
    const { items: listed } = await trail.list(visitId, "log", { limit: 10 });
    corrupt(listed[0]!.body);
  } },
])("returns the original body from latest after a caller changes $handedOver", async ({ change }) => {
  const trail = createTrail();
  const given: LogBody = { line: "hello" };
  const appended = await trail.append(visitId, [{ kind: "log", body: given, occurredAt: new Date(occurredAt) }]);
  await change({ trail, given, appended });

  expect((await trail.latest(visitId, "log"))!.body).toEqual({ line: "hello" });
});

it("returns the original occurredAt from latest after a caller changes the occurredAt returned by latest", async () => {
  const trail = createTrail();
  await trail.append(visitId, [{ kind: "log", body: { line: "hello" }, occurredAt: new Date(occurredAt) }]);
  (await trail.latest(visitId, "log"))!.occurredAt.setFullYear(1999);

  expect((await trail.latest(visitId, "log"))!.occurredAt).toEqual(new Date(occurredAt));
});
