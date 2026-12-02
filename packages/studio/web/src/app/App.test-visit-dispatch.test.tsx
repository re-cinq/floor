// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace } from "./service-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally run screen of a live run of a line with a service station", () => {
  it("shows waiting for station:builder on the build row of an unclaimed builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      const buildRow = await screen.findByRole("row", { name: /build/ });

      expect(within(buildRow).queryByText("waiting for station:builder")?.textContent).toEqual("waiting for station:builder");
    });
  });

  it("shows claimed by worker-7 on the build row once worker-7 claims the builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      const studio = await startServiceLine(workspace);
      const buildRow = await screen.findByRole("row", { name: /build/ });
      await within(buildRow).findByText("waiting for station:builder");

      const claimed = studio.testFloor.claim(["station:builder"], 10, "worker-7");
      studio.dispatchChanged(claimed.flatMap((event) => (event.name === "station_run.dispatch" ? [event.payload.visitId] : [])));

      expect((await within(buildRow).findByText("claimed by worker-7")).textContent).toEqual("claimed by worker-7");
    });
  });
});
