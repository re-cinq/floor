import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted, type recordingClient } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, refusalOfStart, startedRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 20000;
const configFolders: string[] = [];

type Client = ReturnType<typeof recordingClient>;

afterEach(async () => {
  configFolders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  await closeStarted([]);
  vi.unstubAllEnvs();
});

function configFolderForRemembering(): string {
  const configFolder = mkdtempSync(join(tmpdir(), "floor-last-tests-"));

  configFolders.push(configFolder);
  vi.stubEnv("XDG_CONFIG_HOME", configFolder);

  return configFolder;
}

function rememberedTests(configHome: string): unknown {
  return JSON.parse(readFileSync(join(configHome, "floor-studio", "last-tests.json"), "utf8"));
}

async function lastFor(client: Client, line: string): Promise<unknown> {
  client.send({ id: "t2", type: "test.last", line });

  return answerOf(client, "t2");
}

describe("test.last after test.start on the embedded floor", () => {
  it("answers the workspace and ticket T-1 service-line was last started with", async () => {
    configFolderForRemembering();
    const { client } = await embeddedPage();
    const workspace = emptyWorkspace();

    await startedRun(client, workspace, "T-1");

    expect(await lastFor(client, "service-line")).toEqual({ workspace, entered: { ticket: "T-1" } });
  }, TEST_TIMEOUT_MS);

  it("remembers service-line's start under $HOME/.config/floor-studio when XDG_CONFIG_HOME is not set", async () => {
    const homeFolder = mkdtempSync(join(tmpdir(), "floor-last-tests-"));

    configFolders.push(homeFolder);
    const { client, dir } = await embeddedPage();
    const workspace = emptyWorkspace();

    vi.stubEnv("XDG_CONFIG_HOME", undefined);
    vi.stubEnv("HOME", homeFolder);
    await startedRun(client, workspace, "T-1");

    expect(rememberedTests(join(homeFolder, ".config"))).toEqual({
      [dir]: { "service-line": { workspace, entered: { ticket: "T-1" }, workspaces: [workspace] } },
    });
  }, TEST_TIMEOUT_MS);

  it("remembers service-line's workspace once and ticket T-2 when it is started there with T-1, then T-2", async () => {
    const configFolder = configFolderForRemembering();
    const { client, dir } = await embeddedPage();
    const workspace = emptyWorkspace();

    await startedRun(client, workspace, "T-1");
    await startedRun(client, workspace, "T-2");

    expect(rememberedTests(configFolder)).toEqual({
      [dir]: { "service-line": { workspace, entered: { ticket: "T-2" }, workspaces: [workspace] } },
    });
  }, TEST_TIMEOUT_MS);

  it("answers null for service-line when its start was refused for the relative workspace runs", async () => {
    configFolderForRemembering();
    const { client } = await embeddedPage();

    await refusalOfStart(client, { line: "service-line", workspace: "runs", entered: { ticket: "T-1" } });

    expect(await lastFor(client, "service-line")).toBeNull();
  }, TEST_TIMEOUT_MS);

  it("answers the run and folder of service-line's start when the config folder cannot be created", async () => {
    const configFolder = configFolderForRemembering();
    const { client } = await embeddedPage();

    writeFileSync(join(configFolder, "floor-studio"), "a file where the folder should be");

    expect(await startedRun(client, emptyWorkspace(), "T-1")).toEqual({ run: expect.any(String), folder: expect.any(String) });
  }, TEST_TIMEOUT_MS);
});
