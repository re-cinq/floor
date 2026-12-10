import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expandHome } from "./expand-home.js";

const HOME = "/home/ada";

describe("expandHome", () => {
  it("answers /home/ada for ~", () => {
    expect(expandHome("~", HOME)).toBe(HOME);
  });

  it("answers /home/ada/x/y for ~/x/y", () => {
    expect(expandHome("~/x/y", HOME)).toBe(join(HOME, "x", "y"));
  });

  it("leaves ~other/x as it is", () => {
    expect(expandHome("~other/x", HOME)).toBe("~other/x");
  });

  it("leaves a/~/b as it is", () => {
    expect(expandHome("a/~/b", HOME)).toBe("a/~/b");
  });

  it("leaves ~x as it is", () => {
    expect(expandHome("~x", HOME)).toBe("~x");
  });

  it("leaves /abs/path as it is", () => {
    expect(expandHome("/abs/path", HOME)).toBe("/abs/path");
  });

  it("leaves relative/path as it is", () => {
    expect(expandHome("relative/path", HOME)).toBe("relative/path");
  });
});
