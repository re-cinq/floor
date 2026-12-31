import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server, deps } = setupTestServer();

interface PutBlobResult {
  hash: string;
  size: number;
}

const DEADLINE = new Date("2026-01-01T01:00:00Z");

describe("GET /blobs/:hash, with a visit's token", () => {
  const STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [{ name: "spec", kind: "file" }], produces: [] };
  const LINE: LineBody = { entry: "work", exit: "done", args: {}, nodes: [{ id: "work", station: "reader" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] };

  async function visitGiven(contents: string) {
    const given = await deps().blobs.put(Buffer.from(contents));
    const other = await deps().blobs.put(Buffer.from("another run's secret"));

    await deps().definitions.put("station", "reader", STATION);
    await deps().definitions.put("line", "reading", LINE);
    const { run } = await deps().runs.start({ lineId: "reading", repo: "r", startItems: { spec: { kind: "file", ref: given.hash, by: "start" } } });
    const { visit } = await deps().runs.openVisit(run.id, "work", 1);
    const token = mintVisitToken(visit.id, DEADLINE, VISIT_TOKEN_SECRET);

    return { visitId: visit.id, given: given.hash, other: other.hash, headers: { authorization: `Bearer ${token}` } };
  }

  it("reads a file the visit was given", async () => {
    const visit = await visitGiven("the spec");
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${visit.given}`, headers: visit.headers });

    expect(response.rawPayload.toString()).toBe("the spec");
  });

  it("stolen token: a blob the visit was not given does not exist, as far as it is told", async () => {
    const visit = await visitGiven("the spec");
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${visit.other}`, headers: visit.headers });

    expect(response.statusCode).toBe(404);
  });

  it("answers 404 for a held blob when the visit is a marker with no brief", async () => {
    const visit = await visitGiven("the spec");
    const { visit: marker } = await deps().runs.openVisit((await deps().runs.visit(visit.visitId))!.runId, "done", 1);
    const token = mintVisitToken(marker.id, DEADLINE, VISIT_TOKEN_SECRET);
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${visit.given}`, headers: { authorization: `Bearer ${token}` } });

    expect({ statusCode: response.statusCode, body: response.result }).toEqual({
      statusCode: 404,
      body: { type: "about:blank", title: "Not Found", status: 404, detail: `no blob "${visit.given}"` },
    });
  });

  async function uploadedWith(headers: Record<string, string>) {
    const put = await injectJson<PutBlobResult>(server(), { method: "POST", url: "/blobs", headers, payload: Buffer.from("note.md") });

    return put.result.hash;
  }

  it("answers 404 for note.md another visit uploaded", async () => {
    const uploader = await visitGiven("the spec");
    const other = await visitGiven("the spec");
    const hash = await uploadedWith(uploader.headers);
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${hash}`, headers: other.headers });

    expect(response.statusCode).toEqual(404);
  });

  it("answers 404 for note.md the service token uploaded", async () => {
    const visit = await visitGiven("the spec");
    const hash = await uploadedWith(authHeaders());
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${hash}`, headers: visit.headers });

    expect(response.statusCode).toEqual(404);
  });

  it("answers 404 for the service's note.md the visit only named in a file event to its sink", async () => {
    const visit = await visitGiven("the spec");
    const hash = await uploadedWith(authHeaders());
    const event = { kind: "file", event: "produced.note", path: "/w/note.md", uploaded: true, sha256: hash.slice("sha256-".length) };
    const named = await injectJson(server(), { method: "POST", url: `/station-runs/${visit.visitId}/sink`, headers: visit.headers, payload: { source: { agent: "a" }, event } });
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${hash}`, headers: visit.headers });

    expect({ named: named.statusCode, read: response.statusCode }).toEqual({ named: 204, read: 404 });
  });

  it("answers 200 with note.md to the visit that uploaded it", async () => {
    const visit = await visitGiven("the spec");
    const hash = await uploadedWith(visit.headers);
    const response = await injectJson(server(), { method: "GET", url: `/blobs/${hash}`, headers: visit.headers });

    expect({ statusCode: response.statusCode, body: response.rawPayload.toString() }).toEqual({ statusCode: 200, body: "note.md" });
  });
});

describe("GET /blobs/:hash, of an empty file", () => {
  it("answers 200 with no bytes, not 204, so a client reads an empty file rather than a missing one", async () => {
    const put = await injectJson<PutBlobResult>(server(), { method: "POST", url: "/blobs", headers: authHeaders(), payload: Buffer.alloc(0) });

    const response = await injectJson(server(), { method: "GET", url: `/blobs/${put.result.hash}`, headers: authHeaders() });

    expect({ statusCode: response.statusCode, length: response.rawPayload.length }).toEqual({ statusCode: 200, length: 0 });
  });
});

describe("POST /blobs", () => {
  it("stores the bytes and returns their hash", async () => {
    const response = await injectJson<PutBlobResult>(server(), { method: "POST", url: "/blobs", headers: authHeaders(), payload: Buffer.from("hello") });

    expect({ statusCode: response.statusCode, size: response.result.size }).toEqual({ statusCode: 201, size: 5 });
  });
});

describe("GET /blobs/:hash", () => {
  it("returns the stored bytes", async () => {
    const put = await injectJson<PutBlobResult>(server(), { method: "POST", url: "/blobs", headers: authHeaders(), payload: Buffer.from("hello") });

    const response = await injectJson(server(), { method: "GET", url: `/blobs/${put.result.hash}`, headers: authHeaders() });

    expect(response.rawPayload.toString()).toBe("hello");
  });

  it("returns 404 for a hash never put", async () => {
    const response = await injectJson(server(), { method: "GET", url: "/blobs/sha256-nonexistent", headers: authHeaders() });

    expect(response.statusCode).toBe(404);
  });
});
