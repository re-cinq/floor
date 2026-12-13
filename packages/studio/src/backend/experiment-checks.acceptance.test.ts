import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NEWLINE,
  cellCollectionFiles,
  experimentSpec,
  gitIn,
  isolatedCellEnv,
  openExperimentStudio,
  packHashOf,
  sendRequest,
  writeExperimentSetup,
} from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const TAIL_LIMIT = 4000;
const HALF_LONG_OUTPUT = 2500;
const KEPT_PREFIX_LENGTH = TAIL_LIMIT - HALF_LONG_OUTPUT;
const CHECK_TIMEOUT_MINUTES = 0.005;
const PROCESS_POLL_ATTEMPTS = 25;
const PROCESS_POLL_MS = 20;

const scratches: string[] = [];

afterEach(async () => {
  await cleanupScratches();
});

async function cleanupScratches(): Promise<void> {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  vi.unstubAllEnvs();
  await closeStartedStudios();
}

function createRepoWithFiles(files: Record<string, string>) {
  const repo = mkdtempSync(join(tmpdir(), "studio-checks-repo-"));

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(repo, name), content);
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", "seed"]);
  const startSha = gitIn(repo, ["rev-parse", "HEAD"]);

  return { repo, startSha };
}

function addReferenceCommit(repo: string, files: Record<string, string>): string {
  for (const [name, content] of Object.entries(files)) writeFileSync(join(repo, name), content);
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", "reference"]);
  const referenceSha = gitIn(repo, ["rev-parse", "HEAD"]);

  execFileSync("git", ["-C", repo, "checkout", "-q", "HEAD~1"]);

  return referenceSha;
}

function claudeChecksScript(options: { writeFile?: string; setupExitOne?: boolean; errorModel?: string } = {}): string {
  const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const writeStep = options.writeFile ? `printf 'from-agent%s' '${NEWLINE}' > repo/${options.writeFile}` : "";
  const breakSetup = options.setupExitOne ? `printf 'echo install exploded >&2%sexit 1%s' '${NEWLINE}' '${NEWLINE}' > repo/setup.sh` : "";
  const errorBranch = options.errorModel
    ? [`  *${options.errorModel}*) printf 'Please run /login%s' '${NEWLINE}' >&2; exit 1 ;;`]
    : [];
  const steps = [writeStep, breakSetup, `printf '%s%s' '${okLine}' '${NEWLINE}'`].filter(Boolean).join("; ");

  return [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    `printf 'draft%s' '${NEWLINE}' > draft.md`,
    'case "$*" in',
    ...errorBranch,
    `  *) ${steps} ;;`,
    "esac",
    "",
  ].join(NEWLINE);
}

async function runCell(client: Client, params: { experimentId: string; arm: string; reqId: string }) {
  const reply = await sendRequest(client, {
    id: params.reqId,
    type: "experiment.run_cell",
    experiment_id: params.experimentId,
    task: "t-1",
    arm: params.arm,
    replicate: 1,
    permission: "acceptEdits",
  });

  if (reply.type !== "result") throw new Error(`experiment.run_cell refused: ${String(reply.reason)}`);

  return (await client.nextOfType("experiment.cell")).cell as Record<string, unknown>;
}

async function readResults(client: Client, experimentId: string, reqId: string): Promise<Record<string, unknown>> {
  const reply = await sendRequest(client, { id: reqId, type: "experiment.results", experiment_id: experimentId });

  if (reply.type !== "result") throw new Error(`experiment.results refused: ${String(reply.reason)}`);

  return reply.result as Record<string, unknown>;
}

function cellPaths(params: { dir: string; cacheDir: string; experimentId: string; version: string; arm: string }) {
  const folder = join(params.dir, "experiments", params.experimentId, "cells", params.version, "t-1", params.arm, "rep-1");
  const checkout = join(params.cacheDir, "floor-studio", "cells", packHashOf(params.dir), params.experimentId, params.version, "t-1", params.arm, "rep-1");

  return { folder, checkout };
}

