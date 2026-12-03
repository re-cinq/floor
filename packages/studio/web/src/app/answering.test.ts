import { describe, expect, it, vi } from "vitest";
import { answeringOf } from "./answering";
import type { StandInAction } from "./stand-in-report";

describe("answeringOf", () => {
  const reviewed: StandInAction = { kind: "report", outcome: "reviewed", fields: [], others: [] };
  const tools = { report: vi.fn(), sendEvent: vi.fn(), listFolder: undefined };

  it("returns undefined when the visit's node has no station id", () => {
    expect(answeringOf({ visitId: "visit-1", stationId: undefined, actions: [reviewed] }, tools)).toBeUndefined();
  });
});
