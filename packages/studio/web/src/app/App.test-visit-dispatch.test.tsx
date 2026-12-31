// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Studio } from "../../../src/backend/start-studio";
import { claimOnFloor, closeStudio, closeStudios, floorOf, openPage } from "./app-page.fixtures";
import { startServiceLine, startServiceLineOn, withScratchWorkspace } from "./service-run-page.fixtures";
import { answerInInspector } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function buildRowAfterClaimBy(workspace: string, claimant: string, afterClaim: (claimedId: string, studio: Studio) => Promise<void> = async () => undefined): Promise<HTMLElement> {
  const { dir, studio } = await startServiceLineOn(workspace);
  const [claimed] = await claimOnFloor(studio, "station:builder", claimant);
  await afterClaim(claimed.id, studio);
  await closeStudio(studio);
  cleanup();

  await openPage([], { dir, hash: "&line=service-line" });
  const picker = await screen.findByRole("combobox", { name: "Runs" });
  await userEvent.selectOptions(picker, await within(picker).findByRole("option", { name: /service-line/ }));
  await userEvent.click(screen.getByRole("button", { name: "Open" }));

  return screen.findByRole("row", { name: /build/ });
}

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
      const buildRow = await buildRowAfterClaimBy(workspace, "worker-7");

      expect((await within(buildRow).findByText("claimed by worker-7")).textContent).toEqual("claimed by worker-7");
    });
  });

  it("shows claimed by <b>worker-7</b> as plain text on the build row once a claimant with markup claims the builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      const buildRow = await buildRowAfterClaimBy(workspace, "<b>worker-7</b>");
      const text = (await within(buildRow).findByText("claimed by <b>worker-7</b>")).textContent;

      expect({ text, bold: within(buildRow).queryByText("worker-7", { selector: "b" }) }).toEqual({
        text: "claimed by <b>worker-7</b>",
        bold: null,
      });
    });
  });

  it("shows no dispatch text on the build row once worker-7's claimed builder visit reports success", async () => {
    await withScratchWorkspace(async (workspace) => {
      const buildRow = await buildRowAfterClaimBy(workspace, "worker-7");
      await within(buildRow).findByText("claimed by worker-7");

      await answerInInspector("success", {}, "Visit 1, build");
      await within(buildRow).findByText("success");

      expect(within(buildRow).queryByText(/claimed|waiting for|gave up/)).toBeNull();
    });
  });

  it("shows failed on the build row, and no ffmpeg on PATH in its visit, once the floor dead-letters the builder visit", async () => {
    await withScratchWorkspace(async (workspace) => {
      const buildRow = await buildRowAfterClaimBy(workspace, "worker-7", (claimedId, studio) => floorOf(studio).events.deadLetter(claimedId, "no ffmpeg on PATH", "worker-7"));

      const outcome = await within(buildRow).findByText("failed");
      await userEvent.click(buildRow);
      const [reason] = await screen.findAllByText(/no ffmpeg on PATH/);

      expect({ outcome: outcome.textContent, reason: reason.textContent }).toEqual({ outcome: "failed", reason: "no ffmpeg on PATH" });
    });
  });
});