async function waitForExit(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < PROCESS_POLL_ATTEMPTS; attempt += 1) {
    if (!isProcessAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, PROCESS_POLL_MS));
  }

  return !isProcessAlive(pid);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

async function collectChecksOutcome(params: { client: Client; dir: string; cacheDir: string; copyPathFile: string }) {
  const doneCell = await runCell(params.client, { experimentId: "with-checks", arm: "claude-haiku-5-5", reqId: "run-done" });
  const doneVersion = String((doneCell.fingerprint as Record<string, unknown>).station_version);
  const paths = {
    done: cellPaths({ dir: params.dir, cacheDir: params.cacheDir, experimentId: "with-checks", version: doneVersion, arm: "claude-haiku-5-5" }),
    error: cellPaths({ dir: params.dir, cacheDir: params.cacheDir, experimentId: "with-checks", version: doneVersion, arm: "claude-sonnet-5-5" }),
    bare: cellPaths({ dir: params.dir, cacheDir: params.cacheDir, experimentId: "without-checks", version: doneVersion, arm: "claude-haiku-5-5" }),
  };
  const errorCell = await runCell(params.client, { experimentId: "with-checks", arm: "claude-sonnet-5-5", reqId: "run-err" });
  const bareCell = await runCell(params.client, { experimentId: "without-checks", arm: "claude-haiku-5-5", reqId: "run-bare" });
  const withChecksCells = (await readResults(params.client, "with-checks", "res-with")).cells as Record<string, unknown>[];
  const bareCells = (await readResults(params.client, "without-checks", "res-without")).cells as Record<string, unknown>[];
  const storedChecks = JSON.parse(readFileSync(join(paths.done.folder, "checks.json"), "utf8")) as Record<string, unknown>;

  return {
    hasSetupKey: "setup" in storedChecks,
    storedChecks,
    copyRemoved: !existsSync(readFileSync(params.copyPathFile, "utf8").trim()),
    trackedKeptInCheckout: readFileSync(join(paths.done.checkout, "tracked.txt"), "utf8"),
    doneResultChecks: withChecksCells[0]?.checks,
    errorState: errorCell.state,
    errorHasChecksFile: existsSync(join(paths.error.folder, "checks.json")),
    errorResultHasChecks: "checks" in (withChecksCells[1] ?? {}),
    bareState: bareCell.state,
    bareHasChecksFile: existsSync(join(paths.bare.folder, "checks.json")),
    bareResultHasChecks: "checks" in (bareCells[0] ?? {}),
  };
}

