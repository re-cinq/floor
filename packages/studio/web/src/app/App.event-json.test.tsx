// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DIGEST_SERVICE_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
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

  it("shows the floor's 404 answer naming the visit when the event's visit id is a UUID the floor does not know", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true });
      const event = JSON.parse(await openEventJson());
      const unknownVisitEvent = { ...event, payload: { ...event.payload, visitId: "00000000-0000-4000-8000-000000000000" } };
      const editor = screen.getByRole("textbox", { name: "Event JSON" });
      fireEvent.change(editor, { target: { value: JSON.stringify(unknownVisitEvent, null, 2) } });
      await userEvent.click(screen.getByRole("button", { name: "Send as the worker" }));
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });

      expect((await within(inspector).findByRole("alert")).textContent).toMatch(/404.*no visit "00000000-0000-4000-8000-000000000000"/);
    });
  }, 20_000);

  it("puts abc123 in the 001-build-1 event JSON produced digest when typed into digest on the Fields tab", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "abc123");
      const { payload } = JSON.parse(await openEventJson());
      const { produced } = payload.report;

      expect(produced).toEqual({ digest: "abc123" });
    });
  }, 20_000);

  it("shows def456 in the 001-build-1 digest field when the event JSON produced digest is edited to def456", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedEvent = { ...event, payload: { ...event.payload, report: { outcome: "success", produced: { digest: "def456" } } } };
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: JSON.stringify(editedEvent, null, 2) } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));

      expect((within(inspector).getByRole("textbox", { name: "digest" }) as HTMLInputElement).value).toBe("def456");
    });
  }, 20_000);

  it("checks the failed radio on the 001-build-1 Fields tab when the event JSON outcome is edited to failed", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedEvent = { ...event, payload: { ...event.payload, report: { outcome: "failed", produced: {} } } };
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: JSON.stringify(editedEvent, null, 2) } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));

      expect((within(inspector).getByRole("radio", { name: "failed" }) as HTMLInputElement).checked).toBe(true);
    });
  }, 20_000);

  it("puts failed in the 001-build-1 event JSON outcome when the failed radio is chosen on the Fields tab", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      await userEvent.click(within(inspector).getByRole("radio", { name: "failed" }));
      const { payload } = JSON.parse(await openEventJson());
      const { outcome } = payload.report;

      expect(outcome).toBe("failed");
    });
  }, 20_000);

  it("keeps keep1 and the failed radio on the 001-build-1 Fields tab when the event JSON is edited to one the live check refuses", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "keep1");
      await userEvent.click(within(inspector).getByRole("radio", { name: "failed" }));
      const event = JSON.parse(await openEventJson());
      const refusedEvent = { ...event, payload: { ...event.payload, report: { outcome: "shipped", produced: { digest: "lost2" } } } };
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: JSON.stringify(refusedEvent, null, 2) } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));
      const failed = (within(inspector).getByRole("radio", { name: "failed" }) as HTMLInputElement).checked;
      await userEvent.click(within(inspector).getByRole("radio", { name: "success" }));
      const digest = (within(inspector).getByRole("textbox", { name: "digest" }) as HTMLInputElement).value;

      expect({ digest, failed }).toEqual({ digest: "keep1", failed: true });
    });
  }, 20_000);

  it("empties the 001-build-1 digest field when the event JSON is edited to produced {} after abc was typed", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "abc");
      const event = JSON.parse(await openEventJson());
      const emptiedEvent = { ...event, payload: { ...event.payload, report: { outcome: "success", produced: {} } } };
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: JSON.stringify(emptiedEvent, null, 2) } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));

      expect((within(inspector).getByRole("textbox", { name: "digest" }) as HTMLInputElement).value).toBe("");
    });
  }, 20_000);

  it("keeps my-worker in the 001-build-1 event JSON when the tab is left for Fields and reopened", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedText = JSON.stringify({ ...event, payload: { ...event.payload, worker: "my-worker" } }, null, 2);
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: editedText } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));
      await userEvent.click(within(inspector).getByRole("tab", { name: "Event JSON" }));

      expect((within(inspector).getByRole("textbox", { name: "Event JSON" }) as HTMLTextAreaElement).value).toBe(editedText);
    });
  }, 20_000);

  it("shows the studio example with digest ghi789 in the 001-build-1 event JSON when my-worker was edited and digest is then typed on the Fields tab", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedText = JSON.stringify({ ...event, payload: { ...event.payload, worker: "my-worker" } }, null, 2);
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: editedText } });
      await userEvent.click(within(inspector).getByRole("tab", { name: "Fields" }));
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "ghi789");
      await userEvent.click(within(inspector).getByRole("tab", { name: "Event JSON" }));
      const { payload } = JSON.parse((within(inspector).getByRole("textbox", { name: "Event JSON" }) as HTMLTextAreaElement).value);
      const { worker, report } = payload;

      expect({ worker, produced: report.produced }).toEqual({ worker: "studio", produced: { digest: "ghi789" } });
    });
  }, 20_000);
});
