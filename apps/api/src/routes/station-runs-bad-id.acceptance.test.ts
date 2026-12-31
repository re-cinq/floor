import type { Server } from "@hapi/hapi";
import { describe, expect, it } from "vitest";
import { authHeaders } from "../test-server.js";
import { openMemoryFloor, openPostgresFloor, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_NOT_FOUND = 404;
const BAD_ID = "nope";
const MISSING_UUID = "00000000-0000-0000-0000-000000000000";
const MISSING_SERIAL = "999";
const RECORD_PAYLOAD = { records: [{ kind: "log", body: { line: "hello" }, occurredAt: "2026-01-01T00:00:00.000Z" }] };
const SINK_PAYLOAD = { source: { agent: "a" }, event: { type: "assistant" } };

const STORES: { store: string; open: () => Promise<FloorHarness> }[] = [
  { store: "memory", open: openMemoryFloor },
  { store: "postgres", open: openPostgresFloor },
];

interface ProblemResult {
  statusCode: number;
  isProblemJson: boolean;
  body: Record<string, unknown>;
}

async function askProblem(server: Server, method: "GET" | "POST", url: string, payload?: string | object | Buffer): Promise<ProblemResult> {
  return injectProblem(server, { method, url, headers: authHeaders(), ...(payload === undefined ? {} : { payload }) });
}

async function injectProblem(server: Server, options: { method: "GET" | "POST"; url: string; headers: Record<string, string>; payload?: string | object | Buffer }): Promise<ProblemResult> {
  const response = await server.inject(options);
  const contentType = String(response.headers["content-type"] ?? "");

  return { statusCode: response.statusCode, isProblemJson: contentType.includes("application/problem+json"), body: JSON.parse(response.rawPayload.toString()) as Record<string, unknown> };
}

function expectedNotFound(detail: string): ProblemResult {
  return {
    statusCode: HTTP_NOT_FOUND,
    isProblemJson: true,
    body: { type: "about:blank", title: "Not Found", status: HTTP_NOT_FOUND, detail },
  };
}

describe.each(STORES)("bad path ids on $store", ({ open }) => {
  it("answers 404 nothing is at <path> for station-runs routes with a non-uuid id while keeping 404 for a missing uuid", async () => {
    const harness = await open();

    try {
      const results = {
        getBad: await askProblem(harness.server, "GET", `/station-runs/${BAD_ID}`),
        postRecordsBad: await askProblem(harness.server, "POST", `/station-runs/${BAD_ID}/records`, RECORD_PAYLOAD),
        getRecordsBad: await askProblem(harness.server, "GET", `/station-runs/${BAD_ID}/records?kind=log`),
        gitCredentialBad: await askProblem(harness.server, "POST", `/station-runs/${BAD_ID}/git-credential`, { repo: "re-cinq/floor" }),
        getMissingUuid: await askProblem(harness.server, "GET", `/station-runs/${MISSING_UUID}`),
      };

      expect(results).toEqual({
        getBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}`),
        postRecordsBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}/records`),
        getRecordsBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}/records`),
        gitCredentialBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}/git-credential`),
        getMissingUuid: expectedNotFound(`no station run "${MISSING_UUID}"`),
      });
    } finally {
      await harness.close();
    }
  });

  it("answers 404 nothing is at <path> for sink routes with a non-uuid id while keeping 404 for a missing uuid brief", async () => {
    const harness = await open();

    try {
      const results = {
        briefBad: await askProblem(harness.server, "GET", `/station-runs/${BAD_ID}/brief`),
        sinkBad: await askProblem(harness.server, "POST", `/station-runs/${BAD_ID}/sink`, SINK_PAYLOAD),
        briefMissingUuid: await askProblem(harness.server, "GET", `/station-runs/${MISSING_UUID}/brief`),
      };

      expect(results).toEqual({
        briefBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}/brief`),
        sinkBad: expectedNotFound(`nothing is at /station-runs/${BAD_ID}/sink`),
        briefMissingUuid: expectedNotFound(`no station run "${MISSING_UUID}" to dispatch`),
      });
    } finally {
      await harness.close();
    }
  });

  it("answers 404 nothing is at <path> for conversations routes with a non-uuid id while keeping 404 for a missing uuid", async () => {
    const harness = await open();

    try {
      const results = {
        restoreBad: await askProblem(harness.server, "GET", `/conversations/${BAD_ID}`),
        saveBad: await askProblem(harness.server, "POST", `/conversations/${BAD_ID}`, Buffer.from("archive")),
        restoreMissingUuid: await askProblem(harness.server, "GET", `/conversations/${MISSING_UUID}`),
        saveMissingUuid: await askProblem(harness.server, "POST", `/conversations/${MISSING_UUID}`, Buffer.from("archive")),
      };

      expect(results).toEqual({
        restoreBad: expectedNotFound(`nothing is at /conversations/${BAD_ID}`),
        saveBad: expectedNotFound(`nothing is at /conversations/${BAD_ID}`),
        restoreMissingUuid: expectedNotFound(`station run "${MISSING_UUID}" saved no conversation`),
        saveMissingUuid: expectedNotFound(`no open station run "${MISSING_UUID}" to save a conversation for`),
      });
    } finally {
      await harness.close();
    }
  });

  it("answers 404 nothing is at <path> for assembly-runs, events, and repository-secret-changes routes with a bad path id while keeping 404 for missing ids", async () => {
    const harness = await open();

    try {
      const results = {
        getRunBad: await askProblem(harness.server, "GET", `/assembly-runs/${BAD_ID}`),
        cancelRunBad: await askProblem(harness.server, "POST", `/assembly-runs/${BAD_ID}/cancel`, { reason: "stop" }),
        getRunMissing: await askProblem(harness.server, "GET", `/assembly-runs/${MISSING_UUID}`),
        getEventBad: await askProblem(harness.server, "GET", `/events/${BAD_ID}`),
        ackEventBad: await askProblem(harness.server, "POST", `/events/${BAD_ID}/ack`),
        failEventBad: await askProblem(harness.server, "POST", `/events/${BAD_ID}/fail`, { error: "boom", permanent: false }),
        renewEventBad: await askProblem(harness.server, "POST", `/events/${BAD_ID}/renew`),
        renewEventWithWorkerBad: await injectProblem(harness.server, { method: "POST", url: `/events/${BAD_ID}/renew`, headers: { ...authHeaders(), "x-worker-id": "worker-a" } }),
        renewEventEmptyWorkerBad: await injectProblem(harness.server, { method: "POST", url: `/events/${BAD_ID}/renew`, headers: { ...authHeaders(), "x-worker-id": "" } }),
        getEventMissing: await askProblem(harness.server, "GET", `/events/${MISSING_SERIAL}`),
        settleSecretBad: await askProblem(harness.server, "POST", `/clusters/east/repository-secret-changes/${BAD_ID}/settled`),
        settleSecretMissing: await askProblem(harness.server, "POST", `/clusters/east/repository-secret-changes/${MISSING_SERIAL}/settled`),
      };

      expect(results).toEqual({
        getRunBad: expectedNotFound(`nothing is at /assembly-runs/${BAD_ID}`),
        cancelRunBad: expectedNotFound(`nothing is at /assembly-runs/${BAD_ID}/cancel`),
        getRunMissing: expectedNotFound(`no run "${MISSING_UUID}"`),
        getEventBad: expectedNotFound(`nothing is at /events/${BAD_ID}`),
        ackEventBad: expectedNotFound(`nothing is at /events/${BAD_ID}/ack`),
        failEventBad: expectedNotFound(`nothing is at /events/${BAD_ID}/fail`),
        renewEventBad: expectedNotFound(`nothing is at /events/${BAD_ID}/renew`),
        renewEventWithWorkerBad: expectedNotFound(`nothing is at /events/${BAD_ID}/renew`),
        renewEventEmptyWorkerBad: expectedNotFound(`nothing is at /events/${BAD_ID}/renew`),
        getEventMissing: expectedNotFound(`no event "${MISSING_SERIAL}"`),
        settleSecretBad: expectedNotFound(`nothing is at /clusters/east/repository-secret-changes/${BAD_ID}/settled`),
        settleSecretMissing: expectedNotFound(`cluster "east" has no unsettled change "${MISSING_SERIAL}"`),
      });
    } finally {
      await harness.close();
    }
  });

  it("answers 404 nothing is at <path> for serial-id routes above MAX_BIGINT while keeping 404 at MAX_BIGINT", async () => {
    const harness = await open();
    const maxBigint = "9223372036854775807";
    const overflow = "9223372036854775808";

    try {
      const results = {
        getEventMax: await askProblem(harness.server, "GET", `/events/${maxBigint}`),
        settleSecretMax: await askProblem(harness.server, "POST", `/clusters/east/repository-secret-changes/${maxBigint}/settled`),
        getEventOverflow: await askProblem(harness.server, "GET", `/events/${overflow}`),
        ackEventOverflow: await askProblem(harness.server, "POST", `/events/${overflow}/ack`),
        failEventOverflow: await askProblem(harness.server, "POST", `/events/${overflow}/fail`, { error: "boom", permanent: false }),
        renewEventOverflow: await askProblem(harness.server, "POST", `/events/${overflow}/renew`),
        settleSecretOverflow: await askProblem(harness.server, "POST", `/clusters/east/repository-secret-changes/${overflow}/settled`),
      };

      expect(results).toEqual({
        getEventMax: expectedNotFound(`no event "${maxBigint}"`),
        settleSecretMax: expectedNotFound(`cluster "east" has no unsettled change "${maxBigint}"`),
        getEventOverflow: expectedNotFound(`nothing is at /events/${overflow}`),
        ackEventOverflow: expectedNotFound(`nothing is at /events/${overflow}/ack`),
        failEventOverflow: expectedNotFound(`nothing is at /events/${overflow}/fail`),
        renewEventOverflow: expectedNotFound(`nothing is at /events/${overflow}/renew`),
        settleSecretOverflow: expectedNotFound(`nothing is at /clusters/east/repository-secret-changes/${overflow}/settled`),
      });
    } finally {
      await harness.close();
    }
  });
});
