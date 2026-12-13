import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestSchema } from "../protocol.js";
import { clustersListHandler } from "./clusters-list-request.js";
import { collectionView } from "./collection-view.js";
import { experimentStartHandler } from "./experiment-run-request.js";
import { experimentSaveHandler } from "./experiment-save-request.js";
import { cellCollectionFiles, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const HTTP_OK = 200;
const HTTP_SERVER_ERROR = 500;
const HTTP_UNAUTHORIZED = 401;
const SCHEMA_VERSION = 12;
const SEEN = "2026-12-13T10:00:00.000Z";
const FLOOR_TIMEOUT_TEST_MS = 15_000;
const VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });

const folders: string[] = [];
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(stops.splice(0).map((stop) => stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  folders.push(folder);

  return folder;
}

function knownFloor(url: string): void {
  const home = scratch("runs-on-refusals-config-");

  mkdirSync(join(home, "floor-studio"));
  writeFileSync(join(home, "floor-studio", "floors.json"), JSON.stringify([{ name: "prod", url, token_env: "RUNS_ON_REFUSALS_TOKEN" }]));
  vi.stubEnv("XDG_CONFIG_HOME", home);
  vi.stubEnv("RUNS_ON_REFUSALS_TOKEN", "a-token");
}

async function floorAnswering(answer: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> {
  const server = createServer(answer);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  stops.push(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );

  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function neverAnswers(): void {
  return undefined;
}

function refusalOf(pending: Promise<unknown>): Promise<string> {
  return pending.then(
    () => "not refused",
    (error: Error) => error.message,
  );
}

describe("experiment.start on a cluster", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#runs-on
  it("is refused as running on a cluster is not built yet, and writes no cell", async () => {
    const collectionDir = scratch("runs-on-refusals-collection-");

    knownFloor("http://127.0.0.1:1");
    vi.stubEnv("GIT_TERMINAL_PROMPT", "0");
    writeExperimentSetup(collectionDir, "alpha", experimentSpec("https://127.0.0.1:1/sample-repo.git", "abc1234", { runs_on: { floor: "prod", cluster: "east" } }));

    const refusal = await refusalOf(experimentStartHandler.handle({ ...IDLE_CONTEXT, runs: new Map(), readCollection: async () => VIEW, collectionDir }, { id: "s1", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" }));

    expect({ refusal, cellsWritten: existsSync(join(collectionDir, "experiments", "alpha", "cells")) }).toEqual({ refusal: "running on a cluster is not built yet", cellsWritten: false });
  });
});

describe("clusters.list with a floor that does not answer as a floor", () => {
  it("reports a floor whose /workers fails as one that cannot be reached", async () => {
    knownFloor(
      await floorAnswering((request, response) => {
        if (request.url === "/version") {
          response.writeHead(HTTP_OK, { "content-type": "application/json" });
          response.end(JSON.stringify({ sha: "dev", schemaVersion: SCHEMA_VERSION, runsLoop: true, clusters: [{ id: "east", build: "b1", subsystem: null, models: null, lastSeenAt: SEEN }] }));

          return;
        }

        response.writeHead(HTTP_SERVER_ERROR);
        response.end("boom");
      }),
    );

    const listed = await clustersListHandler.handle(IDLE_CONTEXT, { id: "c1", type: "clusters.list" });

    expect(listed).toEqual({ floors: [{ name: "prod", problem: "prod cannot be reached", clusters: [] }] });
  });

  it("reports a floor whose /version is not a version as one that cannot be reached", async () => {
    knownFloor(
      await floorAnswering((request, response) => {
        response.writeHead(HTTP_OK, { "content-type": "text/html" });
        response.end(`<html>${request.url ?? ""} is not a floor</html>`);
      }),
    );

    const listed = await clustersListHandler.handle(IDLE_CONTEXT, { id: "c2", type: "clusters.list" });

    expect(listed).toEqual({ floors: [{ name: "prod", problem: "prod cannot be reached", clusters: [] }] });
  });

  it(
    "reports a floor that does not answer within 5 s as one that cannot be reached",
    async () => {
      knownFloor(
        await floorAnswering(neverAnswers),
      );

      const listed = await clustersListHandler.handle(IDLE_CONTEXT, { id: "c3", type: "clusters.list" });

      expect(listed).toEqual({ floors: [{ name: "prod", problem: "prod cannot be reached", clusters: [] }] });
    },
    FLOOR_TIMEOUT_TEST_MS,
  );
});

describe("models.list runs_on", () => {
  it("refuses any runs_on other than local or a floor and cluster", () => {
    const accepted = (runsOn: unknown) => requestSchema.safeParse({ id: "m1", type: "models.list", runs_on: runsOn }).success;

    expect([accepted("local"), accepted({ floor: "prod", cluster: "east" }), accepted("somewhere"), accepted({ floor: "prod" }), accepted({ floor: "", cluster: "east" }), accepted(42)]).toEqual([true, true, false, false, false, false]);
  });
});

describe("clusters.list with a token the floor does not accept", () => {
  it("reports the floor as one that cannot be reached and lists none of its clusters", async () => {
    knownFloor(
      await floorAnswering((request, response) => {
        if (request.headers.authorization !== "Bearer the-real-token") {
          response.writeHead(HTTP_UNAUTHORIZED, { "content-type": "application/json" });
          response.end(JSON.stringify({ title: "unauthorized" }));

          return;
        }

        response.writeHead(HTTP_OK, { "content-type": "application/json" });
        response.end(request.url === "/version" ? JSON.stringify({ sha: "dev", schemaVersion: SCHEMA_VERSION, runsLoop: true, clusters: [{ id: "east", build: "b1", subsystem: null, models: null, lastSeenAt: SEEN }] }) : "[]");
      }),
    );

    const listed = await clustersListHandler.handle(IDLE_CONTEXT, { id: "c4", type: "clusters.list" });

    expect(listed).toEqual({ floors: [{ name: "prod", problem: "prod cannot be reached", clusters: [] }] });
  });
});

describe("clusters.list request shape", () => {
  it("refuses a clusters.list that carries any field beside id and type", () => {
    const accepted = (frame: Record<string, unknown>) => requestSchema.safeParse({ id: "c5", type: "clusters.list", ...frame }).success;

    expect([accepted({}), accepted({ floor: "prod" }), accepted({ token_env: "HOME" })]).toEqual([true, false, false]);
  });
});

describe("experiment.save with a malformed runs_on", () => {
  it.each([{ floor: "", cluster: "east" }, { floor: "prod", cluster: "" }, { floor: "prod", cluster: "east", url: "http://elsewhere" }, ["prod", "east"], null])("refuses %j and leaves experiment.json as it was", async (runsOn) => {
    const collectionDir = scratch("runs-on-refusals-save-");
    const file = join(collectionDir, "experiments", "alpha", "experiment.json");

    writeExperimentSetup(collectionDir, "alpha", experimentSpec("https://example.com/sample-repo.git", "abc1234"));
    const before = readFileSync(file, "utf8");

    const refusal = await refusalOf(experimentSaveHandler.handle({ ...IDLE_CONTEXT, collectionDir }, { id: "s2", type: "experiment.save", experiment_id: "alpha", experiment: experimentSpec("https://example.com/sample-repo.git", "abc1234", { runs_on: runsOn }) }));

    expect({ refused: refusal !== "not refused", unchanged: readFileSync(file, "utf8") === before }).toEqual({ refused: true, unchanged: true });
  });
});
