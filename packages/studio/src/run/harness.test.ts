import { describe, expect, it } from "vitest";
import { harnessOn } from "./harness.js";

const pathValue = "/usr/bin:/opt/bin";

function executablesAmong(...files: string[]): (file: string) => boolean {
  return (file) => files.includes(file);
}

describe("harnessOn", () => {
  it("returns undefined when neither claude nor codex is on PATH", () => {
    expect(harnessOn(pathValue, executablesAmong("/usr/bin/git"))).toBeUndefined();
  });

  it("returns undefined when claude is on PATH but not executable", () => {
    expect(harnessOn(pathValue, executablesAmong())).toBeUndefined();
  });

  it("returns codex when only codex is executable on PATH", () => {
    expect(harnessOn(pathValue, executablesAmong("/opt/bin/codex"))).toBe("codex");
  });

  it("returns claude when both claude and codex are executable on PATH", () => {
    expect(harnessOn(pathValue, executablesAmong("/usr/bin/codex", "/opt/bin/claude"))).toBe("claude");
  });

  it("returns undefined for an empty PATH when a relative claude is executable", () => {
    expect(harnessOn("", executablesAmong("claude"))).toBeUndefined();
  });

  it("returns undefined for a PATH ending in a colon when a relative claude is executable", () => {
    expect(harnessOn("/usr/bin:", executablesAmong("claude"))).toBeUndefined();
  });
});
