import { expect, it } from "vitest";
import type { DefinitionCatalog } from "./definitions.js";
import { createMemoryDefinitionState, MemoryDefinitionCatalog } from "./memory-definitions.js";

const lineId = "triage-line";
const createdAt = new Date("2026-12-04T10:00:00Z");

interface LineBody {
  prompt: string;
  start: { on: string[] };
}

function createLineBody(): LineBody {
  return { prompt: "triage", start: { on: ["push"] } };
}

function createCatalog(): DefinitionCatalog {
  return new MemoryDefinitionCatalog({ state: createMemoryDefinitionState(), now: () => new Date(createdAt) });
}

function corrupt(body: unknown): void {
  (body as LineBody).prompt = "corrupted";
}

interface Context {
  catalog: DefinitionCatalog;
  given: LineBody;
  hash: string;
}

it.each<{ handedOver: string; change: (context: Context) => Promise<void> }>([
  { handedOver: "the body given to put", change: async ({ given }) => corrupt(given) },
  { handedOver: "the body of the row returned by latest", change: async ({ catalog }) => corrupt((await catalog.latest("line", lineId))!.body) },
  { handedOver: "the body of the row returned by byHash", change: async ({ catalog, hash }) => corrupt((await catalog.byHash("line", lineId, hash))!.body) },
  { handedOver: "the body of the row returned by byHashOnly", change: async ({ catalog, hash }) => corrupt((await catalog.byHashOnly("line", hash))!.body) },
  { handedOver: "the body of a row listed by listLatest", change: async ({ catalog }) => corrupt((await catalog.listLatest("line"))[0]!.body) },
  { handedOver: "the body of a row listed by versions", change: async ({ catalog }) => corrupt((await catalog.versions("line", lineId))[0]!.body) },
  { handedOver: "the body of a row listed by linesStartedBy", change: async ({ catalog }) => corrupt((await catalog.linesStartedBy("push"))[0]!.body) },
])("returns the original body from latest after a caller changes $handedOver", async ({ change }) => {
  const catalog = createCatalog();
  const given = createLineBody();
  const { hash } = await catalog.put("line", lineId, given);
  await change({ catalog, given, hash });

  expect((await catalog.latest("line", lineId))!.body).toEqual(createLineBody());
});

it("returns the original createdAt from latest after a caller changes the createdAt returned by latest", async () => {
  const catalog = createCatalog();
  await catalog.put("line", lineId, createLineBody());
  (await catalog.latest("line", lineId))!.createdAt.setFullYear(1999);

  expect((await catalog.latest("line", lineId))!.createdAt).toEqual(createdAt);
});
