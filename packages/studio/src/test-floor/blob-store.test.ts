import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blobHashOf, Refusal } from "@re-cinq/floor-assembly-lines";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBlobStore } from "./blob-store.js";

describe("blob store", () => {
  let parent: string;
  let folder: string;

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), "floor-blob-store-"));
    folder = join(parent, "store");
    mkdirSync(folder);
  });

  afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it(`answers nothing for sha256-${"0".repeat(64)}, which the folder does not hold`, async () => {
    const blobStore = createBlobStore(folder);

    expect(await blobStore.read(`sha256-${"0".repeat(64)}`)).toBeUndefined();
  });

  it("refuses 5 bytes over a 4-byte cap and writes nothing", async () => {
    const blobStore = createBlobStore(folder, 4);

    expect({
      refusal: await blobStore.store(Buffer.from("HELLO"), "text/plain").catch((error: unknown) => error),
      files: readdirSync(folder),
    }).toEqual({ refusal: new Refusal("blob of 5 bytes exceeds the 4-byte cap"), files: [] });
  });

  it("reads nothing for HELLO FLOOR after its type could not be written", async () => {
    const blobStore = createBlobStore(folder);
    const bytes = Buffer.from("HELLO FLOOR");
    const hash = blobHashOf(bytes);
    mkdirSync(join(folder, `${hash}.type`));

    expect({
      stored: await blobStore.store(bytes, "text/plain").then(
        () => "stored",
        () => "refused",
      ),
      read: await blobStore.read(hash),
    }).toEqual({ stored: "refused", read: undefined });
  });

  it("reads back HELLO FLOOR as text/plain under the hash its store answered", async () => {
    const blobStore = createBlobStore(folder);
    const bytes = Buffer.from("HELLO FLOOR");

    const stored = await blobStore.store(bytes, "text/plain");

    expect({ stored, read: await blobStore.read(stored.hash) }).toEqual({
      stored: { hash: blobHashOf(bytes), size: 11 },
      read: { bytes, contentType: "text/plain" },
    });
  });

  it("keeps text/plain when HELLO FLOOR is stored again as application/json", async () => {
    const blobStore = createBlobStore(folder);
    const bytes = Buffer.from("HELLO FLOOR");
    const ref = { hash: blobHashOf(bytes), size: 11 };

    const first = await blobStore.store(bytes, "text/plain");
    const second = await blobStore.store(bytes, "application/json");

    expect({ first, second, read: await blobStore.read(first.hash) }).toEqual({
      first: ref,
      second: ref,
      read: { bytes, contentType: "text/plain" },
    });
  });

  it.each([
    { label: "HELLO under a 5-byte cap", text: "HELLO", cap: 5 },
    { label: "empty bytes under the default cap", text: "", cap: undefined },
  ])("stores and reads back $label", async ({ text, cap }) => {
    const blobStore = createBlobStore(folder, cap);
    const bytes = Buffer.from(text);

    const stored = await blobStore.store(bytes, "text/plain");

    expect({ stored, read: await blobStore.read(stored.hash) }).toEqual({
      stored: { hash: blobHashOf(bytes), size: text.length },
      read: { bytes, contentType: "text/plain" },
    });
  });

  it("answers one hash and size and reads HELLO FLOOR whole when stored twice at once", async () => {
    const blobStore = createBlobStore(folder);
    const bytes = Buffer.from("HELLO FLOOR");
    const ref = { hash: blobHashOf(bytes), size: 11 };

    const stored = await Promise.all([blobStore.store(bytes, "text/plain"), blobStore.store(bytes, "text/plain")]);

    expect({ stored, read: await blobStore.read(ref.hash) }).toEqual({
      stored: [ref, ref],
      read: { bytes, contentType: "text/plain" },
    });
  });

  it.each([{ hash: "../secret" },{ hash: "sha256-x/../../secret" }, { hash: "notes" }])(
    "answers nothing for $hash, which is not a sha256 hash, though a file is there",
    async ({ hash }) => {
      mkdirSync(join(folder, "sha256-x"));
      writeFileSync(join(parent, "secret"), "SECRET");
      writeFileSync(join(parent, "secret.type"), "text/plain");
      writeFileSync(join(folder, "notes"), "NOTES");
      writeFileSync(join(folder, "notes.type"), "text/plain");
      const blobStore = createBlobStore(folder);

      expect(await blobStore.read(hash)).toBeUndefined();
    },
  );
});
