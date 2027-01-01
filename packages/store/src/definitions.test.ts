import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("DefinitionsStore.put", ({ definitions }) => {
  it("returns created:true for a new body", async () => {
    const result = await definitions().put("station", "review", { kind: "agent" });

    expect(result.created).toBe(true);
  });

  it("returns the same hash for the same body put twice", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });
    const second = await definitions().put("station", "review", { kind: "agent" });

    expect(second.hash).toBe(first.hash);
  });

  it("returns created:false the second time an identical body is put", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    const second = await definitions().put("station", "review", { kind: "agent" });

    expect(second.created).toBe(false);
  });

  it("makes a body the id held before a newer one the latest again, and reports it created", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "review", { kind: "service" });
    const back = await definitions().put("station", "review", { kind: "agent" });
    const latest = await definitions().latest<{ kind: string }>("station", "review");

    expect({ created: back.created, latest: latest?.body.kind }).toEqual({ created: true, latest: "agent" });
  });

  it("makes an archived body the latest again when it is put once more, and reports it created", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });
    await definitions().archive("station", "review");
    const back = await definitions().put("station", "review", { kind: "agent" });
    const latest = await definitions().latest<{ kind: string }>("station", "review");

    expect({ hash: back.hash, created: back.created, latest: latest?.body.kind }).toEqual({
      hash: first.hash,
      created: true,
      latest: "agent",
    });
  });

  it("keeps the hash of a version brought to the front again", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "review", { kind: "service" });
    const back = await definitions().put("station", "review", { kind: "agent" });

    expect(back.hash).toBe(first.hash);
  });

  it("returns a different hash for a changed body", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });
    const second = await definitions().put("station", "review", { kind: "service" });

    expect(second.hash).not.toBe(first.hash);
  });

  it("stores the description Reviews the PR on a body that differs only in it, keeping its hash and reporting it not created", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });
    const reworded = await definitions().put("station", "review", { kind: "agent", description: "Reviews the PR" });
    const latest = await definitions().latest<{ description?: string }>("station", "review");

    expect({ hash: reworded.hash, created: reworded.created, description: latest?.body.description }).toEqual({
      hash: first.hash,
      created: false,
      description: "Reviews the PR",
    });
  });

  it("stores another version of a line when its argument named description turns from a value to a file, keeping the first body", async () => {
    const declaredValue = { args: { description: { kind: "value" } } };
    const first = await definitions().put("line", "ship", declaredValue);
    const second = await definitions().put("line", "ship", { args: { description: { kind: "file" } } });
    const pinned = await definitions().byHash("line", "ship", first.hash);

    expect({ created: second.created, rehashed: second.hash !== first.hash, pinned: pinned?.body }).toEqual({
      created: true,
      rehashed: true,
      pinned: declaredValue,
    });
  });

  it("keeps kinds separate, so a line and a station may share an id", async () => {
    const line = await definitions().put("line", "review", { entry: "a" });
    const station = await definitions().put("station", "review", { kind: "agent" });

    expect(line.hash).not.toBe(station.hash);
  });

  it("records who put a version, and null when nobody is named", async () => {
    await definitions().put("station", "named", { kind: "agent" }, "alice");
    await definitions().put("station", "anonymous", { kind: "agent" });
    const named = await definitions().latest("station", "named");
    const anonymous = await definitions().latest("station", "anonymous");

    expect({ named: named?.createdBy, anonymous: anonymous?.createdBy }).toEqual({ named: "alice", anonymous: null });
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore kinds", ({ definitions }) => {
  it("does not find a line by its hash as a station, nor list it among stations", async () => {
    const line = await definitions().put("line", "review", { entry: "a" });

    expect({
      found: await definitions().byHashOnly("station", line.hash),
      listed: await definitions().listLatest("station"),
    }).toEqual({ found: null, listed: [] });
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.latest", ({ definitions }) => {
  it("returns null for an id that was never put", async () => {
    expect(await definitions().latest("station", "missing")).toBeNull();
  });

  it("returns the most recently put version", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "review", { kind: "service" });

    const latest = await definitions().latest<{ kind: string }>("station", "review");

    expect(latest?.body.kind).toBe("service");
  });

  it("never returns an archived version", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().archive("station", "review");

    expect(await definitions().latest("station", "review")).toBeNull();
  });

  it("returns the body as JSON: dates as ISO strings, undefined fields left out", async () => {
    await definitions().put("station", "json-body", { prompt: "triage", when: new Date("2026-12-04T10:00:00Z"), dropped: undefined });

    expect((await definitions().latest("station", "json-body"))?.body).toStrictEqual({ prompt: "triage", when: "2026-12-04T10:00:00.000Z" });
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.byHash", ({ definitions }) => {
  it("returns the exact version named, even after a newer one exists", async () => {
    const first = await definitions().put("station", "review", { kind: "agent" });

    await definitions().put("station", "review", { kind: "service" });

    const pinned = await definitions().byHash<{ kind: string }>("station", "review", first.hash);

    expect(pinned?.body.kind).toBe("agent");
  });

  it("returns null for a hash that was never put", async () => {
    expect(await definitions().byHash("station", "review", "sha256-nonexistent")).toBeNull();
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.byHashOnly", ({ definitions }) => {
  it("finds the version by hash alone, with no id given", async () => {
    const put = await definitions().put("station", "review", { kind: "agent" });

    const found = await definitions().byHashOnly<{ kind: string }>("station", put.hash);

    expect(found?.body.kind).toBe("agent");
  });

  it("returns null for a hash that was never put", async () => {
    expect(await definitions().byHashOnly("station", "sha256-nonexistent")).toBeNull();
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.listLatest", ({ definitions }) => {
  it("returns the latest version of every id, one row each", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "review", { kind: "service" });
    await definitions().put("station", "triage", { kind: "human" });

    const latest = await definitions().listLatest<{ kind: string }>("station");

    expect(latest.map((row) => ({ id: row.id, kind: row.body.kind }))).toEqual(
      expect.arrayContaining([{ id: "review", kind: "service" }, { id: "triage", kind: "human" }]),
    );
  });

  it("returns the ids in alphabetical order, whatever order they were put in", async () => {
    await definitions().put("station", "triage", { kind: "human" });
    await definitions().put("station", "review", { kind: "agent" });

    const latest = await definitions().listLatest("station");

    expect(latest.map((row) => row.id)).toEqual(["review", "triage"]);
  });

  it("lists the latest of each id by code point, so pr-z comes before prb", async () => {
    await definitions().put("station", "prb", { kind: "agent" });
    await definitions().put("station", "pr-z", { kind: "agent" });

    const latest = await definitions().listLatest("station");

    expect(latest.map((row) => row.id)).toEqual(["pr-z", "prb"]);
  });

  it("narrows to one id when given", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "triage", { kind: "human" });

    const latest = await definitions().listLatest<{ kind: string }>("station", "review");

    expect(latest.map((row) => row.id)).toEqual(["review"]);
  });

  it("excludes an archived id", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().archive("station", "review");

    expect(await definitions().listLatest("station")).toEqual([]);
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.versions", ({ definitions }) => {
  it("returns every version, newest first", async () => {
    await definitions().put("station", "review", { kind: "agent" });
    await definitions().put("station", "review", { kind: "service" });

    const versions = await definitions().versions<{ kind: string }>("station", "review");

    expect(versions.map((version) => version.body.kind)).toEqual(["service", "agent"]);
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.archive", ({ definitions }) => {
  it("leaves an archived version reachable by its exact hash", async () => {
    const put = await definitions().put("station", "review", { kind: "agent" });

    await definitions().archive("station", "review");

    expect(await definitions().byHash("station", "review", put.hash)).not.toBeNull();
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore.linesStartedBy", ({ definitions }) => {
  const OPENED = "lines-started-by.pull_request.opened";
  const CLOSED = "lines-started-by.pull_request.closed";

  it("omits a line whose older version declared the event but whose latest does not", async () => {
    await definitions().put("line", "started-by-outdated", { start: { on: [OPENED] } });
    await definitions().put("line", "started-by-outdated", { start: { on: [CLOSED] } });

    expect(await definitions().linesStartedBy(OPENED)).toEqual([]);
  });

  it("omits an archived line that declares the event", async () => {
    await definitions().put("line", "started-by-archived", { start: { on: [OPENED] } });
    await definitions().archive("line", "started-by-archived");

    expect(await definitions().linesStartedBy(OPENED)).toEqual([]);
  });

  it("omits a line whose latest body has no start, next to a line declaring the event", async () => {
    await definitions().put("line", "started-by-no-start", { name: "no start" });
    await definitions().put("line", "started-by-declaring", { start: { on: [OPENED] } });

    const started = await definitions().linesStartedBy(OPENED);

    expect(started.map((row) => row.id)).toEqual(["started-by-declaring"]);
  });

  it("lists the lines by code point, so pr-z comes before prb", async () => {
    await definitions().put("line", "prb", { start: { on: [OPENED] } });
    await definitions().put("line", "pr-z", { start: { on: [OPENED] } });

    const started = await definitions().linesStartedBy(OPENED);

    expect(started.map((row) => row.id)).toEqual(["pr-z", "prb"]);
  });

  it("returns only the line declaring the event, at its latest hash", async () => {
    await definitions().put("line", "started-by-other", { start: { on: [CLOSED] } });
    await definitions().put("line", "started-by-match", { start: { on: [CLOSED] } });
    const latest = await definitions().put("line", "started-by-match", { start: { on: [OPENED, CLOSED] } });

    const started = await definitions().linesStartedBy(OPENED);

    expect(started.map((row) => ({ id: row.id, hash: row.hash }))).toEqual([{ id: "started-by-match", hash: latest.hash }]);
  });
}, { needs: ["definitions"] });

describeOnEachStore("DefinitionsStore body key order", ({ definitions }) => {
  it("returns keys shorter first then by bytes at every depth, as jsonb does", async () => {
    await definitions().put("line", "ship", { pr_url: "u", repo: "r", args: { aaaa: 1, bcd: 2, abc: 3, Zed: 4 } });
    const latest = await definitions().latest("line", "ship");

    expect(JSON.stringify(latest?.body)).toEqual(JSON.stringify({ args: { Zed: 4, abc: 3, bcd: 2, aaaa: 1 }, repo: "r", pr_url: "u" }));
  });

  it("returns integer-like keys first in numeric order then the others for 22, 1 and abc", async () => {
    await definitions().put("line", "ship", { abc: 1, "22": 2, "1": 3 });
    const latest = await definitions().latest("line", "ship");

    expect(JSON.stringify(latest?.body)).toEqual('{"1":3,"22":2,"abc":1}');
  });
}, { needs: ["definitions"] });
