import { describe, expect, it } from "vitest";
import type { FileNeed, GitNeed, ValueNeed } from "@re-cinq/floor-contracts";
import { blobHashOf, wasGivenBlob } from "./blob-access.js";

const fileNeed: FileNeed = { name: "photo", kind: "file", path: "photo.png", url: "http://floor/blobs/sha256-aa" };
const valueNeed: ValueNeed = { name: "note", kind: "value", value: "sha256-aa" };
const gitNeed: GitNeed = { name: "repo", kind: "git", path: "repo", repoUrl: "http://floor/blobs/sha256-aa", ref: "main", access: "read" };

describe("blobHashOf", () => {
  it("returns sha256- and the hex digest of the bytes", () => {
    expect(blobHashOf(Buffer.from("abc"))).toBe("sha256-ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("wasGivenBlob", () => {
  it.each([
    { name: "true when a file need ends with the hash", hash: "sha256-aa", needs: [fileNeed], expected: true },
    { name: "false when no file need names the hash", hash: "sha256-cc", needs: [fileNeed], expected: false },
    { name: "false when the hash is only the start of a given file's hash", hash: "sha256-a", needs: [{ ...fileNeed, url: "http://floor/blobs/sha256-aa" }], expected: false },
    { name: "false when a file url ends with the hash outside /blobs/", hash: "sha256-aa", needs: [{ ...fileNeed, url: "http://floor/other/sha256-aa" }], expected: false },
    { name: "false when the only needs are a value and a git need", hash: "sha256-aa", needs: [valueNeed, gitNeed], expected: false },
    { name: "false when there are no needs", hash: "sha256-aa", needs: [], expected: false },
  ])("returns $name", ({ hash, needs, expected }) => {
    expect(wasGivenBlob(hash, needs)).toBe(expected);
  });
});
