import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const WIDGETS = "github.com/acme/widgets";
const OTHER = "github.com/acme/other";
const FLOOR_WIDE = { id: "one-step", entry: "work", exit: "end", args: {}, nodes: [{ id: "work" }, { id: "end" }], edges: [{ from: "work", to: "end", on: "success" }] };
const FLOOR_WIDE_BODY = { entry: FLOOR_WIDE.entry, exit: FLOOR_WIDE.exit, args: FLOOR_WIDE.args, nodes: FLOOR_WIDE.nodes, edges: FLOOR_WIDE.edges };
const WIDGETS_BODY = {
  ...FLOOR_WIDE_BODY,
  nodes: [{ id: "work" }, { id: "extra" }, { id: "end" }],
  edges: [{ from: "work", to: "end", on: "success" }, { from: "work", to: "extra", on: "failed" }, { from: "extra", to: "end", on: "always" }],
};

interface Put {
  hash: string;
  created: boolean;
}

interface Problem {
  detail?: string;
}

const repoUrl = (repo: string, suffix = "") => `/assembly-lines/one-step/repos/${encodeURIComponent(repo)}${suffix}`;
const seedFloorWide = () => injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: FLOOR_WIDE });
const putRepoLine = (repo: string, payload: object = WIDGETS_BODY) => injectJson<Put & Problem>(server(), { method: "PUT", url: repoUrl(repo), headers: authHeaders(), payload });

interface RunRead {
  id: string;
  lineHash: string;
  lineScope?: string;
}

async function startFor(repo: string): Promise<RunRead> {
  const { result } = await injectJson<{ run: RunRead }>(server(), { method: "POST", url: "/assembly-lines/one-step/start", headers: authHeaders(), payload: { repo, startItems: {} } });

  return result.run;
}

async function runRead(runId: string): Promise<RunRead> {
  const { result } = await injectJson<{ run: RunRead }>(server(), { method: "GET", url: `/assembly-runs/${runId}`, headers: authHeaders() });

  return result.run;
}

async function getJson<Answer>(url: string): Promise<Answer> {
  return (await injectJson<Answer>(server(), { method: "GET", url, headers: authHeaders() })).result;
}

async function statusOf(method: "GET" | "DELETE", url: string): Promise<number> {
  return (await injectJson(server(), { method, url, headers: authHeaders() })).statusCode;
}

const cancel = (runId: string) => injectJson(server(), { method: "POST", url: `/assembly-runs/${runId}/cancel`, headers: authHeaders(), payload: { reason: "done" } });

describe("PUT /assembly-lines/:id/repos/:repo", () => {
  it("creates the repository's version of an existing line and answers its hash", async () => {
    await seedFloorWide();

    const response = await putRepoLine(WIDGETS);

    expect({ status: response.statusCode, created: response.result.created, hash: typeof response.result.hash }).toEqual({ status: 200, created: true, hash: "string" });
  });

  it("is refused with a sentence when no floor-wide line of that id exists", async () => {
    const response = await putRepoLine(WIDGETS);
    const stored = await statusOf("GET", repoUrl(WIDGETS));

    expect({ status: response.statusCode, detail: response.result.detail, stored }).toEqual({
      status: 409,
      detail: `line "one-step" has no floor-wide version, so it cannot have one for "${WIDGETS}"`,
      stored: 404,
    });
  });

  it("is refused when the floor-wide line is archived", async () => {
    await seedFloorWide();
    await injectJson(server(), { method: "DELETE", url: "/assembly-lines/one-step", headers: authHeaders() });

    expect((await putRepoLine(WIDGETS)).statusCode).toBe(409);
  });

  it("is refused with 400 when the body is not a valid line", async () => {
    await seedFloorWide();

    const response = await putRepoLine(WIDGETS, { entry: "work" });

    expect(response.statusCode).toBe(400);
  });

  it("is refused with 400 when the line's edges name a node it does not have", async () => {
    await seedFloorWide();

    const response = await putRepoLine(WIDGETS, { ...WIDGETS_BODY, edges: [{ from: "work", to: "nowhere", on: "success" }] });

    expect(response.statusCode).toBe(400);
  });

  it("is refused with 400 for a repository name holding an @", async () => {
    await seedFloorWide();

    expect((await putRepoLine("github.com/acme/wid@gets")).statusCode).toBe(400);
  });

  it("answers 401 with no bearer token", async () => {
    await seedFloorWide();

    const response = await injectJson(server(), { method: "PUT", url: repoUrl(WIDGETS), payload: WIDGETS_BODY });

    expect(response.statusCode).toBe(401);
  });
});

describe("GET /assembly-lines/:id/repos/:repo", () => {
  it("answers the repository's version, found under any letter case, and leaves the floor-wide line as it was", async () => {
    await seedFloorWide();
    await putRepoLine(WIDGETS);

    const own = await getJson<{ id: string; body: { nodes: unknown[] } }>(repoUrl("github.com/Acme/Widgets"));
    const floorWide = await getJson<{ body: { nodes: unknown[] } }>("/assembly-lines/one-step");
    const nodeCount = ({ body }: { body: { nodes: unknown[] } }) => body.nodes.length;
    const listed = await getJson<{ items: { id: string }[] }>("/assembly-lines");

    expect({ id: own.id, own: nodeCount(own), floorWide: nodeCount(floorWide), listed: listed.items.map(({ id }) => id) }).toEqual({
      id: `one-step@${WIDGETS}`,
      own: 3,
      floorWide: 2,
      listed: ["one-step"],
    });
  });

  it("answers 404 for a repository with no version of its own", async () => {
    await seedFloorWide();

    expect(await statusOf("GET", repoUrl(OTHER))).toBe(404);
  });
});

