// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace } from "./service-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally run screen of a live run of a line with a service station", () => {
  it("shows the exports of FLOOR_API_URL http://127.0.0.1:4100 and FLOOR_SERVICE_TOKEN tok-abc beside the waiting builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      const panel = await screen.findByRole("region", { name: "Test floor" });
      const lines = await Promise.all([within(panel).findByText(/export FLOOR_API_URL=/), within(panel).findByText(/export FLOOR_SERVICE_TOKEN=/)]);

      expect(lines.map((line) => line.textContent)).toEqual(["export FLOOR_API_URL=http://127.0.0.1:4100", "export FLOOR_SERVICE_TOKEN=tok-abc"]);
    });
  });

  it("shows no Test floor panel once service-line has finished with build reported success", async () => {
    await withScratchWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      await userEvent.click(await screen.findByRole("button", { name: "success" }));
      await screen.findByText("finished");

      expect(screen.queryByRole("region", { name: "Test floor" })).toBeNull();
    });
  });
});
