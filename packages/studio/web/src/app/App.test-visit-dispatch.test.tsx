// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

  const claimBuilderVisit = async (workspace: string, claimant: string | undefined) => {
    const studio = await startServiceLine(workspace);
    const buildRow = await screen.findByRole("row", { name: /build/ });
    await within(buildRow).findByText("waiting for station:builder");

    const claimed = studio.testFloor.claim(["station:builder"], 10, claimant);
    studio.dispatchChanged(claimed.flatMap((event) => (event.name === "station_run.dispatch" ? [event.payload.visitId] : [])));

    return { buildRow, studio, claimed };
  };

  it("shows claimed by worker-7 on the build row once worker-7 claims the builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      const { buildRow } = await claimBuilderVisit(workspace, "worker-7");

      expect((await within(buildRow).findByText("claimed by worker-7")).textContent).toEqual("claimed by worker-7");
    });
  });

  it("shows claimed by <b>worker-7</b> as plain text on the build row once a claimant with markup claims the builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      const { buildRow } = await claimBuilderVisit(workspace, "<b>worker-7</b>");
      const text = (await within(buildRow).findByText("claimed by <b>worker-7</b>")).textContent;

      expect({ text, bold: within(buildRow).queryByText("worker-7", { selector: "b" }) }).toEqual({
        text: "claimed by <b>worker-7</b>",
        bold: null,
      });
    });
  });

  it("shows no dispatch text on the build row once worker-7's claimed builder visit reports success", async () => {
    await withScratchWorkspace(async (workspace) => {
      const { buildRow } = await claimBuilderVisit(workspace, "worker-7");
      await within(buildRow).findByText("claimed by worker-7");

      await userEvent.click(await screen.findByRole("button", { name: "success" }));
      await within(buildRow).findByText("success");

      expect(within(buildRow).queryByText(/claimed|waiting for|gave up/)).toBeNull();
    });
  });

  it.each<{ label: string; claimant: string | undefined }>([
    { label: "empty", claimant: "" },
    { label: "absent", claimant: undefined },
  ])("shows claimed on the build row once a claim with claimant $label takes the builder visit", async ({ claimant }) => {
    await withScratchWorkspace(async (workspace) => {
      const { buildRow } = await claimBuilderVisit(workspace, claimant);

      expect((await within(buildRow).findByText("claimed")).textContent).toEqual("claimed");
    });
  });

  it("shows station:builder gave up: no ffmpeg on PATH on the build row once worker-7 fails the builder visit for good", async () => {
    await withScratchWorkspace(async (workspace) => {
      const { buildRow, studio, claimed } = await claimBuilderVisit(workspace, "worker-7");

      const failedVisitId = studio.testFloor.fail(claimed[0].id, { permanent: true, error: "no ffmpeg on PATH" });
      studio.dispatchChanged(failedVisitId === undefined ? [] : [failedVisitId]);

      expect((await within(buildRow).findByText("station:builder gave up: no ffmpeg on PATH")).textContent).toEqual(
        "station:builder gave up: no ffmpeg on PATH",
      );
    });
  });
});
