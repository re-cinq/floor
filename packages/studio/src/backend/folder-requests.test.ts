import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

describe("folder.list", () => {
  it.each([
    {
      label: "a relative path",
      path: () => "notes",
      reason: () => 'the folder to list must be an absolute path, and "notes" is not',
    },
    {
      label: "an absolute path that does not exist",
      path: (scratchFolder: string) => join(scratchFolder, "missing"),
      reason: (path: string) => `${path} is not a folder on disk`,
    },
    {
      label: "an absolute path to a file",
      path: (scratchFolder: string) => {
        const file = join(scratchFolder, "notes.txt");

        writeFileSync(file, "tides");

        return file;
      },
      reason: (path: string) => `${path} is not a folder on disk`,
    },
  ])("refuses folder.list of $label with its refusal", async ({ path: pathIn, reason }) => {
    await withScratchFolder(async (scratchFolder) => {
      const path = pathIn(scratchFolder);

      expect(await answerFrame(JSON.stringify({ id: "l1", type: "folder.list", path }), IDLE_CONTEXT)).toEqual({
        id: "l1",
        type: "refused",
        reason: reason(path),
      });
    });
  });

  it("lists folders alpha, mango, zebra and files .hidden, notes.md, plan.md by name, sorted, with the scratch folder's parent", async () => {
    await withScratchFolder(async (scratchFolder) => {
      ["mango", "zebra", "alpha"].forEach((folder) => mkdirSync(join(scratchFolder, folder)));
      ["notes.md", "plan.md", ".hidden"].forEach((file) => writeFileSync(join(scratchFolder, file), "tides"));

      expect(await listed(scratchFolder)).toEqual(listing({ path: scratchFolder, parent: dirname(scratchFolder), folders: ["alpha", "mango", "zebra"], files: [".hidden", "notes.md", "plan.md"] }));
    });
  });

  it.each([{ asked: "no path" }, { asked: "~", path: "~" }])("lists folder sub and file notes.md of the home folder when $asked is given", async ({ path }) => {
    await withScratchFolder(async (homeFolder) => {
      mkdirSync(join(homeFolder, "sub"));
      writeFileSync(join(homeFolder, "notes.md"), "tides");
      vi.stubEnv("HOME", homeFolder);

      expect(await listed(path)).toEqual(listing({ path: homeFolder, parent: dirname(homeFolder), folders: ["sub"], files: ["notes.md"] }));
    });
  });

  it("lists file plan.md of the folder reports under home for ~/reports", async () => {
    await withScratchFolder(async (homeFolder) => {
      const reportsFolder = join(homeFolder, "reports");

      mkdirSync(reportsFolder);
      writeFileSync(join(reportsFolder, "plan.md"), "tides");
      vi.stubEnv("HOME", homeFolder);

      expect(await listed("~/reports")).toEqual(listing({ path: reportsFolder, parent: homeFolder, folders: [], files: ["plan.md"] }));
    });
  });

  it("lists the filesystem root / with no parent", async () => {
    expect(await answerFrame(JSON.stringify({ id: "l1", type: "folder.list", path: "/" }), IDLE_CONTEXT)).toMatchObject({
      id: "l1",
      type: "result",
      result: { path: "/", parent: null },
    });
  });
});

function listed(path?: string) {
  return answerFrame(JSON.stringify({ id: "l1", type: "folder.list", path }), IDLE_CONTEXT);
}

function listing(result: { path: string; parent: string; folders: string[]; files: string[] }) {
  return { id: "l1", type: "result", result };
}

async function withScratchFolder(body: (scratchFolder: string) => Promise<void>) {
  const scratchFolder = mkdtempSync(join(tmpdir(), "folder-list-"));

  try {
    await body(scratchFolder);
  } finally {
    rmSync(scratchFolder, { recursive: true, force: true });
  }
}
