// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { REVIEW_LOOP_COLLECTION, SERVICE_LINE_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { startSocketRelay, untilRelayed } from "./socket-relay.fixtures";

afterEach(closeStudios);

const serviceStation = (description: string) => `    description: ${description}
    kind: service
    outcomes:
      - success
      - failed
    needs: []
    produces: []
`;

const SHARED_STATION_LINE = `line:
  id: shared-line
  entry: build
  exit: done
  fail: stopped
  nodes:
    - id: build
      station: builder
    - id: rebuild
      station: builder
    - id: approve
      station: approver
    - id: notify
      station: notifier
    - id: done
    - id: stopped
  edges:
    - from: build
      to: rebuild
      on: success
    - from: build
      to: stopped
      on: failed
    - from: rebuild
      to: approve
      on: success
    - from: rebuild
      to: stopped
      on: failed
    - from: approve
      to: notify
      on: approved
    - from: approve
      to: stopped
      on: rejected
    - from: notify
      to: done
      on: success
    - from: notify
      to: stopped
      on: failed
stations:
  builder:
${serviceStation("A worker of yours builds the digest.")}  approver:
    description: A person approves the build.
    kind: human
    outcomes:
      - approved
      - rejected
    needs: []
    produces: []
  notifier:
${serviceStation("A worker of yours announces the build.")}`;

const SHARED_STATION_COLLECTION: readonly CollectionFile[] = [{ path: "shared-line/assembly-line.yaml", text: SHARED_STATION_LINE }];

describe("App test locally start screen of a line with a service station", () => {
  it("shows the exports of FLOOR_API_URL http://127.0.0.1:4100 and FLOOR_SERVICE_TOKEN tok-abc once the floor answers", async () => {
    await openPage([...SERVICE_LINE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });

    const lines = await Promise.all([screen.findByText(/export FLOOR_API_URL=/), screen.findByText(/export FLOOR_SERVICE_TOKEN=/)]);

    expect(lines.map((line) => line.textContent)).toEqual(["export FLOOR_API_URL=http://127.0.0.1:4100", "export FLOOR_SERVICE_TOKEN=tok-abc"]);
  });
});

describe("App test locally start screen of a line with two nodes on builder, an approver and a notifier", () => {
  it("lists station:builder and station:notifier once each as the tags to claim", async () => {
    await openPage([...SHARED_STATION_COLLECTION], { hash: "&line=shared-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
    const panel = await screen.findByRole("region", { name: "Test floor" });
    await within(panel).findByText(/export FLOOR_API_URL=/);

    expect(within(panel).queryAllByRole("listitem").map((tag) => tag.textContent)).toEqual(["station:builder", "station:notifier"]);
  });
});

describe("App test locally start screen of a line with a service station and no floor served", () => {
  it("shows the reason the test floor is not running in the Test floor panel", async () => {
    await openPage([...SERVICE_LINE_COLLECTION], { hash: "&line=service-line&test=new" });
    const panel = await screen.findByRole("region", { name: "Test floor" });

    expect((await within(panel).findByRole("alert")).textContent).toBe("the test floor is not running");
  });
});

describe("App test locally start screen of a line with a service station, floor served after the refusal and the socket reconnected", () => {
  it("shows the exports of FLOOR_API_URL http://127.0.0.1:4100 and FLOOR_SERVICE_TOKEN tok-abc and no alert", async () => {
    const relay = await startSocketRelay();

    try {
      const { studio } = await openPage([...SERVICE_LINE_COLLECTION], { hash: "&line=service-line&test=new", socketOf: relay.through });
      const panel = await screen.findByRole("region", { name: "Test floor" });
      await within(panel).findByText("the test floor is not running");

      await studio.serveFloor({ url: "http://127.0.0.1:4100", token: "tok-abc", onWarning: () => undefined });
      relay.cut();
      relay.mend();
      await untilRelayed(relay, 2);

      const lines = await Promise.all([within(panel).findByText(/export FLOOR_API_URL=/), within(panel).findByText(/export FLOOR_SERVICE_TOKEN=/)]);

      expect({ exports: lines.map((line) => line.textContent), alerts: within(panel).queryAllByRole("alert").length }).toEqual({
        exports: ["export FLOOR_API_URL=http://127.0.0.1:4100", "export FLOOR_SERVICE_TOKEN=tok-abc"],
        alerts: 0,
      });
    } finally {
      await relay.close();
    }
  }, 20_000);
});

describe("App test locally start screen of a line without a service station", () => {
  it("shows no Test floor panel for review-loop although the floor is served", async () => {
    await openPage([...REVIEW_LOOP_COLLECTION], { hash: "&line=review-loop&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
    await screen.findByRole("table", { name: "Bag at start" });

    expect(screen.queryByRole("heading", { name: "Test floor" })).toBeNull();
  });
});
