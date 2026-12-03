import { describe, expect, it } from "vitest";
import { MAX_EVENT_ATTEMPTS, backoffMs } from "./event-retry.js";

describe("backoffMs", () => {
  it("doubles per attempt", () => {
    expect(backoffMs(1, 1000, 60000)).toBe(2000);
  });

  it("caps at the maximum", () => {
    expect(backoffMs(10, 1000, 60000)).toBe(60000);
  });
});

describe("MAX_EVENT_ATTEMPTS", () => {
  it("equals 8", () => {
    expect(MAX_EVENT_ATTEMPTS).toBe(8);
  });
});
