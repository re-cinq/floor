// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DIGEST_SERVICE_COLLECTION, EVIDENCE_SERVICE_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace as withServiceWorkspace } from "./service-run-page.fixtures";
import { answerInInspector, findWaitingReview, inspectorTab, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openEventJson(): Promise<string> {
  const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
  const region = await within(inspector).findByRole("region", { name: "As the worker sends it" });

  return (await within(region).findByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" })).value;
}

describe("App waiting visit answer with its Event JSON", () => {
  it("holds the Event JSON textbox in an As the worker sends it region and no tablist on the answer of 001-build-1", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const cameOut = await inspectorTab(inspector, "What came out");
      const region = within(cameOut).queryByRole("region", { name: "As the worker sends it" });

      expect({
        tablists: within(cameOut).queryAllByRole("tablist").length,
        editor: region ? within(region).queryAllByRole("textbox", { name: "Event JSON" }).length : 0,
      }).toEqual({ tablists: 0, editor: 1 });
    });
  }, 20_000);

  it("offers no As the worker sends it region on the answer of 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect(within(inspector).queryByRole("region", { name: "As the worker sends it" })).toBeNull();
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

  it("puts abc123 in the 001-build-1 event JSON produced digest when typed into digest on the form", async () => {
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

      expect((within(inspector).getByRole("textbox", { name: "digest" }) as HTMLInputElement).value).toBe("def456");
    });
  }, 20_000);

  it("checks the failed radio on the 001-build-1 form when the event JSON outcome is edited to failed", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedEvent = { ...event, payload: { ...event.payload, report: { outcome: "failed", produced: {} } } };
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: JSON.stringify(editedEvent, null, 2) } });

      expect((within(inspector).getByRole("radio", { name: "failed" }) as HTMLInputElement).checked).toBe(true);
    });
  }, 20_000);

  it("puts failed in the 001-build-1 event JSON outcome when the failed radio is chosen on the form", async () => {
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

  it("keeps keep1 and the failed radio on the 001-build-1 form when the event JSON is edited to one the live check refuses", async () => {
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

      expect((within(inspector).getByRole("textbox", { name: "digest" }) as HTMLInputElement).value).toBe("");
    });
  }, 20_000);

  it("shows the studio example with digest ghi789 in the 001-build-1 event JSON when my-worker was edited and digest is then typed on the form", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...DIGEST_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const event = JSON.parse(await openEventJson());
      const editedText = JSON.stringify({ ...event, payload: { ...event.payload, worker: "my-worker" } }, null, 2);
      const inspector = screen.getByRole("complementary", { name: "Visit 1, build" });
      fireEvent.change(within(inspector).getByRole("textbox", { name: "Event JSON" }), { target: { value: editedText } });
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "ghi789");
      const { payload } = JSON.parse(within(inspector).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value);
      const { worker, report } = payload;

      expect({ worker, produced: report.produced }).toEqual({ worker: "studio", produced: { digest: "ghi789" } });
    });
  }, 20_000);

  it("puts sha256 of the pasted bytes in the 001-build-1 event JSON produced evidence when {\"passed\": 3} is pasted", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...EVIDENCE_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const pasted = '{"passed": 3}';
      await userEvent.click(within(inspector).getByRole("radio", { name: "Paste text" }));
      fireEvent.change(within(inspector).getByRole("textbox", { name: "evidence" }), { target: { value: pasted } });
      const region = within(inspector).getByRole("region", { name: "As the worker sends it" });

      await waitFor(() => expect(JSON.parse(within(region).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value).payload.report.produced.evidence)
        .toBe(`sha256-${createHash("sha256").update(pasted).digest("hex")}`));
    });
  }, 20_000);

  it("puts sha256 of the file's bytes in the 001-build-1 event JSON produced evidence when the evidence path names a file holding {\"passed\": 3}", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true, collection: EVIDENCE_SERVICE_COLLECTION });
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const fileText = '{"passed": 3}';
      const filePath = `${workspace}/evidence.json`;
      writeFileSync(filePath, fileText);
      await userEvent.click(within(inspector).getByRole("radio", { name: "File on disk" }));
      fireEvent.change(within(inspector).getByRole("textbox", { name: "evidence path" }), { target: { value: filePath } });
      const region = within(inspector).getByRole("region", { name: "As the worker sends it" });

      await waitFor(() => expect(JSON.parse(within(region).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value).payload.report.produced.evidence)
        .toBe(`sha256-${createHash("sha256").update(fileText).digest("hex")}`));
    });
  }, 20_000);

  it("keeps <blob hash of evidence>, shows no file at the path and disables Send as the worker when the evidence path names a missing file", async () => {
    await withServiceWorkspace(async (workspace) => {
      await openPage([...EVIDENCE_SERVICE_COLLECTION], { hash: "&line=service-line&test=new", floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } });
      await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
      await userEvent.click(await screen.findByRole("button", { name: "Start" }));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const missingPath = `${workspace}/missing.json`;
      await userEvent.click(within(inspector).getByRole("radio", { name: "File on disk" }));
      fireEvent.change(within(inspector).getByRole("textbox", { name: "evidence path" }), { target: { value: missingPath } });
      const region = within(inspector).getByRole("region", { name: "As the worker sends it" });

      await waitFor(() => expect({
        evidence: JSON.parse(within(region).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value).payload.report.produced.evidence,
        status: within(region).queryByText(`evidence: no file at ${missingPath}`)?.textContent,
        sendDisabled: within(region).getByRole("button", { name: "Send as the worker" }).hasAttribute("disabled"),
      }).toEqual({ evidence: "<blob hash of evidence>", status: `evidence: no file at ${missingPath}`, sendDisabled: true }));
    });
  }, 20_000);

  it("reports success on 001-build-1 and stores {\"passed\": 3} as its evidence output when the pasted evidence is sent as the worker", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true, collection: EVIDENCE_SERVICE_COLLECTION });
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const pasted = '{"passed": 3}';
      await userEvent.type(within(inspector).getByRole("textbox", { name: "digest" }), "abc123");
      await userEvent.click(within(inspector).getByRole("radio", { name: "Paste text" }));
      fireEvent.change(within(inspector).getByRole("textbox", { name: "evidence" }), { target: { value: pasted } });
      const region = within(inspector).getByRole("region", { name: "As the worker sends it" });
      const sendButton = within(region).getByRole("button", { name: "Send as the worker" });
      const hashedEvidence = `sha256-${createHash("sha256").update(pasted).digest("hex")}`;
      await waitFor(() => {
        const { evidence } = JSON.parse(within(region).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value).payload.report.produced;
        if (evidence !== hashedEvidence || sendButton.hasAttribute("disabled")) throw new Error("the evidence hash is not in the event JSON yet");
      });
      await userEvent.click(sendButton);
      await waitFor(() => {
        if (screen.queryByRole("row", { name: /001-build-1.*success/ }) === null) throw new Error("001-build-1 is not reported yet");
      });
      const runFolder = readdirSync(workspace).find((entry) => entry.startsWith("service-line-"));

      expect({
        alert: within(inspector).queryByRole("alert")?.textContent,
        stored: readFileSync(`${workspace}/${runFolder}/visits/001-build-1/outputs/evidence.json`, "utf8"),
      }).toEqual({ alert: undefined, stored: pasted });
    });
  }, 20_000);

  it("puts <blob hash of evidence> back in the 001-build-1 event JSON produced evidence when the Paste text hash is shown and File on disk is chosen with no path", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { collection: EVIDENCE_SERVICE_COLLECTION });
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const pasted = '{"passed": 3}';
      await userEvent.click(within(inspector).getByRole("radio", { name: "Paste text" }));
      fireEvent.change(within(inspector).getByRole("textbox", { name: "evidence" }), { target: { value: pasted } });
      const region = within(inspector).getByRole("region", { name: "As the worker sends it" });
      const evidenceOf = () => JSON.parse(within(region).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value).payload.report.produced.evidence;
      await waitFor(() => {
        if (evidenceOf() !== `sha256-${createHash("sha256").update(pasted).digest("hex")}`) throw new Error("the pasted hash is not in the event JSON yet");
      });

      await userEvent.click(within(inspector).getByRole("radio", { name: "File on disk" }));

      await waitFor(() => expect(evidenceOf()).toBe("<blob hash of evidence>"));
    });
  }, 20_000);
});

