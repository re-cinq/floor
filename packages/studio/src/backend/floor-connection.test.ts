import { describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

describe("floor.connection", () => {
  it("refuses with the test floor is not running when no test floor is serving", async () => {
    expect(await answerFrame(JSON.stringify({ id: "f1", type: "floor.connection" }), IDLE_CONTEXT)).toEqual({
      id: "f1",
      type: "refused",
      reason: "the test floor is not running",
    });
  });

  it("refuses the whole frame for the unknown key extra", async () => {
    expect(await answerFrame(JSON.stringify({ id: "f2", type: "floor.connection", extra: 1 }), IDLE_CONTEXT)).toEqual({ id: "f2", type: "refused", reason: "✖ Unrecognized key: \"extra\"" });
  });

  it("answers the url and token of the test floor serving", async () => {
    const floorConnection = { url: "http://127.0.0.1:4100", token: "aa11" };

    expect(await answerFrame(JSON.stringify({ id: "f3", type: "floor.connection" }), { ...IDLE_CONTEXT, floorConnection })).toMatchObject({ id: "f3", type: "result", result: floorConnection });
  });

  it("answers the path of the collection's .floor-studio/floor.env as envPath", async () => {
    const floorConnection = { url: "http://127.0.0.1:4100", token: "aa11" };

    expect(await answerFrame(JSON.stringify({ id: "f4", type: "floor.connection" }), { ...IDLE_CONTEXT, collectionDir: "/work/lines", floorConnection })).toEqual({
      id: "f4",
      type: "result",
      result: { ...floorConnection, envPath: "/work/lines/.floor-studio/floor.env" },
    });
  });
});