describe("experiment checks scoring", () => {
  it("runs checks one after another on an isolated copy with agent changes, writes checks.json with pass/fail and 4000-char tail, exposes checks in experiment.results, and skips error cells and subjects without checks", async () => {
    const env = isolatedCellEnv(scratches, claudeChecksScript({ writeFile: "agent-note.txt", errorModel: "claude-sonnet-5-5" }));
    const copyPathFile = join(env.scratch, "copy-pwd.txt");
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}`, "tracked.txt": `keep${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(dir, "with-checks", {
      ...experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }] }),
      subject: {
        repo,
        checks: [
          { name: "sees-agent-file", command: `pwd > "${copyPathFile}"; sleep 0.1; test -f agent-note.txt && test -f tracked.txt && echo first > step.txt` },
          { name: "long-fail", command: "test -f step.txt && sleep 0.1 && echo second >> step.txt; printf '%02500d\\n' 0 | tr 0 a; printf '%02500d\\n' 0 | tr 0 b >&2; exit 1" },
          { name: "deletes-in-copy", command: "cat step.txt && rm tracked.txt" },
        ],
      },
    });
    writeExperimentSetup(dir, "without-checks", experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }] }));

    const expectedChecks = {
      checks: [
        { name: "sees-agent-file", passed: true, timed_out: false, exit_code: 0, tail: "", wall_ms: expect.any(Number) },
        {
          name: "long-fail",
          passed: false,
          timed_out: false,
          exit_code: 1,
          tail: `${"a".repeat(KEPT_PREFIX_LENGTH - 1)}${NEWLINE}${"b".repeat(HALF_LONG_OUTPUT)}`,
          wall_ms: expect.any(Number),
        },
        { name: "deletes-in-copy", passed: true, timed_out: false, exit_code: 0, tail: `first${NEWLINE}second`, wall_ms: expect.any(Number) },
      ],
    };

    expect(await collectChecksOutcome({ client, dir, cacheDir: env.cacheDir, copyPathFile })).toEqual({
      hasSetupKey: false,
      storedChecks: expectedChecks,
      copyRemoved: true,
      trackedKeptInCheckout: `keep${NEWLINE}`,
      doneResultChecks: expectedChecks,
      errorState: "error",
      errorHasChecksFile: false,
      errorResultHasChecks: false,
      bareState: "done",
      bareHasChecksFile: false,
      bareResultHasChecks: false,
    });
  });

  it("kills a timed-out check and its child process while keeping its tail, and stops checks when setup fails after agent changes", async () => {
    const env = isolatedCellEnv(scratches, claudeChecksScript({ setupExitOne: true }));
    const shellPidFile = join(env.scratch, "shell.pid");
    const childPidFile = join(env.scratch, "child.pid");
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}`, "setup.sh": `exit 0${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(dir, "timeout-exp", {
      ...experimentSpec(repo, startSha),
      subject: {
        repo,
        checks: [
          {
            name: "hang",
            command: `echo $$ > "${shellPidFile}"; sleep 30 & echo $! > "${childPidFile}"; echo before-timeout; wait`,
            timeout_minutes: CHECK_TIMEOUT_MINUTES,
          },
          { name: "after-timeout", command: "true" },
        ],
      },
    });
    writeExperimentSetup(dir, "setup-fail-exp", {
      ...experimentSpec(repo, startSha),
      subject: { repo, setup: "sh setup.sh", checks: [{ name: "unit", command: "true" }] },
    });

    const timeoutCell = await runCell(client, { experimentId: "timeout-exp", arm: "claude-haiku-5-5", reqId: "run-timeout" });
    const setupFailCell = await runCell(client, { experimentId: "setup-fail-exp", arm: "claude-haiku-5-5", reqId: "run-setup-fail" });

    const version = String((timeoutCell.fingerprint as Record<string, unknown>).station_version);
    const timeoutFolder = cellPaths({ dir, cacheDir: env.cacheDir, experimentId: "timeout-exp", version, arm: "claude-haiku-5-5" }).folder;
    const setupFailFolder = cellPaths({ dir, cacheDir: env.cacheDir, experimentId: "setup-fail-exp", version, arm: "claude-haiku-5-5" }).folder;
    const shellPid = Number(readFileSync(shellPidFile, "utf8").trim());
    const childPid = Number(readFileSync(childPidFile, "utf8").trim());

    expect({
      timeoutChecks: JSON.parse(readFileSync(join(timeoutFolder, "checks.json"), "utf8")) as unknown,
      shellExited: await waitForExit(shellPid),
      childExited: await waitForExit(childPid),
      setupFailState: setupFailCell.state,
      setupFailChecks: JSON.parse(readFileSync(join(setupFailFolder, "checks.json"), "utf8")) as unknown,
    }).toEqual({
      timeoutChecks: {
        checks: [
          { name: "hang", passed: false, timed_out: true, exit_code: null, tail: expect.stringContaining("before-timeout"), wall_ms: expect.any(Number) },
          { name: "after-timeout", passed: true, timed_out: false, exit_code: 0, tail: "", wall_ms: expect.any(Number) },
        ],
      },
      shellExited: true,
      childExited: true,
      setupFailState: "done",
      setupFailChecks: {
        setup: { passed: false, tail: expect.stringContaining("install exploded"), wall_ms: expect.any(Number) },
        checks: [],
      },
    });
  });

  it("answers experiment.results at once without the missing scores of a done cell, then scores it and pushes the cell with its checks, keeping cell.json unchanged when a scorer throws and still running the next scorer", async () => {
    const env = isolatedCellEnv(scratches, claudeChecksScript({ writeFile: "agent-ok.txt" }));
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}` });
    const referenceSha = addReferenceCommit(repo, { "README.md": `ref${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);
    const baseSpec = experimentSpec(repo, startSha);
    const [baseTask] = baseSpec.tasks as Record<string, unknown>[];

    mkdirSync(join(dir, "experiments"), { recursive: true });
    writeExperimentSetup(dir, "rescore-exp", {
      ...baseSpec,
      subject: { repo, checks: [{ name: "has-agent-file", command: "test -f agent-ok.txt" }] },
      tasks: [{ ...baseTask, reference_sha: referenceSha }],
    });

    const cell = await runCell(client, { experimentId: "rescore-exp", arm: "claude-haiku-5-5", reqId: "run-rescore" });
    const version = String((cell.fingerprint as Record<string, unknown>).station_version);
    const paths = cellPaths({ dir, cacheDir: env.cacheDir, experimentId: "rescore-exp", version, arm: "claude-haiku-5-5" });
    const cellJsonPath = join(paths.folder, "cell.json");

    rmSync(join(paths.folder, "reference.json"), { force: true });
    rmSync(join(paths.folder, "checks.json"), { force: true });
    rmSync(join(paths.folder, "diff.patch"), { force: true });
    rmSync(join(paths.checkout, ".git"), { recursive: true, force: true });

    const cellJsonBefore = readFileSync(cellJsonPath, "utf8");
    const results = await readResults(client, "rescore-exp", "res-rescore");
    const pushed = (await client.nextOfType("experiment.cell")).cell;
    const expectedChecks = {
      checks: [{ name: "has-agent-file", passed: true, timed_out: false, exit_code: 0, tail: "", wall_ms: expect.any(Number) }],
    };

    expect({
      cellJsonUnchanged: readFileSync(cellJsonPath, "utf8") === cellJsonBefore,
      referenceError: JSON.parse(readFileSync(join(paths.folder, "reference.json"), "utf8")) as unknown,
      checksFile: JSON.parse(readFileSync(join(paths.folder, "checks.json"), "utf8")) as unknown,
      answeredWithChecks: "checks" in ((results.cells as Record<string, unknown>[])[0] ?? {}),
      pushedChecks: pushed.checks,
    }).toEqual({
      cellJsonUnchanged: true,
      referenceError: { error: expect.stringMatching(/not a git repository/i) },
      checksFile: expectedChecks,
      answeredWithChecks: false,
      pushedChecks: expectedChecks,
    });
  });

  it("stops the checks it is running when Studio closes, and writes no checks.json", async () => {
    const env = isolatedCellEnv(scratches, claudeChecksScript({ writeFile: "agent-ok.txt" }));
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);
    const pidFile = join(env.cacheDir, "check.pid");

    mkdirSync(join(dir, "experiments"), { recursive: true });
    writeExperimentSetup(dir, "closing-exp", { ...experimentSpec(repo, startSha), subject: { repo, checks: [{ name: "slow", command: `echo $$ > '${pidFile}'; sleep 30` }] } });
    client.send({ id: "run-closing", type: "experiment.run_cell", experiment_id: "closing-exp", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" });
    const pid = await vi.waitFor(() => Number(/^\d+$/m.exec(existsSync(pidFile) ? readFileSync(pidFile, "utf8") : "")?.[0] ?? expect.fail("not started")), { timeout: 15000 });

    await closeStartedStudios();

    expect({ stopped: await waitForExit(pid), checksFiles: readdirSync(join(dir, "experiments", "closing-exp"), { recursive: true }).filter((name) => String(name).endsWith("checks.json")) }).toEqual({ stopped: true, checksFiles: [] });
  });
});