const REJECTING_PUBLISH_COLLECTION = DIGEST_SERVICE_COLLECTION.map((file) => {
  const withOutcome = file.text.replace("      - approved\n", "      - approved\n      - rejected\n");
  const text = withOutcome.replace("    - from: publish\n      to: done", "    - from: publish\n      to: build\n      on: rejected\n      iteration_max: 3\n    - from: publish\n      to: done");

  return { ...file, text };
});

describe("App Fill from on a waiting service visit", () => {
  it("shows success and digest abc123 in the 003-build-2 event JSON when the 001-build-1 answer is filled over typed text", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace, { realFloor: true, collection: REJECTING_PUBLISH_COLLECTION });
      const firstInspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      await userEvent.type(within(firstInspector).getByRole("textbox", { name: "digest" }), "abc123");
      await userEvent.click(within(firstInspector).getByRole("button", { name: "Send as the worker" }));
      await screen.findByRole("row", { name: /^002-publish-1.*waiting/ });
      await answerInInspector("rejected", {}, "Visit 2, publish");
      await screen.findByRole("row", { name: /^003-build-2.*waiting/ });
      const inspector = await screen.findByRole("complementary", { name: "Visit 3, build" });
      fireEvent.change(await within(inspector).findByRole("textbox", { name: "Event JSON" }), { target: { value: "unrelated text" } });
      const earlier = await within(inspector).findByRole("combobox", { name: "Fill from" });
      await userEvent.selectOptions(earlier, within(earlier).getAllByRole("option")[0]);
      await userEvent.click(within(inspector).getByRole("button", { name: "Fill" }));
      const { payload } = JSON.parse(within(inspector).getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" }).value);

      expect(payload.report).toMatchObject({ outcome: "success", produced: { digest: "abc123" } });
    });
  }, 20_000);
});
