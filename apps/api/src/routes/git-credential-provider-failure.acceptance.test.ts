import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import type { Server } from "@hapi/hapi";
import { createMemoryStores } from "@floor/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../config.js";
import { memoryDeps } from "../deps.js";
import { buildLoop, type FloorLoop } from "../engine/loop.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { fixDispatched } from "../git-fixtures.js";
import { HTTP_BAD_GATEWAY, HTTP_OK } from "../http-status.js";
import { LOCAL_HOST, closeServer, vacantPort } from "../port-fixtures.js";
import { buildServer } from "../server.js";
import { VISIT_TOKEN_SECRET, injectJson } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const GIT_CREDENTIAL_TOKEN = "test-git-credential-token";
const NOW = new Date("2026-01-01T00:00:00Z");
const DEADLINE = new Date("2026-01-01T01:00:00Z");
const LEASE_KEY = 0x74657374n;
const POLL_MS = 10;
const PROVIDER_WAIT_MS = 20_000;
const SHORT_WAIT_MS = 50;
const HTTP_UNAUTHORIZED = 401;
const HTTP_INTERNAL_ERROR = 500;
const A_CREDENTIAL = JSON.stringify({ username: "x-access-token", password: "ghs_write" });
const NOT_A_CREDENTIAL = [
  { answer: "a body that is not JSON", body: "<html>not a credential</html>" },
  { answer: "a username and no password", body: JSON.stringify({ username: "x-access-token" }) },
  { answer: "a password and no username", body: JSON.stringify({ password: "ghs_write" }) },
  { answer: "a blank username", body: JSON.stringify({ username: "", password: "ghs_write" }) },
  { answer: "a blank password", body: JSON.stringify({ username: "x-access-token", password: "" }) },
];

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function askCredential(gitCredentialUrl: string, bearer?: string) {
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
    headers: { authorization: `Bearer ${bearer ?? token}` },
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
  return startProviderUrl((request) => {
    request.socket.destroy();
  });
}

async function startProviderUrl(answer: RequestListener): Promise<string> {
  const provider = createServer(answer);

  await new Promise<void>((resolve) => provider.listen(0, LOCAL_HOST, resolve));
  closers.push(() => closeServer(provider));

  return `http://${LOCAL_HOST}:${(provider.address() as AddressInfo).port}/git-credentials`;
}

function answering(status: number, body: string): RequestListener {
  return (request, response) => {
    request.resume();
    response.writeHead(status, { "content-type": "application/json" }).end(body);
  };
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

  it.each(NOT_A_CREDENTIAL)("answers 502 naming the repository when the provider answers 200 with $answer", async ({ body }) => {
    const url = await startProviderUrl(answering(HTTP_OK, body));
    const response = await askCredential(url);

    expect({ status: response.statusCode, body: response.result }).toEqual(badGatewayFor("re-cinq/floor"));
  });

  it("answers 502 naming the repository when the provider answers 500 with a credential-shaped body", async () => {
    const url = await startProviderUrl(answering(HTTP_INTERNAL_ERROR, A_CREDENTIAL));
    const response = await askCredential(url);

    expect({ status: response.statusCode, body: response.result }).toEqual(badGatewayFor("re-cinq/floor"));
  });

  it("waits 20 seconds for the provider and answers 502 naming the repository when it never answers", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const waits: number[] = [];

    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      waits.push(milliseconds);

      return timeout(SHORT_WAIT_MS);
    });
    const url = await startProviderUrl((request) => {
      closers.push(async () => {
        request.socket.destroy();
      });
    });
    const response = await askCredential(url);

    expect({ waits, status: response.statusCode, body: response.result }).toEqual({
      waits: [PROVIDER_WAIT_MS],
      ...badGatewayFor("re-cinq/floor"),
    });
  });

  it("answers 401 to a made-up bearer and asks the provider nothing", async () => {
    const asked: string[] = [];
    const url = await startProviderUrl((request, response) => {
      asked.push(request.url ?? "");
      response.writeHead(HTTP_OK, { "content-type": "application/json" }).end(A_CREDENTIAL);
    });
    const response = await askCredential(url, "made-up");

    expect({ status: response.statusCode, asked }).toEqual({ status: HTTP_UNAUTHORIZED, asked: [] });
  });
});
