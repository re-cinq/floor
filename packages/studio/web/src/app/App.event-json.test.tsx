// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace as withServiceWorkspace } from "./service-run-page.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openEventJson(): Promise<string> {
  const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
  await userEvent.click(within(inspector).getByRole("tab", { name: "Event JSON" }));

  return (await within(inspector).findByRole("textbox", { name: "Event JSON" }) as HTMLTextAreaElement).value;
}

describe("App waiting visit answer tabs", () => {
  it("offers Fields and Event JSON tabs on the answer of 001-build-1", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });

      expect(within(cameOut).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Fields", "Event JSON"]);
    });
  }, 20_000);

  it("offers no Event JSON tab on the answer of 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect(within(inspector).queryByRole("tab", { name: "Event JSON" })).toBeNull();
    });
  }, 20_000);

  it("prefills the 001-build-1 event JSON with a success report", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);

      expect(JSON.parse(await openEventJson())).toEqual({
        name: "station_run.reported",
        payload: { visitId: expect.stringMatching(/^.+$/), worker: "studio", report: { outcome: "success", produced: {} } },
      });
    });
  }, 20_000);

  it("lists the worker's brief, blob and event steps with the test floor's URL for 001-build-1", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const text = await openEventJson();
      const { visitId } = JSON.parse(text).payload;
      const exportLine = await screen.findByText(/export FLOOR_API_URL=/);
      const url = exportLine.textContent.replace("export FLOOR_API_URL=", "");
      const steps = screen.getByRole("list", { name: "Worker steps" });
      const stepTexts = within(steps).getAllByRole("listitem").map((step) => step.textContent);

      expect(stepTexts).toEqual([
        expect.stringContaining(`GET ${url}/station-runs/${visitId}/brief`),
        expect.stringContaining(`POST ${url}/blobs`),
        expect.stringContaining(`POST ${url}/events with Authorization: Bearer $FLOOR_SERVICE_TOKEN`),
      ]);
    });
  }, 20_000);

  it("indents the 001-build-1 event JSON by two spaces", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const text = await openEventJson();

      expect(text).toBe(JSON.stringify(JSON.parse(text), null, 2));
    });
  }, 20_000);

  it("reports success on 001-build-1 when the prefilled event is sent as the worker", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true });
      await openEventJson();
      await userEvent.click(screen.getByRole("button", { name: "Send as the worker" }));

      expect(await screen.findByRole("row", { name: /001-build-1.*success/ })).toBeDefined();
    });
  }, 20_000);

  it("shows the floor's 400 answer naming bogus when the event's outcome is bogus", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true });
      const event = JSON.parse(await openEventJson());
      const bogusEvent = { ...event, payload: { ...event.payload, report: { outcome: "bogus", produced: {} } } };
      const editor = screen.getByRole("textbox", { name: "Event JSON" });
      fireEvent.change(editor, { target: { value: JSON.stringify(bogusEvent, null, 2) } });
      await userEvent.click(screen.getByRole("button", { name: "Send as the worker" }));
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });

      expect((await within(inspector).findByRole("alert")).textContent).toMatch(/400.*cannot report bogus/);
    });
  }, 20_000);
});
