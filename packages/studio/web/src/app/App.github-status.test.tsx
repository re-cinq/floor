// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";

afterEach(closeStudios);

describe("App test locally start screen", () => {
  it("shows gh: not installed when the PATH holds no gh", async () => {
    const emptyBin = mkdtempSync(join(tmpdir(), "floor-no-gh-"));

    try {
      await openPage([...REVIEW_LOOP_COLLECTION], { hash: "&line=review-loop&test=new", runEnv: { PATH: emptyBin } });

      expect((await screen.findByText("gh: not installed")).textContent).toBe("gh: not installed");
    } finally {
      rmSync(emptyBin, { recursive: true, force: true });
    }
  });
});
