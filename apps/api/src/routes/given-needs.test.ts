import { afterAll, describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { startFakeGitProvider } from "../fake-git-provider.js";
import { VISIT_TOKEN_SECRET, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const provider = await startFakeGitProvider();
const { server, deps } = setupTestServer({ gitCredentialUrl: provider.url, gitCredentialToken: "test-git-credential-token" });

afterAll(async () => {
  await provider.close();
});

const DEADLINE = new Date("2026-01-01T01:00:00Z");

const MAKER: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [{ name: "items", kind: "value" }, { name: "doc", kind: "file" }] };

const EDITOR: StationBody = {
  kind: "service",
  outcomes: ["success"],
  needs: [{ name: "repo", kind: "git", access: "write" }, { name: "doc", kind: "file" }],
  produces: [{ name: "doc", kind: "file" }, { name: "repo", kind: "value" }],
};

const SPLIT = { id: "make", station: "maker", fanout: { over: "items", to: "edit" } };

const LINE: LineBody = {
  entry: SPLIT.id,
  exit: "done",
  args: { repo: { kind: "git" } },
  nodes: [SPLIT, { id: "edit", station: "editor" }, { id: "done" }],
  edges: [
    { from: "make", to: "edit", on: "success" },
    { from: "edit", to: "done", on: "success" },
  ],
};

async function branchOneAfterBranchZeroReported() {
  const { definitions, runs } = deps();

  await Promise.all([definitions.put("station", "maker", MAKER), definitions.put("station", "editor", EDITOR), definitions.put("line", "editing", LINE)]);
  const doc = await stored("doc as made");
  const { run } = await runs.start({ lineId: "editing", repo: "github.com/re-cinq/floor", startItems: { repo: { kind: "git", ref: "github.com/re-cinq/floor@main", by: "start", sha: "9e1f" } } });
  const { visit: made } = await runs.openVisit(run.id, "make", 1);

  await runs.report(made.id, { outcome: "success", produced: { items: JSON.stringify(["first", "second"]), doc } });
  const { visit: first } = await runs.openVisit(run.id, "edit", 1, 0);
  const { visit: second } = await runs.openVisit(run.id, "edit", 1, 1);
  const newer = await stored("doc by branch 0");

  await runs.report(first.id, { outcome: "success", produced: { doc: newer, repo: "github.com/re-cinq/other@main" } });
  const headers = { authorization: `Bearer ${mintVisitToken(second.id, DEADLINE, VISIT_TOKEN_SECRET)}` };

  return { visitId: second.id, headers, doc, newer };
}

async function stored(contents: string): Promise<string> {
  const { hash } = await deps().blobs.put(Buffer.from(contents));

  return hash;
}

async function readBlob(hash: string, headers: Record<string, string>) {
  const response = await injectJson(server(), { method: "GET", url: `/blobs/${hash}`, headers });

  return { status: response.statusCode, body: response.rawPayload.toString() };
}

async function askCredential(branch: { visitId: string; headers: Record<string, string> }, repo: string) {
  const response = await injectJson(server(), { method: "POST", url: `/station-runs/${branch.visitId}/git-credential`, headers: branch.headers, payload: { repo } });

  return { status: response.statusCode, body: response.result };
}

describe("GET /blobs/:hash, with the token of branch 1 after branch 0 reported a new doc", () => {
  it("returns 404 for branch 0's doc, which branch 1 was not given", async () => {
    const branch = await branchOneAfterBranchZeroReported();

    expect(await readBlob(branch.newer, branch.headers)).toMatchObject({ status: 404 });
  });

  it('returns "doc as made", the doc branch 1 was given', async () => {
    const branch = await branchOneAfterBranchZeroReported();

    expect(await readBlob(branch.doc, branch.headers)).toEqual({ status: 200, body: "doc as made" });
  });
});

describe("POST /station-runs/:id/git-credential, for branch 1 after branch 0 reported another repo", () => {
  it("returns 403 for re-cinq/other, never asking the provider", async () => {
    const branch = await branchOneAfterBranchZeroReported();
    const askedBefore = provider.asked.length;
    const answer = await askCredential(branch, "re-cinq/other");

    expect({ status: answer.status, asked: provider.asked.length - askedBefore }).toEqual({ status: 403, asked: 0 });
  });

  it("returns a write credential for re-cinq/floor, the repo branch 1 was given", async () => {
    const branch = await branchOneAfterBranchZeroReported();

    expect(await askCredential(branch, "re-cinq/floor")).toEqual({ status: 200, body: { username: "x-access-token", password: "ghs_write" } });
  });
});
