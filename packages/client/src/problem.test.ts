import { describe, expect, it } from "vitest";
import { FloorProblem } from "./problem.js";

describe("the message of a FloorProblem", () => {
  it("lists both field errors after the detail when the floor answers 400 with two errors", () => {
    const problem = {
      type: "about:blank",
      title: "bad request",
      status: 400,
      detail: "invalid agent_definition body",
      errors: ["settings.config.mcp_servers.0.url: Invalid URL", "settings.timeoutMinutes: Invalid input"],
    };

    const refused = new FloorProblem(problem, { method: "POST", path: "/agent-definitions" });

    expect(refused.message).toBe(
      "the floor refused POST /agent-definitions with 400: invalid agent_definition body: settings.config.mcp_servers.0.url: Invalid URL; settings.timeoutMinutes: Invalid input",
    );
  });

  it("keeps the detail alone when the floor answers 400 with an empty errors list", () => {
    const problem = { type: "about:blank", title: "bad request", status: 400, detail: "invalid agent_definition body", errors: [] };

    const refused = new FloorProblem(problem, { method: "POST", path: "/agent-definitions" });

    expect(refused.message).toBe("the floor refused POST /agent-definitions with 400: invalid agent_definition body");
  });

  it("ends with the title when the floor answers 404 with no detail and no errors", () => {
    const problem = { type: "about:blank", title: "not found", status: 404 };

    const refused = new FloorProblem(problem, { method: "GET", path: "/agent-definitions/ghost" });

    expect(refused.message).toBe("the floor refused GET /agent-definitions/ghost with 404: not found");
  });
});
