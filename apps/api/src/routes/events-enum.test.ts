import { describe, expect, it } from "vitest";
import { postReport, type PostedReport } from "../report-fixtures.js";
import { mintVisitToken } from "../visit-token.js";
import { VISIT_TOKEN_SECRET, authHeaders, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();
const FUTURE_DEADLINE = new Date("2026-01-01T01:00:00Z");

async function openReviewerVisit(): Promise<string> {
  await deps().definitions.put("line", "line", { entry: "review", exit: "done", args: {}, nodes: [{ id: "review", station: "reviewer" }, { id: "done" }], edges: [] });
  await deps().definitions.put("station", "reviewer", {
    kind: "human",
    outcomes: ["success"],
    needs: [],
    produces: [{ name: "review_mode", kind: "value", enum: ["links_only", "whole_diff"] }],
  });
  const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });
  const { visit } = await deps().runs.openVisit(run.id, "review", 1);

  return visit.id;
}

function postReviewMode(visitId: string, reviewMode: unknown, headers = authHeaders()): Promise<PostedReport> {
  return postReport(server(), visitId, { visitId, report: { outcome: "success", produced: { review_mode: reviewMode } } }, { headers });
}

const enumRefusal = "review_mode cannot be full: station reviewer allows links_only, whole_diff";

describe("POST /events with a station_run.reported giving a value outside the produce's enum", () => {
  it.each([
    { caller: "the service token", headersOf: () => authHeaders() },
    { caller: "the visit's own visit token", headersOf: (visitId: string) => ({ authorization: `Bearer ${mintVisitToken(visitId, FUTURE_DEADLINE, VISIT_TOKEN_SECRET)}` }) },
  ])("answers 400 and queues nothing for review_mode full when $caller posts it", async ({ headersOf }) => {
    const visitId = await openReviewerVisit();
    const refusal = await postReviewMode(visitId, "full", headersOf(visitId));

    expect(refusal).toEqual({ status: 400, body: { type: "about:blank", title: "Bad Request", status: 400, detail: enumRefusal }, queued: [] });
  });

  it("answers 201 and queues the report for review_mode links_only", async () => {
    const visitId = await openReviewerVisit();
    const accepted = await postReviewMode(visitId, "links_only");

    expect(accepted).toMatchObject({ status: 201, queued: [{ name: "station_run.reported" }] });
  });

  it.each([
    { kind: "a number", value: 3 },
    { kind: "null", value: null },
  ])("answers 400 and queues nothing for review_mode $value, $kind", async ({ value }) => {
    const visitId = await openReviewerVisit();
    const refusal = await postReviewMode(visitId, value);

    expect(refusal).toMatchObject({ status: 400, queued: [] });
  });
});
