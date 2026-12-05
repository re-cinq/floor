import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installHarness, type HarnessName, type Reply } from "../../../src/backend/mock-harness.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { MOCKABLE_REVIEW_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { reloadPage } from "./app-page.fixtures";
import { findWaitingReview, inspectorTab, openStartScreen, startReviewLoop } from "./test-run-page.fixtures";

export const GOOD_REPLY = JSON.stringify({
  produced: { review_mode: "whole_diff", review_feedback: "Looks fine." },
  files: { evidence: '{"ok":true}' },
});

export type Harnesses = Partial<Record<HarnessName, Reply[]>>;

interface Home {
  scratch: string;
  runEnv: Record<string, string>;
}

type Install = (home: Home) => void;

export interface MockScratch {
  workspace: string;
  /** Lets a harness that waits for its release file answer. */
  release: () => void;
}

/** A studio whose review visit waits, with exactly the given agent CLIs on PATH. */
export function withWaitingReviewAndHarnesses(harnesses: Harnesses, body: (scratch: MockScratch) => Promise<void>): Promise<void> {
  const install: Install = ({ runEnv }) => Object.entries(harnesses).forEach(([name, replies]) => installHarness({ context: { runEnv } }, name === "codex" ? "codex" : "claude", replies));

  return withWaitingReview(Object.keys(harnesses).map((name) => `${name}-bin`), install, body);
}

/** A studio whose review visit waits, with a claude on PATH that answers GOOD_REPLY only after `release` is called. */
export function withWaitingReviewAndSlowClaude(body: (scratch: MockScratch) => Promise<void>): Promise<void> {
  const install: Install = ({ scratch }) => {
    const bin = join(scratch, "claude-bin");

    mkdirSync(bin);
    writeFileSync(join(bin, "claude"), `#!/bin/sh\nwhile [ ! -f ${join(scratch, "release")} ]; do sleep 0.05; done\nprintf '%s\\n' '${JSON.stringify({ type: "result", result: GOOD_REPLY })}'\n`, { mode: 0o755 });
  };

  return withWaitingReview(["claude-bin"], install, body);
}

interface Home {
  scratch: string;
  runEnv: Record<string, string>;
}


// The draft-writer needs a claude to reach the review, so it is removed, and the page reloaded, before the body runs.
async function withWaitingReview(harnessBins: string[], install: Install, body: (scratch: MockScratch) => Promise<void>): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "floor-mock-page-"));
  const agentBin = join(scratch, "agent-bin");
  const workspace = join(scratch, "workspace");
  const runEnv = { PATH: [agentBin, ...harnessBins.map((bin) => join(scratch, bin)), "/usr/bin", "/bin"].join(delimiter) };

  mkdirSync(workspace);
  installDraftWriter(agentBin);
  install({ scratch, runEnv });

  try {
    await openStartScreen(runEnv, undefined, MOCKABLE_REVIEW_COLLECTION);
    await startReviewLoop(workspace);
    await findWaitingReview();
    rmSync(agentBin, { recursive: true });
    reloadPage();
    await body({ workspace, release: () => writeFileSync(join(scratch, "release"), "") });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function installDraftWriter(agentBin: string): void {
  mkdirSync(agentBin);
  writeFileSync(join(agentBin, "claude"), WRITES_DRAFT, { mode: 0o755 });
}

export async function openWaitingAnswer(outcome?: string): Promise<HTMLElement> {
  const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });
  const cameOut = await inspectorTab(inspector, "What came out");

  if (outcome) await userEvent.click(await within(cameOut).findByRole("radio", { name: outcome }));

  return cameOut;
}
