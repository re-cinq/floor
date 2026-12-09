// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace } from "./service-run-page.fixtures";
import { answerInInspector } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally run screen of a live run of a line with a service station", () => {
  it("shows the exports of the embedded floor's FLOOR_API_URL and FLOOR_SERVICE_TOKEN tok-embedded beside the waiting builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      const panel = await screen.findByRole("region", { name: "Test floor" });
      const lines = await Promise.all([within(panel).findByText(/export FLOOR_API_URL=/), within(panel).findByText(/export FLOOR_SERVICE_TOKEN=/)]);

      expect(lines.map((line) => line.textContent)).toEqual([expect.stringMatching(/^export FLOOR_API_URL=http:\/\/127\.0\.0\.1:\d+$/), "export FLOOR_SERVICE_TOKEN=tok-embedded"]);
    });
  });

  it("shows no Test floor panel once service-line has finished with build reported success", async () => {
    await withScratchWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      await answerInInspector("success", {}, "Visit 1, build");
      await screen.findByText("finished");

      expect(screen.queryByRole("region", { name: "Test floor" })).toBeNull();
    });
  });
});
