import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Refusal, blobHashOf, needPathOf } from "@re-cinq/floor-assembly-lines";
import type { NeedSpec } from "@re-cinq/floor-contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serviceLine } from "../test-run/test-run.fixtures.js";
import type { TestLine } from "../test-run/test-line.js";
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import { createBlobStore, type BlobStore } from "./blob-store.js";
import { visitBriefOf } from "./visit-brief.js";

const line: TestLine = {
  ...serviceLine,
  stations: new Map([
    [
      "publisher",
      {
        kind: "service",
        outcomes: ["success"],
        needs: [{ name: "release", kind: "value" }],
        produces: [{ name: "notes", kind: "file", path: "notes.md" }],
      },
    ],
  ]),
};
const run: TestRun = { line, startItems: {}, visits: [] };
const draftNeed = { name: "draft", kind: "file", path: "draft.md" } as const;
const runNeeding = (...needs: NeedSpec[]): TestRun => ({
  ...run,
  line: {
    ...line,
    stations: new Map([["publisher", { ...line.stations.get("publisher")!, needs }]]),
  },
});
const draftRun = runNeeding(draftNeed);
const repoNeed = { name: "repo", kind: "git" } as const;
const runId = "service-line-20261202-100000";
const floorUrl = "http://127.0.0.1:4100";
const token = "aa11";
const mintToken = () => token;
const waitingVisit: VisitState = {
  id: "001-publish-1",
  kind: "service",
  floorVisitId: "visit-7",
  nodeId: "publish",
  iteration: 1,
  station: "publisher",
  report: null,
  needs: { release: "v1.2" },
  openedAt: "2026-12-02T10:00:00.000Z",
};

