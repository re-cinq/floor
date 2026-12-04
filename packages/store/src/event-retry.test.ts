import { describe, expect, it } from "vitest";
import { MAX_EVENT_ATTEMPTS } from "@re-cinq/floor-assembly-lines";
import { nextAttempt } from "./event-retry.js";

const now = new Date("2026-01-01T00:00:00Z");

describe("nextAttempt", () => {
  it("gives up as dead once the last allowed attempt fails", () => {
    expect(nextAttempt(MAX_EVENT_ATTEMPTS - 1, now)).toEqual({ kind: "dead" });
  });

  it("retries a minute and four seconds later after the sixth failed attempt", () => {
    expect(nextAttempt(MAX_EVENT_ATTEMPTS - 2, now)).toEqual({
      kind: "retry",
      availableAt: new Date("2026-01-01T00:01:04Z"),
    });
  });
});
