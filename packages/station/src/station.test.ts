import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineStation } from "./index.js";
import { Floor } from "./floor.js";

const succeed = async () => ({ outcome: "success" });

describe("defineStation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("refuses to start with no floor to reach, naming the variable", () => {
    expect(() => defineStation("close-issue", succeed, { token: "t", floorUrl: undefined, start: false })).toThrow(/FLOOR_API_URL/);
  });

  it("refuses to start with no token, naming the variable", () => {
    expect(() => defineStation("close-issue", succeed, { floorUrl: "http://floor.test", start: false })).toThrow(/FLOOR_SERVICE_TOKEN/);
  });

  it("takes both from its options", () => {
    const station = defineStation("close-issue", succeed, { floorUrl: "http://floor.test", token: "t", start: false });

    expect(station.once).toBeTypeOf("function");
  });

  it("reports HELLO when shout receives hello", async () => {
    vi.spyOn(Floor.prototype, "claim").mockResolvedValue([
      { id: "event", attempts: 1, tags: ["station:shout"], name: "station_run.dispatch", payload: { visitId: "visit" } },
    ]);
    vi.spyOn(Floor.prototype, "brief").mockResolvedValue({
      visitId: "visit", runId: "run", lineId: "line", nodeId: "shout", iteration: 1,
      floorBaseUrl: "http://floor.test", token: "visit-token", deadlineMinutes: 1, settings: null,
      needs: [{ kind: "value", name: "text", value: "hello" }], produces: [], conversation: { mode: "new", save: false },
    });
    const report = vi.spyOn(Floor.prototype, "report").mockResolvedValue();
    vi.spyOn(Floor.prototype, "ack").mockResolvedValue();
    vi.stubEnv("FLOOR_API_URL", "http://floor.test");
    vi.stubEnv("FLOOR_SERVICE_TOKEN", "test-token");

    //#region shout-station
    const station = defineStation("shout", async ({ needs }) => ({
      outcome: "success",
      produced: { shouted: needs.text.toUpperCase() },
    }), { start: false });

    await station.once();
    //#endregion shout-station

    expect(report).toHaveBeenCalledWith("visit", { outcome: "success", produced: { shouted: "HELLO" } }, "station:shout");
  });
});

describe("defineStation against a floor answering a claim with {}", () => {
  it("reports the not-a-list error, acks nothing and claims again", async () => {
    const paths: string[] = [];
    const errors: unknown[] = [];
    let askedAgain: () => void = () => undefined;
    const secondClaim = new Promise<void>((resolve) => { askedAgain = resolve; });
    const floor = createServer((request, response) => {
      if (paths.push(request.url ?? "") === 2) askedAgain();
      response.setHeader("content-type", "application/json").end("{}");
    });
    await new Promise<void>((resolve) => floor.listen(0, resolve));
    const station = defineStation("close-issue", succeed, {
      floorUrl: `http://127.0.0.1:${(floor.address() as AddressInfo).port}`, token: "t", idleMs: 5, onError: (error) => errors.push(error),
    });

    await secondClaim;
    await station.stop();
    floor.close();

    expect({ paths: [...new Set(paths)], errors: errors.slice(0, 2) }).toEqual({
      paths: ["/events/claim"],
      errors: Array(2).fill(new Error("the floor answered POST /events/claim with something that is not a list of events")),
    });
  });
});
