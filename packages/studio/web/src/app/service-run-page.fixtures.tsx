import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SERVICE_LINE_COLLECTION } from "../../../src/backend/test-run.fixtures";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import type { Studio } from "../../../src/backend/start-studio";
import { openPage } from "./app-page.fixtures";

export async function startServiceLine(workspace: string, { realFloor = false, collection = SERVICE_LINE_COLLECTION }: { realFloor?: boolean; collection?: readonly CollectionFile[] } = {}): Promise<Studio> {
  const floor = realFloor ? { realFloor } : { floor: { url: "http://127.0.0.1:4100", token: "tok-abc" } };
  const { studio } = await openPage([...collection], { hash: "&line=service-line&test=new", ...floor });
  await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
  await userEvent.click(await screen.findByRole("button", { name: "Start" }));
  await screen.findByRole("row", { name: /build.*waiting/ });

  return studio;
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
