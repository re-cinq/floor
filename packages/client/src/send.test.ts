import { describe, expect, it } from "vitest";
import { createFloorClient } from "./client.js";
import { isFloorProblem } from "./problem.js";
import { serviceToken, visitToken } from "./tokens.js";
import { createVisitClient } from "./visit.js";

const TOKEN = serviceToken("service-token");

interface Asked {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

function floorAnswering(answers: { status: number; body?: unknown; contentType?: string }[], url = "http://floor.test/") {
  const { asked, fetchFn } = answering(answers);

  return { asked, client: createFloorClient({ url, token: TOKEN, fetchFn }) };
}

function answering(answers: { status: number; body?: unknown; contentType?: string }[]): { asked: Asked[]; fetchFn: typeof fetch } {
  const asked: Asked[] = [];
  let turn = 0;

  const fetchFn = (async (url: string | URL, init: RequestInit = {}) => {
    asked.push({ url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: (init.body as string | undefined) ?? null });
    const answer = answers[Math.min(turn, answers.length - 1)]!;

    turn += 1;

    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "content-type": answer.contentType ?? "application/json" },
    });
  }) as unknown as typeof fetch;

  return { asked, fetchFn };
}

describe("a request the client sends", () => {
  it("carries the service token as a bearer and trims the url's trailing slash", async () => {
    const { asked, client } = floorAnswering([{ status: 200, body: { items: [] } }]);

    await client.stations.list();

    expect(asked[0]).toMatchObject({ url: "http://floor.test/stations", method: "GET", headers: { authorization: "Bearer service-token" } });
  });

  it("sends no content-type when there is no body", async () => {
    const { asked, client } = floorAnswering([{ status: 204 }]);

    await client.events.ack("event-1");

    const headers = asked[0]?.headers ?? {};

    expect(headers["content-type"]).toBeUndefined();
  });

  it("puts a filter in the query string and leaves out what was not given", async () => {
    const { asked, client } = floorAnswering([{ status: 200, body: { items: [], nextCursor: null } }]);

    await client.runs.list({ repo: "github.com/re-cinq/lore", open: true });

    expect(asked[0]?.url).toBe("http://floor.test/assembly-runs?repo=github.com%2Fre-cinq%2Flore&open=true");
  });

  it("asks for the runs with no repo as withoutRepo=true", async () => {
    const { asked, client } = floorAnswering([{ status: 200, body: { items: [], nextCursor: null } }]);

    await client.runs.list({ withoutRepo: true });

    expect(asked[0]?.url).toBe("http://floor.test/assembly-runs?withoutRepo=true");
  });
});

describe("what the client makes of a refusal", () => {
  it("throws a FloorProblem carrying the status, the title and the per-field errors", async () => {
    const problem = { type: "about:blank", title: "invalid start request", status: 400, detail: "the body did not parse", errors: ["repo is required"] };
    const { client } = floorAnswering([{ status: 400, body: problem, contentType: "application/problem+json" }]);

    await expect(client.lines.start("code-review", { repo: "", startItems: {} })).rejects.toMatchObject({
      status: 400,
      title: "invalid start request",
      errors: ["repo is required"],
      method: "POST",
      path: "/assembly-lines/code-review/start",
    });
  });

  it("makes a problem of an answer that is not problem+json at all", async () => {
    const { client } = floorAnswering([{ status: 502, body: "<html>gateway</html>", contentType: "text/html" }]);
    const listing = client.runs.list({ open: true });
    const refused = await listing.catch((error: unknown) => error);

    expect(isFloorProblem(refused) && refused.status).toBe(502);
  });

  it("answers null for a definition that is not there, rather than throwing", async () => {
    const { client } = floorAnswering([{ status: 404, body: { type: "about:blank", title: "not found", status: 404 }, contentType: "application/problem+json" }]);

    expect(await client.lines.get("missing")).toBeNull();
  });

  it("answers an empty list when the queue has nothing to claim", async () => {
    const { client } = floorAnswering([{ status: 204 }]);

    expect(await client.events.claim({ tags: ["kind:agent"], limit: 5 })).toEqual([]);
  });

  it("throws a FloorProblem with status 403 when the workers are listed with a visit token", async () => {
    const problem = { type: "about:blank", title: "forbidden", status: 403, detail: "the workers are listed with the service token" };
    const { client } = floorAnswering([{ status: 403, body: problem, contentType: "application/problem+json" }]);

    await expect(client.workers.list()).rejects.toMatchObject({ status: 403, title: "forbidden", method: "GET", path: "/workers" });
  });
});

describe("the workers that claimed from the queue", () => {
  it("lists the tag, the claimer and the last claim time of a worker that claimed station:fetch-issue", async () => {
    const claim = { tags: ["station:fetch-issue"], limit: 1 };
    const workers = [{ tag: "station:fetch-issue", claimedBy: "worker-1", lastClaimAt: "2026-12-08T10:00:00.000Z" }];
    const { asked, client } = floorAnswering([{ status: 204 }, { status: 200, body: workers }]);

    await client.events.claim(claim);

    expect({ listed: await client.workers.list(), asks: asked.map(({ method, url }) => ({ method, url })) }).toEqual({
      listed: workers,
      asks: [
        { method: "POST", url: "http://floor.test/events/claim" },
        { method: "GET", url: "http://floor.test/workers" },
      ],
    });
  });
});

