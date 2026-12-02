import { describe, expect, it } from "vitest";
import { modeOf, type VisitMode } from "./timeline.js";
import type { VisitKind } from "./visit-kind.js";

describe("modeOf", () => {
  it.each<{ kind: VisitKind; mode: VisitMode }>([
    { kind: "agent", mode: "local" },
    { kind: "service", mode: "simulated" },
    { kind: "stand-in", mode: "simulated" },
    { kind: "marker", mode: "simulated" },
  ])("records a $kind visit's mode as $mode", ({ kind, mode }) => {
    expect(modeOf(kind)).toBe(mode);
  });
});
