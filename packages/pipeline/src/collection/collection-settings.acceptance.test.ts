import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectionOnDisk } from "./collection-directory.fixtures.js";
import { collectionSettingsIn } from "./collection-settings.js";
import { lintCommand, readCollectionDirectory } from "./lint-directory.js";

describe("collectionSettingsIn with an unreadable floor-collection.yaml", () => {
  it("refuses a floor-collection.yaml the process may not read, naming the file and the error", async () => {
    const root = collectionOnDisk({ "floor-collection.yaml": "host_keys: [execution_mode]\n" });
    const file = join(root, "floor-collection.yaml");

    chmodSync(file, 0o000);

    try {
      await expect(collectionSettingsIn(root)).rejects.toThrow(/^(?=.*floor-collection\.yaml)(?=.*EACCES)/s);
    } finally {
      chmodSync(file, 0o644);
    }
  });

  it("refuses a directory named floor-collection.yaml, naming the file and the error", async () => {
    const root = collectionOnDisk({});

    mkdirSync(join(root, "floor-collection.yaml"));

    await expect(collectionSettingsIn(root)).rejects.toThrow(/^(?=.*floor-collection\.yaml)(?=.*EISDIR)/s);
  });
});

describe("callers of collectionSettingsIn with an unreadable floor-collection.yaml", () => {
  it("readCollectionDirectory refuses the collection, so apply puts nothing", async () => {
    const root = collectionOnDisk({});

    mkdirSync(join(root, "floor-collection.yaml"));

    await expect(readCollectionDirectory(root, { hostKeys: [], env: {} })).rejects.toThrow(/^(?=.*floor-collection\.yaml)(?=.*EISDIR)/s);
  });

  it("lintCommand refuses the collection instead of printing it ok", async () => {
    const root = collectionOnDisk({});
    const printed: string[] = [];

    mkdirSync(join(root, "floor-collection.yaml"));

    const outcome = await lintCommand({ directory: root, hostKeys: [] }, "usage", { out: (line) => printed.push(line), err: (line) => printed.push(line) }).then(
      (code) => ({ code }),
      (cause: unknown) => ({ refused: String(cause) }),
    );

    expect({ outcome, printed }).toEqual({ outcome: { refused: expect.stringMatching(/floor-collection\.yaml.*EISDIR/s) }, printed: [] });
  });
});