describe("GET /assembly-lines/:id/repos/:repo/versions", () => {
  it("lists the repository's versions newest first and none of the floor-wide ones", async () => {
    await seedFloorWide();
    const first = await putRepoLine(WIDGETS);
    const second = await putRepoLine(WIDGETS, { ...WIDGETS_BODY, nodes: [{ id: "work" }, { id: "extra" }, { id: "end" }], edges: [{ from: "work", to: "end", on: "success" }, { from: "work", to: "extra", on: "changes_requested" }, { from: "extra", to: "end", on: "always" }] });

    const versions = await getJson<{ items: { hash: string }[] }>(repoUrl(WIDGETS, "/versions"));

    expect(versions.items.map(({ hash }) => hash)).toEqual([second.result.hash, first.result.hash]);
  });
});

describe("a start for a repository with its own version of the line", () => {
  it("runs acme/widgets on its own version, names the scope on the run, and runs acme/other on the floor-wide one", async () => {
    await seedFloorWide();
    const own = await putRepoLine(WIDGETS);
    const floorWide = await getJson<{ hash: string }>("/assembly-lines/one-step");

    const widgets = await startFor(WIDGETS);
    const other = await startFor(OTHER);
    const read = await runRead(widgets.id);
    const listed = await getJson<{ items: { id: string; lineScope?: string }[] }>("/assembly-runs?line=one-step");

    expect({
      hashes: [widgets.lineHash, other.lineHash],
      startedScopes: [widgets.lineScope, other.lineScope],
      readScope: read.lineScope,
      listedScopes: Object.fromEntries(listed.items.map(({ id, lineScope }) => [id, lineScope])),
    }).toEqual({
      hashes: [own.result.hash, floorWide.hash],
      startedScopes: [WIDGETS, undefined],
      readScope: WIDGETS,
      listedScopes: { [widgets.id]: WIDGETS, [other.id]: undefined },
    });
  });
});

describe("POST /assembly-lines/one-step/start once one-step is archived", () => {
  it.each([
    { detail: 'no line named "one-step"', pin: "no lineHash", pinned: () => undefined },
    { detail: 'line "one-step" is archived', pin: "the lineHash of its floor-wide version", pinned: ({ floorWide }: { floorWide: string }) => floorWide },
    { detail: 'no line named "one-step"', pin: "the lineHash of the repository's own version", pinned: ({ own }: { own: string }) => own },
  ])("answers 400 with $detail to a start with $pin", async ({ detail, pinned }) => {
    await seedFloorWide();
    const floorWide = await getJson<{ hash: string }>("/assembly-lines/one-step");
    const own = await putRepoLine(WIDGETS);
    await statusOf("DELETE", "/assembly-lines/one-step");
    const lineHash = pinned({ floorWide: floorWide.hash, own: own.result.hash });

    const refused = await injectJson<Problem>(server(), { method: "POST", url: "/assembly-lines/one-step/start", headers: authHeaders(), payload: { repo: WIDGETS, startItems: {}, lineHash } });

    expect({ status: refused.statusCode, detail: refused.result.detail }).toEqual({ status: 400, detail });
  });
});

describe("DELETE /assembly-lines/:id/repos/:repo", () => {
  it("archives the repository's version, so the next start for it runs the floor-wide one, and the run opened before keeps its scope", async () => {
    await seedFloorWide();
    await putRepoLine(WIDGETS);
    const before = await startFor(WIDGETS);
    await cancel(before.id);

    const archived = await statusOf("DELETE", repoUrl(WIDGETS));
    const after = await startFor(WIDGETS);
    const gone = await statusOf("GET", repoUrl(WIDGETS));
    const floorWide = await getJson<{ hash: string }>("/assembly-lines/one-step");
    const old = await runRead(before.id);

    expect({ archived, gone, after: [after.lineHash, after.lineScope], oldScope: old.lineScope }).toEqual({
      archived: 204,
      gone: 404,
      after: [floorWide.hash, undefined],
      oldScope: WIDGETS,
    });
  });

  it("is refused with 409 while that repository has an open run on its version, which stays findable", async () => {
    await seedFloorWide();
    await putRepoLine(WIDGETS);
    await startFor(WIDGETS);

    const refused = await injectJson<Problem>(server(), { method: "DELETE", url: repoUrl(WIDGETS), headers: authHeaders() });
    const stored = await statusOf("GET", repoUrl(WIDGETS));

    expect({ status: refused.statusCode, detail: refused.result.detail, stored }).toEqual({
      status: 409,
      detail: `line "one-step" has open runs for "${WIDGETS}"`,
      stored: 200,
    });
  });

  it("is allowed while only another repository has open runs on the floor-wide line", async () => {
    await seedFloorWide();
    await putRepoLine(WIDGETS);
    await startFor(OTHER);

    expect(await statusOf("DELETE", repoUrl(WIDGETS))).toBe(204);
  });

  it("answers 204 for a repository that never had a version", async () => {
    await seedFloorWide();

    expect(await statusOf("DELETE", repoUrl(OTHER))).toBe(204);
  });
});

describe("DELETE /assembly-lines/:id for a line with repository versions", () => {
  it("still archives only the floor-wide line and leaves the repository's version findable", async () => {
    await seedFloorWide();
    await putRepoLine(WIDGETS);

    const archived = await statusOf("DELETE", "/assembly-lines/one-step");
    const own = await statusOf("GET", repoUrl(WIDGETS));

    expect({ archived, own }).toEqual({ archived: 204, own: 200 });
  });
});
