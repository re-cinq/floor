import { describe, expect, it } from "vitest";
import { renderPrompt } from "./render-prompt.js";

describe("renderPrompt ${NAME} exemption", () => {
  it("never fills ${run_id} when parameters supply run_id, returning it as written", () => {
    expect(renderPrompt("${run_id}", { run_id: "r1" })).toEqual("${run_id}");
  });

  it("fills {run_id} while leaving ${run_id} and unknown placeholders as written", () => {
    expect(renderPrompt("{run_id} ${run_id} {unknown}", { run_id: "r1" })).toEqual("r1 ${run_id} {unknown}");
  });
});
