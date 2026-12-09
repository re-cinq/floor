import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SERVICE_LINE_COLLECTION, withTicketArg } from "../../../src/backend/test-run.fixtures";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import type { Studio } from "../../../src/backend/start-studio";
import { openPage, type OpenedPage } from "./app-page.fixtures";

/** Starts the service line on the embedded floor, which needs the line's subject, a ticket, typed at the start. */
export async function startServiceLine(workspace: string, options: { collection?: readonly CollectionFile[] } = {}): Promise<Studio> {
  return (await startServiceLineOn(workspace, options)).studio;
}

export async function startServiceLineOn(workspace: string, { collection = SERVICE_LINE_COLLECTION }: { collection?: readonly CollectionFile[] } = {}): Promise<OpenedPage> {
  const keyed = collection.map((file) => ({ ...file, text: withTicketArg(file.text) }));
  const opened = await openPage(keyed, { hash: "&line=service-line&test=new" });
  await userEvent.type(await screen.findByRole("textbox", { name: "ticket" }), "T-1");
  await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
  await userEvent.click(await screen.findByRole("button", { name: "Start" }));
  await screen.findByRole("row", { name: /build.*waiting/ });

  return opened;
}

export async function withScratchWorkspace(run: (workspace: string) => Promise<void>): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "floor-panel-run-"));

  try {
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);
    await run(workspace);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
