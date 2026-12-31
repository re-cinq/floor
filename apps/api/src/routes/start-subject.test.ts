import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const DIGEST_LINE = { id: "digest", entry: "work", exit: "end", args: { target: { kind: "git", subject: true } }, nodes: [{ id: "work" }, { id: "end" }], edges: [{ from: "work", to: "end", on: "success" }] };

function startOn(repo: string) {
  const payload = { repo, startItems: { target: { kind: "git", ref: `${repo}@main`, by: "start" } } };

  return injectJson<{ run: { id: string; subjectKey: string }; joined: boolean }>(server(), { method: "POST", url: "/assembly-lines/digest/start", headers: authHeaders(), payload });
}

describe("POST /assembly-lines/:id/start on a git subject", () => {
  it("answers 201 for Re-Cinq/Otto@main, then 200 joining that run for re-cinq/otto@main", async () => {
    await injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: DIGEST_LINE });

    const first = await startOn("github.com/Re-Cinq/Otto");
    const second = await startOn("github.com/re-cinq/otto");

    const { run } = first.result;
    const { run: joinedRun } = second.result;

    expect({ statuses: [first.statusCode, second.statusCode], sameRun: joinedRun.id === run.id, subjectKey: run.subjectKey }).toEqual({ statuses: [201, 200], sameRun: true, subjectKey: "target:github.com/re-cinq/otto@main" });
  });
});
