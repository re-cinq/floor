import type { Server } from "@hapi/hapi";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryStores } from "@floor/store";
import { memoryDeps, type Deps } from "../deps.js";
import { memoryConfig } from "../embed.js";
import { buildServer } from "../server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";

interface Floor {
  server: () => Server;
  deps: () => Deps;
}

function setupMemoryServer(): Floor {
  let deps: Deps;
  let server: Server;

  beforeEach(async () => {
    deps = memoryDeps(createMemoryStores(), memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "tag-bound" }));
    server = await buildServer(deps, () => false);
  });
  afterEach(() => server.stop());

  return { server: () => server, deps: () => deps };
}

const CREATED = ["kind:agent", "team:blue"];
const NARROWED = ["kind:agent"];
const WIDENED = ["kind:agent", "team:red"];

describe.each([
  { backend: "postgres", setup: (): Floor => setupTestServer() },
  { backend: "memory", setup: setupMemoryServer },
])("the tags a cluster token may register, on $backend", ({ setup }) => {
  const { server, deps } = setup();

  function bearer(token: string): Record<string, string> {
    return { authorization: `Bearer ${token}` };
  }

  async function createEast(tags = CREATED): Promise<string> {
    const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: "east", tags } });

    return result.token;
  }

  async function registerEast(headers: Record<string, string>, tags: string[]): Promise<number> {
    const { statusCode } = await injectJson(server(), { method: "PUT", url: "/clusters/east", headers, payload: { tags } });

    return statusCode;
  }

  async function rotateEast(): Promise<string> {
    const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters/east/token", headers: authHeaders() });

    return result.token;
  }

  async function listedTags(): Promise<string[][]> {
    const { result } = await injectJson<{ tags: string[] }[]>(server(), { method: "GET", url: "/clusters", headers: authHeaders() });

    return result.map((cluster) => cluster.tags);
  }

  async function claimedTagsOf(token: string, offered: string[]): Promise<string[]> {
    for (const tag of offered) await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: tag }, tags: [tag] });
    const { result } = await injectJson<{ tags: string[] }[] | null>(server(), { method: "POST", url: "/events/claim", headers: { ...bearer(token), "x-worker-id": "east-agent" }, payload: { tags: offered, limit: 10 } });

    return (result ?? []).flatMap((event) => event.tags).sort();
  }

  it.each([{ first: NARROWED }, { first: [] }])("answers 204 to east registering $first and then both tags it was created with", async ({ first }) => {
    const east = bearer(await createEast());

    const statuses = [await registerEast(east, first), await registerEast(east, CREATED)];

    expect({ statuses, listed: await listedTags() }).toEqual({ statuses: [204, 204], listed: [CREATED] });
  });

  it("claims the team:blue dispatch once east has registered kind:agent alone and then both tags", async () => {
    const token = await createEast();
    await registerEast(bearer(token), NARROWED);
    await registerEast(bearer(token), CREATED);

    expect(await claimedTagsOf(token, CREATED)).toEqual(CREATED);
  });

  it("claims only the kind:agent dispatch after east registered kind:agent alone", async () => {
    const token = await createEast();
    await registerEast(bearer(token), NARROWED);

    expect(await claimedTagsOf(token, CREATED)).toEqual(NARROWED);
  });

  it("claims both dispatches by the tags it was created with before its first registration", async () => {
    const token = await createEast();

    expect(await claimedTagsOf(token, CREATED)).toEqual(CREATED);
  });

  it("lists kind:agent after east registered kind:agent alone", async () => {
    await registerEast(bearer(await createEast()), NARROWED);

    expect(await listedTags()).toEqual([NARROWED]);
  });

  it("answers 403 to team:red after east narrowed to kind:agent, and keeps listing kind:agent", async () => {
    const east = bearer(await createEast());
    await registerEast(east, NARROWED);

    const status = await registerEast(east, WIDENED);

    expect({ status, listed: await listedTags() }).toEqual({ status: 403, listed: [NARROWED] });
  });

  it("answers 204 to both tags from the token rotated in after east narrowed to kind:agent", async () => {
    await registerEast(bearer(await createEast()), NARROWED);

    expect(await registerEast(bearer(await rotateEast()), CREATED)).toEqual(204);
  });

  it("answers 403 to team:blue for east deleted and created again with kind:agent", async () => {
    await registerEast(bearer(await createEast()), CREATED);
    await injectJson(server(), { method: "DELETE", url: "/clusters/east", headers: authHeaders() });

    expect(await registerEast(bearer(await createEast(NARROWED)), CREATED)).toEqual(403);
  });

  it("answers 204 to a service token registering team:red, and lists exactly what it registered", async () => {
    await createEast();

    const status = await registerEast(authHeaders(), WIDENED);

    expect({ status, listed: await listedTags() }).toEqual({ status: 204, listed: [WIDENED] });
  });

  it.each([
    { then: "kind:agent and team:red", between: [], asked: WIDENED },
    { then: "kind:agent and team:red after it narrowed to kind:agent", between: [NARROWED], asked: WIDENED },
    { then: "kind:agent and team:blue", between: [], asked: CREATED },
    { then: "all three tags", between: [NARROWED], asked: [...CREATED, "team:red"] },
  ])("answers 204 to east registering $then once a service token registered team:red", async ({ between, asked }) => {
    const east = bearer(await createEast());
    await registerEast(authHeaders(), WIDENED);
    for (const tags of between) await registerEast(east, tags);

    expect(await registerEast(east, asked)).toEqual(204);
  });

  it("claims only the kind:agent dispatch after a service token widened east to team:red and east then registered kind:agent", async () => {
    const token = await createEast();
    await registerEast(authHeaders(), WIDENED);
    await registerEast(bearer(token), NARROWED);

    expect(await claimedTagsOf(token, ["kind:agent", "team:blue", "team:red"])).toEqual(NARROWED);
  });

  it("answers 204 to both tags from the token of a cluster a service token registered with them and then with kind:agent", async () => {
    await registerEast(authHeaders(), CREATED);
    await registerEast(authHeaders(), NARROWED);

    expect(await registerEast(bearer(await rotateEast()), CREATED)).toEqual(204);
  });
});
