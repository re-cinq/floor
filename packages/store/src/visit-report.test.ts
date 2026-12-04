import { Refusal } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { applyReport } from "./visit-report.js";

describe("applyReport", () => {
  it("refuses a failed report on a visit that already reported success", () => {
    const stored = {
      report: { outcome: "success" },
      worker: "first",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    };
    const write = {
      visitId: "v1",
      report: { outcome: "failed" },
      worker: "second",
      now: new Date("2026-12-04T11:00:00Z"),
    };

    expect(() => applyReport(stored, write)).toThrow(
      new Refusal('visit "v1" already has a different report'),
    );
  });

  it("records the first report, its worker and the time on a visit with none", () => {
    const stored = { report: null, worker: null, finishedAt: null };
    const now = new Date("2026-12-04T11:00:00Z");
    const write = { visitId: "v1", report: { outcome: "success" }, worker: "ana", now };

    expect(applyReport(stored, write)).toEqual({ report: { outcome: "success" }, worker: "ana", finishedAt: now });
  });

  it("refuses the same outcome sent again with an extra field", () => {
    const stored = {
      report: { outcome: "success" },
      worker: "ana",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    };
    const write = {
      visitId: "v1",
      report: { outcome: "success", error: "late" },
      worker: "ben",
      now: new Date("2026-12-04T11:00:00Z"),
    };

    expect(() => applyReport(stored, write)).toThrow(
      new Refusal('visit "v1" already has a different report'),
    );
  });

  it("keeps the first worker and time when the same report comes again with its keys reordered", () => {
    const stored = {
      report: { outcome: "success", produces: { plan: { kind: "value", ref: "a" } } },
      worker: "ana",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    };
    const write = {
      visitId: "v1",
      report: { produces: { plan: { ref: "a", kind: "value" } }, outcome: "success" },
      worker: "ben",
      now: new Date("2026-12-04T11:00:00Z"),
    };

    expect(applyReport(stored, write)).toEqual({
      report: { outcome: "success", produces: { plan: { kind: "value", ref: "a" } } },
      worker: "ana",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    });
  });

  it("fills in the worker a first report left empty when the same report comes again from ben", () => {
    const stored = {
      report: { outcome: "success" },
      worker: null,
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    };
    const write = {
      visitId: "v1",
      report: { outcome: "success" },
      worker: "ben",
      now: new Date("2026-12-04T11:00:00Z"),
    };

    expect(applyReport(stored, write)).toEqual({
      report: { outcome: "success" },
      worker: "ben",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    });
  });
});
