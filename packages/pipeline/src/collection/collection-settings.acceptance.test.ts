import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectionOnDisk } from "./collection-directory.fixtures.js";
import { collectionSettingsIn } from "./collection-settings.js";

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