describe("the brief, whose status is the answer", () => {
  it("is the brief itself when the visit is waiting for one", async () => {
    const brief = { visitId: "visit-1", iteration: 1, floorBaseUrl: "http://floor.test", token: "visit-token", deadlineMinutes: 20, settings: null, needs: [], produces: [], conversation: { mode: "new", save: false } };
    const { client } = floorAnswering([{ status: 200, body: brief }]);

    expect(await client.stationRuns.brief("visit-1")).toMatchObject({ kind: "brief", brief: { visitId: "visit-1" } });
  });

  it("is reported when the visit already has one, so its dispatch is acked and not run", async () => {
    const { client } = floorAnswering([{ status: 409, body: { type: "about:blank", title: "already done", status: 409 }, contentType: "application/problem+json" }]);

    expect(await client.stationRuns.brief("visit-1")).toEqual({ kind: "reported" });
  });

  it("is refused with the floor's reason when it answers 422 for a gateway token with no signing key", async () => {
    const detail = 'MCP server "search" asks for a gateway token, and this floor has no key to sign one with: set FLOOR_GATEWAY_SIGNING_KEY';
    const { client } = floorAnswering([{ status: 422, body: { type: "about:blank", title: "Unprocessable Content", status: 422, detail }, contentType: "application/problem+json" }]);

    expect(await client.stationRuns.brief("visit-1")).toEqual({ kind: "refused", reason: detail });
  });

  it("is refused as Unprocessable Content when the floor answers 422 with no detail", async () => {
    const { client } = floorAnswering([{ status: 422, body: { type: "about:blank", title: "Unprocessable Content", status: 422 }, contentType: "application/problem+json" }]);

    expect(await client.stationRuns.brief("visit-1")).toEqual({ kind: "refused", reason: "Unprocessable Content" });
  });

  it("is absent when there is no such visit, so its dispatch is dead-lettered", async () => {
    const { client } = floorAnswering([{ status: 404, body: { type: "about:blank", title: "no station run", status: 404 }, contentType: "application/problem+json" }]);

    expect(await client.stationRuns.brief("visit-1")).toEqual({ kind: "absent" });
  });
});

describe("failing a visit whose agent ended with no report", () => {
  const PROBLEM = "application/problem+json";

  function visitAnswering(status: number) {
    const { asked, fetchFn } = answering([status === 204 ? { status } : { status, body: { type: "about:blank", title: "refused", status }, contentType: PROBLEM }]);

    return { asked, visit: createVisitClient({ url: "http://floor.test", token: visitToken("visit-1-token"), visitId: "visit-1", fetchFn }) };
  }

  it("posts to the visit's own sink, under the visit's token, the event a supervisor posts for a failed agent", async () => {
    const { asked, visit } = visitAnswering(204);

    await visit.failEnded("the agent ended (Succeeded) and its report never arrived");

    expect(asked.map((ask) => ({ method: ask.method, url: ask.url, authorization: ask.headers.authorization, body: JSON.parse(ask.body ?? "null") as unknown }))).toEqual([
      {
        method: "POST",
        url: "http://floor.test/station-runs/visit-1/sink",
        authorization: "Bearer visit-1-token",
        body: { kind: "lifecycle", phase: "agent", status: "failed", reason: "the agent ended (Succeeded) and its report never arrived" },
      },
    ]);
  });

  it.each([
    [204, "failed"],
    [409, "settled"],
    [404, "settled"],
    [401, "refused"],
    [403, "refused"],
  ])("reads the floor's %i as %s", async (status, outcome) => {
    const { visit } = visitAnswering(status);

    expect(await visit.failEnded("gone")).toBe(outcome);
  });

  it("throws on a 503, so the caller asks again later", async () => {
    const { visit } = visitAnswering(503);

    await expect(visit.failEnded("gone")).rejects.toMatchObject({ status: 503 });
  });
});

const REPO = "github.com/acme/widgets";
const REPO_LINE_BODY = { entry: "work", exit: "end", args: {}, nodes: [{ id: "work" }, { id: "end" }], edges: [{ from: "work", to: "end", on: "success" as const }] };

describe("lines.forRepo", () => {
  it("puts acme/widgets' version of code-review at one URL-encoded repository segment", async () => {
    const { asked, client } = floorAnswering([{ status: 200, body: { hash: "h1", created: true } }]);

    const own = client.lines.forRepo(REPO);
    const put = await own.put("code-review", REPO_LINE_BODY);

    expect({ put, call: [asked[0]?.method, asked[0]?.url] }).toEqual({ put: { hash: "h1", created: true }, call: ["PUT", "http://floor.test/assembly-lines/code-review/repos/github.com%2Facme%2Fwidgets"] });
  });

  it("gets, lists the versions of, and archives the repository's version at the same segment", async () => {
    const { asked, client } = floorAnswering([{ status: 200, body: { id: "x", hash: "h1" } }, { status: 200, body: { items: [] } }, { status: 204 }]);
    const own = client.lines.forRepo(REPO);

    await own.get("code-review");
    await own.versions("code-review");
    await own.archive("code-review");

    expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "GET http://floor.test/assembly-lines/code-review/repos/github.com%2Facme%2Fwidgets",
      "GET http://floor.test/assembly-lines/code-review/repos/github.com%2Facme%2Fwidgets/versions",
      "DELETE http://floor.test/assembly-lines/code-review/repos/github.com%2Facme%2Fwidgets",
    ]);
  });

  it("answers null for a repository with no version of its own", async () => {
    const { client } = floorAnswering([{ status: 404, body: { type: "about:blank", title: "not found", status: 404 }, contentType: "application/problem+json" }]);

    const own = client.lines.forRepo(REPO);

    expect(await own.get("code-review")).toBeNull();
  });
});
