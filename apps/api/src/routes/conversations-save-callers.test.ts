import { describe, expect, it } from "vitest";
import { workStarted } from "../test-fixtures.js";
import { VISIT_TOKEN_SECRET, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server, deps } = setupTestServer();

const DEADLINE = new Date("2026-01-01T01:00:00Z");
const ARCHIVE = Buffer.from("archive-of-someone-else");

async function saveFor(visitId: string, authorization: string) {
  const response = await server().inject({ method: "POST", url: `/conversations/${visitId}`, headers: { authorization }, payload: ARCHIVE });

  return { status: response.statusCode, body: JSON.parse(response.payload) as Record<string, unknown> };
}

describe("POST /conversations/:id, refusals that save nothing", () => {
  it("returns 403 for one visit's token saving a conversation for another visit, which records no session", async () => {
    const mine = await workStarted(deps());
    const theirs = await workStarted(deps());

    const answered = await saveFor(theirs.visitId, `Bearer ${mintVisitToken(mine.visitId, DEADLINE, VISIT_TOKEN_SECRET)}`);

    expect({ answered, saved: await deps().records.latest(theirs.visitId, "session") }).toEqual({
      answered: { status: 403, body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only touch its own visit" } },
      saved: null,
    });
  });

  it('returns 401 for the bearer "made-up", which records no session', async () => {
    const { visitId } = await workStarted(deps());

    const answered = await saveFor(visitId, "Bearer made-up");

    expect({ answered, saved: await deps().records.latest(visitId, "session") }).toEqual({
      answered: { status: 401, body: { type: "about:blank", title: "Unauthorized", status: 401, detail: "missing or invalid bearer token" } },
      saved: null,
    });
  });
});
