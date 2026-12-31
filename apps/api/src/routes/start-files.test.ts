import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const TWO_FILES_LINE = {
  entry: "review",
  exit: "done",
  args: {},
  files: { plan: "sha256-missing-plan", notes: "sha256-missing-notes" },
  nodes: [{ id: "review" }, { id: "done" }],
  edges: [{ from: "review", to: "done", on: "success" }],
};

describe("POST /assembly-lines/:id/start with a replaced line file", () => {
  it("answers 400 naming \"notes\" alone when the start replaces \"plan\" and both blobs are missing", async () => {
    await deps().definitions.put("line", "two-files", TWO_FILES_LINE);
    const payload = { repo: "r", startItems: { plan: { kind: "value", ref: "override", by: "start" } } };

    const response = await injectJson<{ detail: string }>(server(), { method: "POST", url: "/assembly-lines/two-files/start", headers: authHeaders(), payload });

    expect({ statusCode: response.statusCode, detail: response.result.detail }).toEqual({ statusCode: 400, detail: 'file "notes" names blob "sha256-missing-notes", which does not exist' });
  });
});
