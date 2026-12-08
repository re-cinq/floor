// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TestStartScreen from "./TestStartScreen";
import type { TestStartControls } from "./use-test-start";
import type { LineView } from "@protocol";

const LINE: LineView = { id: "fetch-line", file: "fetch-line.yaml", entry: "fetch", exit: "fetch", args: {}, nodes: [], edges: [], problems: [] };

const NOW = new Date("2026-12-08T10:00:00.000Z");
const CLAIMED_TWO_SECONDS_AGO = "2026-12-08T09:59:58.000Z";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

function controlsWithClaim(): TestStartControls {
  return {
    preview: async () => ({
      asked: [],
      missing: [],
      blockers: [],
      startItems: {},
      definitions: [],
      whoAnswers: [{ nodeId: "fetch", stationId: "fetcher", answeredBy: { kind: "worker", tag: "station:fetcher" } }],
    }),
    start: async () => ({ run: "run-1", folder: "/tmp/run-1" }),
    listFolder: async () => ({ path: "/", parent: null, folders: [], files: [] }),
    last: async () => null,
    floorConnection: async () => ({ url: "http://floor.test", token: "token" }),
    workers: async () => [{ tag: "station:fetcher", claimedBy: "worker-1", lastClaimAt: CLAIMED_TWO_SECONDS_AGO }],
    reopened: () => () => undefined,
  };
}

describe("TestStartScreen worker claims", () => {
  it("shows your worker station:fetcher: connected once floor.workers lists a claim 2 s old", async () => {
    render(<TestStartScreen line={LINE} controls={controlsWithClaim()} onStarted={() => undefined} />);

    expect(await screen.findByText(/^your worker station:fetcher: connected, last claim 2s ago$/)).toBeTruthy();
  });
});
