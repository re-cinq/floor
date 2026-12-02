import { describe, expect, it } from "vitest";
import { WORKER_EVENT_NAMES } from "./event-names.js";

describe("WORKER_EVENT_NAMES", () => {
  it("lists dispatch, abort and agent definition changes", () => {
    expect(WORKER_EVENT_NAMES).toEqual(["station_run.dispatch", "station_run.abort", "agent_definition.changed"]);
  });
});
