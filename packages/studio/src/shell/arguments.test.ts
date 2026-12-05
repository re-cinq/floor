import { describe, expect, it } from "vitest";
import { parseStudioArguments } from "./arguments.js";

describe("parseStudioArguments", () => {
  it("runs on the current directory with a free port, no host key and the browser opened, for no arguments", () => {
    expect(parseStudioArguments([])).toEqual({ kind: "run", dir: ".", port: 0, floorPort: 0, hostKeys: [], open: true });
  });

  it("reads the directory, the port, every host key and --no-open", () => {
    expect(parseStudioArguments(["lines", "--port", "4000", "--host-key", "review_required", "--host-key", "execution_mode", "--no-open"])).toEqual({
      kind: "run",
      dir: "lines",
      floorPort: 0,
      port: 4000,
      hostKeys: ["review_required", "execution_mode"],
      open: false,
    });
  });

  it("answers help for --help", () => {
    expect(parseStudioArguments(["--help"])).toEqual({ kind: "help" });
  });

  it("names an option it does not know", () => {
    expect(parseStudioArguments(["--colour"])).toMatchObject({ kind: "bad", reason: expect.stringContaining("--colour") });
  });

  it("refuses a second directory", () => {
    expect(parseStudioArguments(["one", "two"])).toEqual({ kind: "bad", reason: "one directory at most: got one, two" });
  });

  it.each(["--port", "--floor-port"].flatMap((name) => ["abc", "-1", "70000", "1.5"].map((value) => [name, value])))("refuses %s %s", (name, value) => {
    expect(parseStudioArguments([`${name}=${value}`])).toEqual({ kind: "bad", reason: `${name} needs a whole number from 0 to 65535` });
  });

  it.each(["--port", "--floor-port"].flatMap((name) => ["", "1e3", "0x10", " 7 "].map((value) => [name, value])))("refuses %s=%j, which is not plain decimal digits", (name, value) => {
    expect(parseStudioArguments([`${name}=${value}`])).toEqual({ kind: "bad", reason: `${name} needs a whole number from 0 to 65535` });
  });

  it("parses --embedded-floor into a run with embeddedFloor true", () => {
    expect(parseStudioArguments(["--embedded-floor"])).toEqual({ kind: "run", dir: ".", port: 0, floorPort: 0, hostKeys: [], open: true, embeddedFloor: true });
  });

  it("parses --floor-port 4000 into a run with floorPort 4000", () => {
    expect(parseStudioArguments(["--floor-port", "4000"])).toEqual({ kind: "run", dir: ".", port: 0, hostKeys: [], open: true, floorPort: 4000 });
  });
});
