import { afterEach, describe, expect, it } from "vitest";
import { createMemoryStores } from "@floor/store";
import { memoryConfig, startMemoryFloor, type RunningFloor } from "./embed.js";
import { occupiedPort, releaseSquatters, vacantPort } from "./port-fixtures.js";

const SERVICE_TOKEN = "embed-service-token";
const VISIT_TOKEN_SECRET = "embed-visit-token-secret";

const floors: RunningFloor[] = [];

async function startOn(port: number): Promise<RunningFloor> {
  const floor = await startMemoryFloor(createMemoryStores(), { port, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "embed-test" });
  floors.push(floor);

  return floor;
}

async function statusOfLines(floor: RunningFloor, token: string): Promise<number> {
  const response = await fetch(`${floor.uri}/assembly-lines`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });

  return response.status;
}

describe("startMemoryFloor", () => {
  afterEach(async () => {
    await Promise.all(floors.splice(0).map((floor) => floor.stop()));
    await releaseSquatters();
  });

  it("rejects with listen EADDRINUSE when the port is taken", async () => {
    const port = await occupiedPort();

    const failure = await startOn(port).then(
      () => null,
      (error: Error) => error.message,
    );

    expect(failure).toEqual(`listen EADDRINUSE: address already in use 127.0.0.1:${port}`);
  });

  it("answers 401 on GET /assembly-lines when the service token is wrong", async () => {
    const floor = await startOn(await vacantPort());

    expect(await statusOfLines(floor, "wrong-token")).toEqual(401);
  });

  it("answers 200 on GET /assembly-lines with the service token and reports a uri on the port", async () => {
    const port = await vacantPort();
    const floor = await startOn(port);

    expect({ uri: floor.uri, status: await statusOfLines(floor, SERVICE_TOKEN) }).toEqual({ uri: `http://127.0.0.1:${port}`, status: 200 });
  });
});

describe("memoryConfig", () => {
  const options = { port: 8180, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "embed-test" };

  it("passes the engine every 50 ms when pollMs is 50, and every 500 ms when it is left out", () => {
    expect({ given: memoryConfig({ ...options, pollMs: 50 }).pollMs, leftOut: memoryConfig(options).pollMs }).toEqual({ given: 50, leftOut: 500 });
  });
});
