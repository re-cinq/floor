import { describe, expect, it } from "vitest";
import { svgCommandGiven } from "./svg-command-given.js";

describe("svgCommandGiven", () => {
  it("throws when --width is abc", () => {
    const values = { out: "line.svg", width: "abc" };

    expect(() => svgCommandGiven(["svg", "line.yaml"], values)).toThrow(new Error('--width is a number of pixels above 0, and not "abc"'));
  });

  it("throws when --width is Infinity", () => {
    const values = { out: "line.svg", width: "Infinity" };

    expect(() => svgCommandGiven(["svg", "line.yaml"], values)).toThrow(new Error('--width is a number of pixels above 0, and not "Infinity"'));
  });

  it("throws when --height is -5", () => {
    const values = { out: "line.svg", height: "-5" };

    expect(() => svgCommandGiven(["svg", "line.yaml"], values)).toThrow(new Error('--height is a number of pixels above 0, and not "-5"'));
  });

  it("throws when --color-scheme is blue", () => {
    const values = { out: "line.svg", width: "800", "color-scheme": "blue" };

    expect(() => svgCommandGiven(["svg", "line.yaml"], values)).toThrow(new Error('--color-scheme is light or dark, and not "blue"'));
  });

  it("returns the height as 600 and no width when only --height is 600", () => {
    const values = { out: "line.svg", height: "600" };

    expect(svgCommandGiven(["svg", "line.yaml"], values)).toEqual({
      yamlPaths: ["line.yaml"],
      out: "line.svg",
      width: undefined,
      height: 600,
      colorScheme: "light",
    });
  });

  it("carries light when --color-scheme is absent and dark when it is dark", () => {
    const absent = { out: "line.svg", width: "800" };
    const dark = { out: "line.svg", width: "800", "color-scheme": "dark" };

    const schemes = [svgCommandGiven(["svg", "line.yaml"], absent).colorScheme, svgCommandGiven(["svg", "line.yaml"], dark).colorScheme];

    expect(schemes).toEqual(["light", "dark"]);
  });
});
