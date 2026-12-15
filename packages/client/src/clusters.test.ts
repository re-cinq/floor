import type { ClusterView } from "@re-cinq/floor-contracts";
import { describe, expect, it } from "vitest";
import { createFloorClient, type FloorClient } from "./client.js";
import { serviceToken } from "./tokens.js";

interface Asked {
  url: string;
  method: string;
  body: string | null;
}

interface Answer {
  status: number;
  body?: unknown;
}

function floorAnswering(answer: Answer): {
  asked: Asked[];
  client: FloorClient;
} {
  const asked: Asked[] = [];

  const fetchFn = (async (url: string | URL, init: RequestInit = {}) => {
    asked.push({
      url: String(url),
      method: init.method ?? "GET",
      body: (init.body as string | undefined) ?? null,
    });

    return new Response(
      answer.body === undefined ? null : JSON.stringify(answer.body),
      {
        status: answer.status,
        headers: {
          "content-type":
            answer.status >= 400
              ? "application/problem+json"
              : "application/json",
        },
      },
    );
  }) as unknown as typeof fetch;

  return {
    asked,
    client: createFloorClient({
      url: "http://floor.test",
      token: serviceToken("service-token"),
      fetchFn,
    }),
  };
}

function refusal(status: number): Answer {
  return { status, body: { type: "about:blank", title: "refused", status } };
}

const EAST_VIEW: ClusterView = {
  id: "east",
  tags: ["gpu"],
  registeredAt: "2026-12-01T10:00:00.000Z",
  lastSeenAt: null,
  live: false,
  paused: false,
  build: null,
  subsystem: null,
  models: null,
  ownToken: true,
};

describe("the clusters api", () => {
  it("creates east with its tags over POST /clusters and answers the token", async () => {
    const { asked, client } = floorAnswering({
      status: 201,
      body: { token: "east-token" },
    });

    const created = await client.clusters.create("east", ["gpu"]);

    expect({ created, asked }).toEqual({
      created: { token: "east-token" },
      asked: [
        {
          method: "POST",
          url: "http://floor.test/clusters",
          body: JSON.stringify({ id: "east", tags: ["gpu"] }),
        },
      ],
    });
  });

  it("lists the clusters GET /clusters answers", async () => {
    const { client } = floorAnswering({ status: 200, body: [EAST_VIEW] });

    expect(await client.clusters.list()).toEqual([EAST_VIEW]);
  });

  it("pauses east over PUT /clusters/east/paused with paused true", async () => {
    const { asked, client } = floorAnswering({ status: 204 });

    await client.clusters.pause("east");

    expect(asked).toEqual([
      {
        method: "PUT",
        url: "http://floor.test/clusters/east/paused",
        body: JSON.stringify({ paused: true }),
      },
    ]);
  });

  it("resumes east over PUT /clusters/east/paused with paused false", async () => {
    const { asked, client } = floorAnswering({ status: 204 });

    await client.clusters.resume("east");

    expect(asked).toEqual([
      {
        method: "PUT",
        url: "http://floor.test/clusters/east/paused",
        body: JSON.stringify({ paused: false }),
      },
    ]);
  });

  it("removes east over DELETE /clusters/east", async () => {
    const { asked, client } = floorAnswering({ status: 204 });

    await client.clusters.remove("east");

    expect(asked).toEqual([
      { method: "DELETE", url: "http://floor.test/clusters/east", body: null },
    ]);
  });

  it("issues east a token over POST /clusters/east/token with an empty body and answers next-token", async () => {
    const { asked, client } = floorAnswering({
      status: 200,
      body: { token: "next-token" },
    });

    const issued = await client.clusters.issueToken("east");

    expect({ issued, asked }).toEqual({
      issued: { token: "next-token" },
      asked: [
        {
          method: "POST",
          url: "http://floor.test/clusters/east/token",
          body: "{}",
        },
      ],
    });
  });

  it("issues east a token with revokePrevious true when asked", async () => {
    const { asked, client } = floorAnswering({
      status: 200,
      body: { token: "next-token" },
    });

    await client.clusters.issueToken("east", { revokePrevious: true });

    expect(asked).toEqual([
      {
        method: "POST",
        url: "http://floor.test/clusters/east/token",
        body: JSON.stringify({ revokePrevious: true }),
      },
    ]);
  });

  it.each([
    {
      method: "create",
      status: 409,
      call: (clusters: FloorClient["clusters"]) => clusters.create("east", []),
    },
    {
      method: "pause",
      status: 404,
      call: (clusters: FloorClient["clusters"]) => clusters.pause("east"),
    },
    {
      method: "resume",
      status: 404,
      call: (clusters: FloorClient["clusters"]) => clusters.resume("east"),
    },
    {
      method: "remove",
      status: 404,
      call: (clusters: FloorClient["clusters"]) => clusters.remove("east"),
    },
    {
      method: "issueToken",
      status: 404,
      call: (clusters: FloorClient["clusters"]) => clusters.issueToken("east"),
    },
  ])(
    "rejects $method answered $status with a FloorProblem of status $status",
    async ({ status, call }) => {
      const { client } = floorAnswering(refusal(status));

      await expect(call(client.clusters)).rejects.toMatchObject({
        name: "FloorProblem",
        status,
      });
    },
  );
});
