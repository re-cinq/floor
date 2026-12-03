import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const PUT_BODY = {
  kind: "agent",
  agentDefinition: "reviewer",
  outcomes: ["success"],
  needs: [],
  produces: [],
};

interface StationRow {
  body: { kind: string; outcomes: string[] };
}

async function putThenGet(payload: object) {
  const put = await injectJson<{ errors: string[] }>(server(), { method: "PUT", url: "/stations/review", headers: authHeaders(), payload });
  const after = await injectJson<StationRow>(server(), { method: "GET", url: "/stations/review", headers: authHeaders() });

  return { put, after };
}

describe("PUT /stations/:id produce and outcome descriptions", () => {
  it("returns 400 and writes nothing for a file produce that takes an enum", async () => {
    const produces = [{ name: "test_evidence", kind: "file", enum: ["passed"] }];

    const { put, after } = await putThenGet({ ...PUT_BODY, produces });

    expect({ statusCode: put.statusCode, errors: put.result.errors, afterStatus: after.statusCode }).toEqual({
      statusCode: 400,
      errors: ["produces.0: produce test_evidence is a file and takes no enum"],
      afterStatus: 404,
    });
  });

  it("returns 400 and writes nothing for an outcomeDescriptions key that is not an outcome", async () => {
    const { put, after } = await putThenGet({ ...PUT_BODY, outcomes: ["links_only"], outcomeDescriptions: { shipped: "It went out." } });

    expect({ statusCode: put.statusCode, errors: put.result.errors, afterStatus: after.statusCode }).toEqual({
      statusCode: 400,
      errors: ["outcomeDescriptions: names shipped, which is not one of the station's outcomes"],
      afterStatus: 404,
    });
  });

  it("keeps the produce enum, produce description and outcomeDescriptions a station was put with", async () => {
    const body = {
      ...PUT_BODY,
      outcomes: ["links_only", "whole_diff"],
      produces: [{ name: "scope", kind: "value", enum: ["links_only", "whole_diff"], description: "How much of the diff ships" }],
      outcomeDescriptions: { links_only: "Only links changed.", failed: "The station broke." },
    };

    const { put, after } = await putThenGet(body);

    expect({ putStatus: put.statusCode, body: after.result.body }).toMatchObject({ putStatus: 200, body });
  });
});
