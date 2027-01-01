import { basename, dirname } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_BLOB_BYTES } from "@re-cinq/floor-assembly-lines";
import { WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { call, LOCAL_HOST, readJson, SERVICE_TOKEN, visitsOf } from "./embedded-floor.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import { BRIEF_COLLECTION, inTeamGroup, KEYED_GREET_COLLECTION, NOTHING_HELD, OTHER_LINE_WITH_STATION_NAMED_WORK, OTHER_LINE_WITH_UNSET_MCP_URL, UNKEYED_GREET_COLLECTION, UNUSED_AGENT_WITHOUT_IMAGE, useFloorRig, workerWithMcpUrlSetting } from "./floor-run-start.fixtures.js";
import { startFloorRun } from "./floor-run-start.js";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";

describe("startFloorRun", () => {
  const rig = useFloorRig();

  afterEach(() => vi.unstubAllEnvs());

  const startGreet = async (entered: Record<string, string>, lineId = "greet", files = KEYED_GREET_COLLECTION) =>
    (await startFloorRun(rig.access, { collectionDir: rig.collectionOf(files), lineId, entered, hostKeys: [] })).run;

  const startWorker = async (access = rig.access, files = WORKER_COLLECTION) =>
    (await startFloorRun(access, { collectionDir: rig.collectionOf(files), lineId: "flow", entered: { ticket: "T-1" }, hostKeys: [] })).run;

  const startBrief = async (path: string) =>
    (await startFloorRun(rig.access, { collectionDir: rig.collectionOf(BRIEF_COLLECTION), lineId: "brief-line", entered: { brief: path }, hostKeys: [] })).run;

  const openVisitsOf = async (runId: string) => {
    await vi.waitFor(async () => expect(await visitsOf(rig.floor, runId)).toHaveLength(1));

    return visitsOf(rig.floor, runId);
  };

  it("refuses the line and holds nothing when the collection has no line nobody-home", async () => {
    expect(await rig.refusedWith(startGreet({ name: "Ada" }, "nobody-home"))).toEqual({ refusal: "the collection has no line nobody-home", held: NOTHING_HELD });
  });

  it("refuses the missing name and holds nothing when greet is given no name", async () => {
    expect(await rig.refusedWith(startGreet({}))).toEqual({ refusal: "greet cannot start: name is missing", held: NOTHING_HELD });
  });

  it("refuses the missing name and holds nothing when greet is given a blank name", async () => {
    expect(await rig.refusedWith(startGreet({ name: "   " }))).toEqual({ refusal: "greet cannot start: name is missing", held: NOTHING_HELD });
  });

  it("refuses the line and holds nothing when greet has no arg marked subject", async () => {
    const refused = rig.refusedWith(startGreet({ name: "Ada" }, "greet", UNKEYED_GREET_COLLECTION));

    expect(await refused).toEqual({
      refusal: "greet/assembly-line.yaml: no arg carries subject: true, so the floor cannot refuse a second run for the same subject",
      held: NOTHING_HELD,
    });
  });

  it("refuses the file with its reason and holds nothing when an agent file in the started line's folder has no image", async () => {
    const refused = rig.refusedWith(startWorker(rig.access, [...WORKER_COLLECTION, UNUSED_AGENT_WITHOUT_IMAGE]));

    expect(await refused).toEqual({
      refusal: "flow/agents/spare.md: spare has no image, and a full agent definition needs a prompt, an image and timeout_minutes",
      held: NOTHING_HELD,
    });
  });

  it("refuses the file with its group path and holds nothing when an agent file in the started line's folder in the group team has no image", async () => {
    const refused = rig.refusedWith(startWorker(rig.access, inTeamGroup([...WORKER_COLLECTION, UNUSED_AGENT_WITHOUT_IMAGE])));

    expect(await refused).toEqual({
      refusal: "team/flow/agents/spare.md: spare has no image, and a full agent definition needs a prompt, an image and timeout_minutes",
      held: NOTHING_HELD,
    });
  });

  it("starts flow and holds only flow when the other line greet in the group team has no arg marked subject", async () => {
    const run = await startWorker(rig.access, inTeamGroup([...WORKER_COLLECTION, ...UNKEYED_GREET_COLLECTION]));

    expect(await rig.holding()).toEqual({ lines: ["flow"], stations: ["work"], agentDefinitions: ["worker"], runs: [run.id] });
  });

  it("refuses with fetch failed and holds nothing when nobody listens on the floor port", async () => {
    const unreachable = { url: `http://${LOCAL_HOST}:${await vacantPort()}`, token: SERVICE_TOKEN };

    expect(await rig.refusedWith(startWorker(unreachable))).toEqual({ refusal: "fetch failed", held: NOTHING_HELD });
  });

  it("refuses with the floor's 401 and holds nothing when the service token is wrong", async () => {
    const refused = rig.refusedWith(startWorker({ url: rig.access.url, token: "wrong-token" }));

    expect(await refused).toEqual({ refusal: "the floor refused GET /agent-definitions/worker with 401: missing or invalid bearer token", held: NOTHING_HELD });
  });

  it("refuses the missing file and holds nothing when the brief path is not on disk", async () => {
    expect(await rig.refusedWith(startBrief("/nowhere/brief.md"))).toEqual({ refusal: "brief: the file /nowhere/brief.md is not on disk", held: NOTHING_HELD });
  });

  it("refuses with the floor's blob cap and holds nothing when the brief file is one byte over the cap", async () => {
    const refused = rig.refusedWith(startBrief(rig.fileWith("a".repeat(MAX_BLOB_BYTES + 1))));

    expect(await refused).toEqual({ refusal: `the floor refused POST /blobs with 413: Payload content length greater than maximum allowed: ${MAX_BLOB_BYTES}`, held: NOTHING_HELD });
  });

  it.each([
    { blocker: "a pinned station", nodeStation: "      station: work@abc123\n", reasons: "node work pins station work@abc123, and a local test run only has the station its file defines: remove the pin to test it" },
    { blocker: "an unknown station", nodeStation: "      station: nobody\n", reasons: 'node "work" names unknown station "nobody"' },
    {
      blocker: "a fan-out node",
      nodeStation: "      station: work\n      fanout:\n        over: tickets\n        to: done\n",
      reasons: 'node "work" fans out over "tickets", which its station does not produce as a value; node "done" is the body of a fan-out and needs an edge for failed; node work fans out to done, and a local test run cannot fan out yet',
    },
  ])("refuses the start and holds nothing when the line has $blocker", async ({ nodeStation, reasons }) => {
    const [line, agent] = WORKER_COLLECTION;
    const refused = rig.refusedWith(startWorker(rig.access, [{ ...line, text: line.text.replace("      station: work\n", nodeStation) }, agent]));

    expect(await refused).toEqual({ refusal: `flow cannot start: ${reasons}`, held: NOTHING_HELD });
  });

  it("refuses the url as not a folder and holds nothing when greet takes its name as a git argument and is given https://example.com/ada.git", async () => {
    const gitGreet = KEYED_GREET_COLLECTION.map((file) => ({ ...file, text: file.text.replaceAll("kind: value", "kind: git") }));
    const refused = rig.refusedWith(startGreet({ name: "https://example.com/ada.git" }, "greet", gitGreet));

    expect(await refused).toEqual({ refusal: "https://example.com/ada.git is not a folder on disk", held: NOTHING_HELD });
  });

  it("starts an open run of greet on the floor, with its line, station and one open visit at the entry node", async () => {
    const run = await startGreet({ name: "Ada" });
    const visits = await openVisitsOf(run.id);

    expect({
      run: { lineId: run.lineId, outcome: run.outcome, startItems: run.startItems },
      held: await rig.holding(),
      visits: visits.map(({ nodeId, report }) => ({ nodeId, report })),
    }).toEqual({
      run: { lineId: "greet", outcome: null, startItems: { name: { kind: "value", ref: "Ada", by: "start" } } },
      held: { ...NOTHING_HELD, lines: ["greet"], stations: ["greeter"], runs: [run.id] },
      visits: [{ nodeId: "greeting", report: null }],
    });
  });

  it("puts the agent definition worker on the floor when the line has an agent station", async () => {
    await startWorker();

    expect((await rig.holding()).agentDefinitions).toEqual(["worker"]);
  });

  it("joins the open run and the floor holds one run when greet starts twice for the name Ada", async () => {
    const first = await startGreet({ name: "Ada" });
    const second = await startGreet({ name: "Ada" });

    expect({ sameRun: second.id === first.id, runs: (await rig.holding()).runs }).toEqual({ sameRun: true, runs: [first.id] });
  });

  it("opens a second run and leaves the line version as it was when greet starts for the names Ada and Grace", async () => {
    const first = await startGreet({ name: "Ada" });
    const linesAfterFirst = await readJson(rig.floor, "/assembly-lines");
    const second = await startGreet({ name: "Grace" });

    expect({ lines: await readJson(rig.floor, "/assembly-lines"), runs: (await rig.holding()).runs }).toEqual({
      lines: linesAfterFirst,
      runs: [first.id, second.id].sort(),
    });
  });

  it("starts flow and holds only flow when the other line greet in the collection has no arg marked subject", async () => {
    const run = await startWorker(rig.access, [...WORKER_COLLECTION, ...UNKEYED_GREET_COLLECTION]);

    expect(await rig.holding()).toEqual({ lines: ["flow"], stations: ["work"], agentDefinitions: ["worker"], runs: [run.id] });
  });

  it("starts flow and holds none of other-line's line, stations or agents when other-line's agent has an mcp_servers url left as ${LORE_MCP_URL}", async () => {
    const run = await startWorker(rig.access, [...WORKER_COLLECTION, ...OTHER_LINE_WITH_UNSET_MCP_URL]);

    expect(await rig.holding()).toEqual({ lines: ["flow"], stations: ["work"], agentDefinitions: ["worker"], runs: [run.id] });
  });

  it("starts flow and holds only flow's station and agent when other-line has a station of the same id work with the agent auditor", async () => {
    const run = await startWorker(rig.access, [...WORKER_COLLECTION, ...OTHER_LINE_WITH_STATION_NAMED_WORK]);

    expect(await rig.holding()).toEqual({ lines: ["flow"], stations: ["work"], agentDefinitions: ["worker"], runs: [run.id] });
  });

  it("refuses with the floor's 400 naming agent worker and holds nothing when worker's mcp_servers url is left as ${LORE_MCP_URL}", async () => {
    const refused = rig.refusedWith(startWorker(rig.access, workerWithMcpUrlSetting()));

    expect(await refused).toEqual({
      refusal: 'the floor refused POST /agent-definitions with 400: invalid agent_definition "worker" body: settings.config.mcp_servers.0.url: Invalid URL',
      held: NOTHING_HELD,
    });
  });

  it("starts flow and holds agent worker with its mcp_servers url filled from LORE_MCP_URL in the environment", async () => {
    const collectionDir = rig.collectionOf(workerWithMcpUrlSetting());

    await startFloorRun(rig.access, { collectionDir, lineId: "flow", entered: { ticket: "T-1" }, hostKeys: [], env: { LORE_MCP_URL: "http://127.0.0.1:7/mcp" } });

    expect(await readJson(rig.floor, "/agent-definitions/worker")).toMatchObject({
      body: { settings: { config: { mcp_servers: [{ name: "lore", url: "http://127.0.0.1:7/mcp" }] } } },
    });
  });

  it("keeps the image text ${AGENT_IMAGE} on the agent definition when the variable is unset", async () => {
    vi.stubEnv("AGENT_IMAGE", undefined);
    await startFloorRun(rig.access, { collectionDir: rig.collectionOf(REVIEW_LOOP_COLLECTION), lineId: "review-loop", entered: { topic: "tides" }, hostKeys: [] });

    expect(await readJson(rig.floor, "/agent-definitions/draft-writer")).toMatchObject({ body: { settings: { image: "${AGENT_IMAGE}" } } });
  });

  it.each([
    { entered: "a file on disk", briefOf: (path: string) => path },
    { entered: "a ~ path and HOME is its folder", briefOf: (path: string) => `~/${basename(path)}` },
  ])("stores the brief's bytes as a blob and starts the run with its hash when brief is $entered", async ({ briefOf }) => {
    const path = rig.fileWith("Review the tides.\n");

    vi.stubEnv("HOME", dirname(path));
    const run = await startBrief(briefOf(path));
    const { kind, ref, by } = run.startItems.brief;
    const stored = await call(rig.floor, `/blobs/${ref}`, {}, SERVICE_TOKEN);

    expect({ item: { kind, by }, blobText: await stored.text() }).toEqual({ item: { kind: "file", by: "start" }, blobText: "Review the tides.\n" });
  });
});
