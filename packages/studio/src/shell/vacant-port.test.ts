import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { vacantPort } from "./vacant-port.fixtures.js";

const listeners: Server[] = [];

async function listenOn(port: number): Promise<void> {
  const listener = createServer();

  listeners.push(listener);
  await new Promise<void>((listening) => listener.listen(port, "127.0.0.1", listening));
}

afterEach(async () => {
  await Promise.all(listeners.splice(0).map((listener) => new Promise((closed) => listener.close(closed))));
});

describe("vacantPort", () => {
  it("returns 50 distinct ports when asked 50 times", async () => {
    const ports: number[] = [];

    for (let index = 0; index < 50; index++) ports.push(await vacantPort());

    expect(new Set(ports).size).toEqual(50);
  });

  it("returns a port below 32768", async () => {
    expect(await vacantPort()).toBeLessThan(32768);
  });

  it("returns the port after next when the next one is listened on", async () => {
    const previous = await vacantPort();

    await listenOn(previous + 1);

    expect(await vacantPort()).toEqual(previous + 2);
  });
});
