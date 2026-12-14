import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lineSvgOf } from "@re-cinq/floor-graph/svg";
import { describe, expect, it, vi } from "vitest";
import { readPipelineFile } from "./file.js";
import { lineDefinitionOf } from "./line-definition.js";
import { svgCommand } from "./svg-command.js";
import { svgCommandGiven } from "./svg-command-given.js";

const reviewLoopPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/cookbook/review-loop/assembly-line.yaml");

function capturedOutput() {
  const printed = { out: [] as string[], err: [] as string[] };
  const output = { out: (line: string) => printed.out.push(line), err: (line: string) => printed.err.push(line) };

  return { printed, output };
}

function makeFolder(): string {
  return mkdtempSync(join(tmpdir(), "svg-command-"));
}

describe("svgCommand", () => {
  it("prints the usage to err and returns 2 when no assembly line file is given", async () => {
    const { printed, output } = capturedOutput();

    const code = await svgCommand(svgCommandGiven(["svg"], { out: "line.svg", width: "800" }), "the usage", output);

    expect({ code, ...printed }).toEqual({ code: 2, out: [], err: ["the usage"] });
  });

  it("prints the usage to err and returns 2 when --out is missing", async () => {
    const { printed, output } = capturedOutput();

    const code = await svgCommand(svgCommandGiven(["svg", "line.yaml"], { width: "800" }), "the usage", output);

    expect({ code, ...printed }).toEqual({ code: 2, out: [], err: ["the usage"] });
  });

  it("prints the usage to err and returns 2 when neither --width nor --height is given", async () => {
    const { printed, output } = capturedOutput();

    const code = await svgCommand(svgCommandGiven(["svg", "line.yaml"], { out: "line.svg" }), "the usage", output);

    expect({ code, ...printed }).toEqual({ code: 2, out: [], err: ["the usage"] });
  });

  it("prints the usage to err and returns 2 when a second assembly line file is given", async () => {
    const { printed, output } = capturedOutput();
    const given = svgCommandGiven(["svg", "a.yaml", "b.yaml"], { out: "line.svg", width: "800" });

    const code = await svgCommand(given, "the usage", output);

    expect({ code, ...printed }).toEqual({ code: 2, out: [], err: ["the usage"] });
  });

  it("prints the read error to err, returns 1 and writes no file when the assembly line file does not exist", async () => {
    const folder = makeFolder();
    const outPath = join(folder, "line.svg");
    const { printed, output } = capturedOutput();
    const given = svgCommandGiven(["svg", join(folder, "missing.yaml")], { out: outPath, width: "800" });

    const code = await svgCommand(given, "the usage", output);

    expect({ code, ...printed, written: existsSync(outPath) }).toEqual({
      code: 1,
      out: [],
      err: [expect.stringContaining("ENOENT")],
      written: false,
    });
  });

  it("prints the refusal to err, returns 1 and writes no file when the assembly line file has an unknown top key", async () => {
    const folder = makeFolder();
    const outPath = join(folder, "line.svg");
    const yamlPath = join(folder, "line.yaml");
    writeFileSync(yamlPath, "line: { id: x }\nunknown_top_key: 1\n");
    const { printed, output } = capturedOutput();

    const code = await svgCommand(svgCommandGiven(["svg", yamlPath], { out: outPath, width: "800" }), "the usage", output);

    expect({ code, ...printed, written: existsSync(outPath) }).toEqual({
      code: 1,
      out: [],
      err: ['not a pipeline file: the file: Unrecognized key: "unknown_top_key"'],
      written: false,
    });
  });

  it("writes the line svg at --out, prints wrote <out> and returns 0 for the review-loop line at width 1200", async () => {
    const outPath = join(makeFolder(), "line.svg");
    const { printed, output } = capturedOutput();
    const given = svgCommandGiven(["svg", reviewLoopPath], { out: outPath, width: "1200" });

    const code = await svgCommand(given, "the usage", output);

    const expectedSvg = await lineSvgOf(lineDefinitionOf(readPipelineFile(readFileSync(reviewLoopPath, "utf8"))), { width: 1200 });
    expect({ code, ...printed, svg: readFileSync(outPath, "utf8") }).toEqual({
      code: 0,
      out: [`wrote ${outPath}`],
      err: [],
      svg: expectedSvg,
    });
  });

  it("writes the line svg at --out and returns 0 for the review-loop line with only --height 600", async () => {
    const outPath = join(makeFolder(), "line.svg");
    const { output } = capturedOutput();
    const given = svgCommandGiven(["svg", reviewLoopPath], { out: outPath, height: "600" });

    const code = await svgCommand(given, "the usage", output);

    const expectedSvg = await lineSvgOf(lineDefinitionOf(readPipelineFile(readFileSync(reviewLoopPath, "utf8"))), { height: 600 }, { colorScheme: "light" });
    expect({ code, svg: readFileSync(outPath, "utf8") }).toEqual({ code: 0, svg: expectedSvg });
  });

  it("writes the dark line svg and returns 0 for the review-loop line with --color-scheme dark", async () => {
    const outPath = join(makeFolder(), "line.svg");
    const { output } = capturedOutput();
    const given = svgCommandGiven(["svg", reviewLoopPath], { out: outPath, width: "1200", "color-scheme": "dark" });

    const code = await svgCommand(given, "the usage", output);

    const expectedSvg = await lineSvgOf(lineDefinitionOf(readPipelineFile(readFileSync(reviewLoopPath, "utf8"))), { width: 1200 }, { colorScheme: "dark" });
    expect({ code, svg: readFileSync(outPath, "utf8") }).toEqual({ code: 0, svg: expectedSvg });
  });

  it("prints the write error to err, returns 1 and creates no folder when --out is inside a folder that does not exist", async () => {
    const folder = makeFolder();
    const missingFolder = join(folder, "missing");
    const { printed, output } = capturedOutput();
    const given = svgCommandGiven(["svg", reviewLoopPath], { out: join(missingFolder, "line.svg"), width: "1200" });

    const code = await svgCommand(given, "the usage", output);

    expect({ code, ...printed, folderCreated: existsSync(missingFolder) }).toEqual({
      code: 1,
      out: [],
      err: [expect.stringContaining("ENOENT")],
      folderCreated: false,
    });
  });

  it("draws a ${STEP} placeholder in a node id as written, not filled from the environment", async () => {
    const folder = makeFolder();
    const outPath = join(folder, "line.svg");
    const yamlPath = join(folder, "line.yaml");
    writeFileSync(
      yamlPath,
      [
        "line:",
        "  id: placeholder-line",
        '  entry: "${STEP}"',
        "  exit: done",
        "  fail: abandoned",
        "  nodes:",
        '    - id: "${STEP}"',
        "      station: reviewer",
        "    - id: done",
        "    - id: abandoned",
        "  edges:",
        '    - from: "${STEP}"',
        "      to: done",
        "      on: approved",
        '    - from: "${STEP}"',
        "      to: abandoned",
        "      on: rejected",
        "stations:",
        "  reviewer:",
        "    description: A person decides.",
        "    kind: human",
        "    outcomes:",
        "      - approved",
        "      - rejected",
        "",
      ].join("\n"),
    );
    const { output } = capturedOutput();
    vi.stubEnv("STEP", "filled");

    try {
      const code = await svgCommand(svgCommandGiven(["svg", yamlPath], { out: outPath, width: "800" }), "the usage", output);
      const svg = readFileSync(outPath, "utf8");

      expect({ code, drawnAsWritten: svg.includes('data-node="${STEP}"'), filled: svg.includes("filled") }).toEqual({
        code: 0,
        drawnAsWritten: true,
        filled: false,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns 1 and leaves the --out file as it was when the assembly line file is refused", async () => {
    const folder = makeFolder();
    const outPath = join(folder, "line.svg");
    const yamlPath = join(folder, "line.yaml");
    writeFileSync(outPath, "before");
    writeFileSync(yamlPath, "line: { id: x }\nunknown_top_key: 1\n");
    const { output } = capturedOutput();

    const code = await svgCommand(svgCommandGiven(["svg", yamlPath], { out: outPath, width: "800" }), "the usage", output);

    expect({ code, outFile: readFileSync(outPath, "utf8") }).toEqual({ code: 1, outFile: "before" });
  });
});
