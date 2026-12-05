// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ReportField } from "./stand-in-report";
import type { Answer } from "./use-answer";
import { blobHashOfText, useBlobHashes } from "./use-blob-hashes";

const fields: ReportField[] = [
  { name: "evidence", kind: "file", required: true },
  { name: "notes", kind: "file", required: true },
];

const answerWith = (notes: string): Pick<Answer, "sides" | "entered" | "picked"> => ({
  sides: { evidence: "disk", notes: "paste" },
  entered: { notes },
  picked: { evidence: "/work/evidence.json" },
});

describe("useBlobHashes", () => {
  it("stores the picked file once and keeps its hash when only the pasted text changes", async () => {
    const storedPaths: (string | undefined)[] = [];

    const storeBlob = async ({ path }: { text?: string; path?: string }) => {
      storedPaths.push(path);

      return { hash: "sha256-stored" };
    };

    const { result, rerender } = renderHook((answer) => useBlobHashes(fields, answer, storeBlob), { initialProps: answerWith("a") });

    rerender(answerWith("ab"));
    rerender(answerWith("abc"));
    const expected = { storedPaths: ["/work/evidence.json"], hashes: { evidence: "sha256-stored", notes: await blobHashOfText("abc") } };

    await waitFor(() => expect({ storedPaths, hashes: result.current.hashes }).toEqual(expected));
  });

  it("stores /work/evidence.json again once it was refused, so a file created later gets its hash", async () => {
    const answers = [Promise.reject(new Error("no file at /work/evidence.json")), Promise.resolve({ hash: "sha256-created" })];
    const storeBlob = () => answers.shift() ?? Promise.resolve({ hash: "sha256-unexpected" });
    const { result, rerender } = renderHook((answer) => useBlobHashes(fields, answer, storeBlob), { initialProps: answerWith("a") });
    await waitFor(() => {
      const { refusals } = result.current;
      if (!refusals.includes("evidence: no file at /work/evidence.json")) throw new Error("evidence is not refused yet");
    });

    rerender(answerWith("ab"));

    await waitFor(() => expect(result.current.hashes).toMatchObject({ evidence: "sha256-created" }));
  });
});
