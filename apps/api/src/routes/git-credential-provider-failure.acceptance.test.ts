import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Server } from "@hapi/hapi";
import { createMemoryStores } from "@floor/store";
import { afterEach, describe, expect, it } from "vitest";
import type { Config } from "../config.js";
import { memoryDeps } from "../deps.js";
import { buildLoop, type FloorLoop } from "../engine/loop.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { fixDispatched } from "../git-fixtures.js";
import { HTTP_BAD_GATEWAY } from "../http-status.js";
import { LOCAL_HOST, closeServer, vacantPort } from "../port-fixtures.js";
import { buildServer } from "../server.js";
import { VISIT_TOKEN_SECRET, injectJson } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const GIT_CREDENTIAL_TOKEN = "test-git-credential-token";
const NOW = new Date("2026-01-01T00:00:00Z");
const DEADLINE = new Date("2026-01-01T01:00:00Z");
const LEASE_KEY = 0x74657374n;
const POLL_MS = 10;

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function askCredential(gitCredentialUrl: string) {
  const stores = createMemoryStores({ now: () => NOW });
  const deps = memoryDeps(stores, providerConfig(gitCredentialUrl));
  const loop: FloorLoop = buildLoop(deps, "floor-test");
  const server: Server = await buildServer(deps, () => loop.holdsLease());

  closers.push(async () => {
    await loop.stop();
    await server.stop();
  });

  const visitId = await fixDispatched({ deps, loop }, "github.com/re-cinq/floor");
  const token = mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET);

  return injectJson<Record<string, unknown>>(server, {
    method: "POST",
    url: `/station-runs/${visitId}/git-credential`,
    headers: { authorization: `Bearer ${token}` },
    payload: { repo: "re-cinq/floor" },
  });
}

function providerConfig(gitCredentialUrl: string): Config {
  return {
    port: 0,
    databaseUrl: "memory",
    serviceToken: "test-service-token",
    visitTokenSecret: VISIT_TOKEN_SECRET,
    baseUrl: "http://localhost:0",
    leaseKey: LEASE_KEY,
    pollMs: POLL_MS,
    sweepMs: 0,
    reapMs: 0,
    gitCredentialUrl,
    gitCredentialToken: GIT_CREDENTIAL_TOKEN,
    gatewayKeys: loadGatewayKeys({}),
  };
}

async function startDroppingProviderUrl(): Promise<string> {
  const provider = createServer((request) => {
    request.socket.destroy();
  });

  await new Promise<void>((resolve) => provider.listen(0, LOCAL_HOST, resolve));
  closers.push(() => closeServer(provider));

  return `http://${LOCAL_HOST}:${(provider.address() as AddressInfo).port}/git-credentials`;
}

function badGatewayFor(repo: string) {
  return {
    status: HTTP_BAD_GATEWAY,
    body: {
      type: "about:blank",
      title: "Bad Gateway",
      status: HTTP_BAD_GATEWAY,
      detail: expect.stringContaining(repo),
    },
  };
}

describe("POST /station-runs/:id/git-credential when the provider fails", () => {
  it("answers 502 naming the repository when the git credential provider is unreachable", async () => {
    const port = await vacantPort();
    const response = await askCredential(`http://${LOCAL_HOST}:${port}/git-credentials`);

    expect({ status: response.statusCode, body: response.result }).toEqual(badGatewayFor("re-cinq/floor"));
  });

  it("answers 502 naming the repository when the git credential provider drops the connection", async () => {
    const response = await askCredential(await startDroppingProviderUrl());

    expect({ status: response.statusCode, body: response.result }).toEqual(badGatewayFor("re-cinq/floor"));
  });
});