describe("visit brief", () => {
  let folder: string;
  let blobFolder: string;
  let blobs: BlobStore;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "visit-brief-"));
    blobFolder = join(folder, "blobs");
    await mkdir(blobFolder);
    blobs = createBlobStore(blobFolder);
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  async function gitCheckout(): Promise<string> {
    const checkout = join(folder, "checkout");
    await mkdir(checkout);
    execFileSync("git", ["init"], { cwd: checkout });

    return checkout;
  }

  it("refuses a brief for 001-publish-1, which has no dispatch on the test floor", async () => {
    const visit: VisitState = { ...waitingVisit, kind: "stand-in", floorVisitId: undefined };

    await expect(visitBriefOf({ run, runId, visit, floorUrl, mintToken, blobs })).rejects.toThrow(
      new Refusal("visit 001-publish-1 has no dispatch on the test floor"),
    );
  });

  it("refuses the brief when draft's file gone.md is no longer on disk, storing nothing", async () => {
    const gonePath = join(folder, "gone.md");
    const visit: VisitState = { ...waitingVisit, needs: { draft: gonePath } };

    expect({
      refusal: await visitBriefOf({ run: draftRun, runId, visit, floorUrl, mintToken, blobs }).catch((error: unknown) => error),
      stored: readdirSync(blobFolder),
    }).toEqual({
      refusal: new Refusal(`the file of need draft is not on disk: ${gonePath}`),
      stored: [],
    });
  });

  it.each([
    { description: "a folder without .git", prepare: (path: string) => mkdir(path) },
    { description: "a missing folder", prepare: () => Promise.resolve() },
  ])("refuses the brief when repo's checkout is $description", async ({ prepare }) => {
    const checkout = join(folder, "checkout");
    await prepare(checkout);
    const visit: VisitState = { ...waitingVisit, needs: { repo: checkout } };

    await expect(
      visitBriefOf({ run: runNeeding(repoNeed), runId, visit, floorUrl, mintToken, blobs }),
    ).rejects.toThrow(new Refusal(`the checkout of need repo is not a git repository: ${checkout}`));
  });

  it("answers the one value need and the produces of a waiting service visit", async () => {
    expect(await visitBriefOf({ run, runId, visit: waitingVisit, floorUrl, mintToken, blobs })).toEqual({
      visitId: "visit-7",
      runId,
      lineId: "service-line",
      nodeId: "publish",
      iteration: 1,
      floorBaseUrl: floorUrl,
      token,
      deadlineMinutes: 60,
      settings: null,
      needs: [{ name: "release", kind: "value", value: "v1.2" }],
      produces: [{ name: "notes", kind: "file", path: "notes.md" }],
      conversation: { mode: "new", save: false },
    });
  });

  it("gives the file need draft as a blob url and stores its DRAFT bytes as octet-stream", async () => {
    const draftFile = join(folder, "draft-on-disk.md");
    const bytes = Buffer.from("DRAFT");
    await writeFile(draftFile, bytes);
    const visit: VisitState = { ...waitingVisit, needs: { draft: draftFile } };
    const hash = blobHashOf(bytes);

    const brief = await visitBriefOf({ run: draftRun, runId, visit, floorUrl, mintToken, blobs });

    expect({ needs: brief.needs, stored: await blobs.read(hash) }).toEqual({
      needs: [{ name: "draft", kind: "file", path: needPathOf(draftNeed), url: `${floorUrl}/blobs/${hash}` }],
      stored: { bytes, contentType: "application/octet-stream" },
    });
  });

  it("gives the value need release before the file need draft, as the floor does", async () => {
    const draftFile = join(folder, "draft-on-disk.md");
    await writeFile(draftFile, "DRAFT");
    const visit: VisitState = { ...waitingVisit, needs: { draft: draftFile, release: "v1.2" } };
    const hash = blobHashOf(Buffer.from("DRAFT"));
    const releaseNeed = { name: "release", kind: "value" } as const;

    const brief = await visitBriefOf({
      run: runNeeding(draftNeed, releaseNeed),
      runId,
      visit,
      floorUrl,
      mintToken,
      blobs,
    });

    expect(brief.needs).toEqual([
      { name: "release", kind: "value", value: "v1.2" },
      { name: "draft", kind: "file", path: needPathOf(draftNeed), url: `${floorUrl}/blobs/${hash}` },
    ]);
  });

  it("gives the placed needs draft and repo in the station's declared order, not the bag's", async () => {
    const draftFile = join(folder, "draft-on-disk.md");
    await writeFile(draftFile, "DRAFT");
    const visit: VisitState = { ...waitingVisit, needs: { repo: await gitCheckout(), draft: draftFile } };

    const brief = await visitBriefOf({ run: runNeeding(draftNeed, repoNeed), runId, visit, floorUrl, mintToken, blobs });

    expect(brief.needs.map((need) => need.name)).toEqual(["draft", "repo"]);
  });

  it("leaves out the declared file need draft that the bag does not hold, storing nothing", async () => {
    const brief = await visitBriefOf({ run: draftRun, runId, visit: waitingVisit, floorUrl, mintToken, blobs });

    expect({ needs: brief.needs, stored: readdirSync(blobFolder) }).toEqual({
      needs: [{ name: "release", kind: "value", value: "v1.2" }],
      stored: [],
    });
  });

  it("gives the git need repo as its local checkout at HEAD, read access", async () => {
    const checkout = await gitCheckout();
    const visit: VisitState = { ...waitingVisit, needs: { repo: checkout } };

    const brief = await visitBriefOf({ run: runNeeding(repoNeed), runId, visit, floorUrl, mintToken, blobs });

    expect(brief.needs).toEqual([
      { name: "repo", kind: "git", path: needPathOf(repoNeed), repoUrl: checkout, ref: "HEAD", access: "read" },
    ]);
  });

  it("gives the git need repo with write access when its spec asks for write", async () => {
    const checkout = await gitCheckout();
    const writeNeed = { ...repoNeed, access: "write" } as const;
    const visit: VisitState = { ...waitingVisit, needs: { repo: checkout } };

    const brief = await visitBriefOf({ run: runNeeding(writeNeed), runId, visit, floorUrl, mintToken, blobs });

    expect(brief.needs).toEqual([
      { name: "repo", kind: "git", path: needPathOf(writeNeed), repoUrl: checkout, ref: "HEAD", access: "write" },
    ]);
  });
});
